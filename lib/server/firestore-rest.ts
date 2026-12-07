import type {
  CommissionAgreement,
  Conversation,
  LiveClass,
  PaymentAgreementAcceptance,
} from '@/lib/types'
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' }

type FirestoreValue =
  | { stringValue: string }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { nullValue: null }
  | { mapValue: { fields?: Record<string, FirestoreValue> } }
  | { arrayValue: { values?: FirestoreValue[] } }

interface FirestoreDocument {
  name: string
  fields?: Record<string, FirestoreValue>
}

function getBaseUrl(): string {
  const projectId = firebaseConfig.projectId
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)'
  return `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents`
}

function getDocumentFullName(docPath: string): string {
  const projectId = firebaseConfig.projectId
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)'
  return `projects/${projectId}/databases/${databaseId}/documents/${docPath}`
}

function cleanFirestoreId(value: string, fallback = 'id'): string {
  const cleaned = String(value || '')
    .slice(0, 128)
    .replace(/[^a-zA-Z0-9_-]/g, '-')
  return cleaned.length > 0 ? cleaned : fallback
}

function decodeValue(val: FirestoreValue | undefined): unknown {
  if (!val || typeof val !== 'object') return undefined
  if ('stringValue' in val) return val.stringValue
  if ('booleanValue' in val) return val.booleanValue
  if ('integerValue' in val) return Number(val.integerValue)
  if ('doubleValue' in val) return Number(val.doubleValue)
  if ('timestampValue' in val) return val.timestampValue
  if ('nullValue' in val) return null
  if ('arrayValue' in val) {
    return (val.arrayValue.values || []).map((v) => decodeValue(v))
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {}
    const fields = val.mapValue.fields || {}
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeValue(v)
    }
    return out
  }
  return undefined
}

function encodeValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) return { nullValue: null }
  if (typeof val === 'boolean') return { booleanValue: val }
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) }
    return { doubleValue: val }
  }
  if (typeof val === 'string') return { stringValue: val }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => encodeValue(item)) } }
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreValue> = {}
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = encodeValue(v)
    }
    return { mapValue: { fields } }
  }
  return { stringValue: String(val) }
}

function encodeFields(obj: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {}
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) fields[k] = encodeValue(v)
  }
  return fields
}

function decodeDocument(doc: FirestoreDocument): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const fields = doc.fields || {}
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeValue(v)
  }
  const id = doc.name.split('/').pop()
  if (id && !out.id && !out.uid && !out.userId) {
    out.id = id
  }
  return out
}

async function fetchJsonWithTimeout(url: string, init: RequestInit, timeoutMs = 4500): Promise<Response | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal, cache: 'no-store' })
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export async function getFirestoreDocument(
  docPath: string,
  idToken?: string,
): Promise<Record<string, unknown> | null> {
  const headers: Record<string, string> = {}
  if (idToken) headers.Authorization = `Bearer ${idToken}`
  const res = await fetchJsonWithTimeout(`${getBaseUrl()}/${docPath}`, { method: 'GET', headers })
  if (!res || !res.ok) return null
  const json = (await res.json().catch(() => null)) as FirestoreDocument | null
  if (!json || !json.name) return null
  return decodeDocument(json)
}

export async function runFirestoreQuery(
  structuredQuery: Record<string, unknown>,
  idToken?: string,
  parentDocPath?: string,
): Promise<Record<string, unknown>[]> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (idToken) headers.Authorization = `Bearer ${idToken}`
  const base = parentDocPath ? `${getBaseUrl()}/${parentDocPath}` : getBaseUrl()
  const res = await fetchJsonWithTimeout(`${base}:runQuery`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ structuredQuery }),
  })
  if (!res || !res.ok) return []
  const rows = (await res.json().catch(() => [])) as Array<{ document?: FirestoreDocument }>
  return rows.filter((r) => r.document).map((r) => decodeDocument(r.document!))
}

function eqFilter(fieldPath: string, value: string | boolean) {
  return {
    fieldFilter: {
      field: { fieldPath },
      op: 'EQUAL',
      value: typeof value === 'boolean' ? { booleanValue: value } : { stringValue: value },
    },
  }
}

function arrayContainsFilter(fieldPath: string, value: string) {
  return {
    fieldFilter: {
      field: { fieldPath },
      op: 'ARRAY_CONTAINS',
      value: { stringValue: value },
    },
  }
}

interface CommitWriteInput {
  docPath: string
  fields: Record<string, unknown>
  serverTimeFields?: string[]
  updateMaskFields?: string[]
}

async function commitFirestoreWrites(
  writesInput: CommitWriteInput[],
  idToken?: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!idToken || !firebaseConfig.projectId || firebaseConfig.projectId === 'remixed-project-id') {
    return { ok: false, error: 'Missing Firebase auth token for direct Firestore persistence.' }
  }
  const projectId = firebaseConfig.projectId
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)'
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents:commit`

  const writes = writesInput.map((w) => {
    const docName = getDocumentFullName(w.docPath)
    const write: Record<string, unknown> = {
      update: {
        name: docName,
        fields: encodeFields(w.fields),
      },
    }
    if (w.updateMaskFields && w.updateMaskFields.length > 0) {
      write.updateMask = { fieldPaths: w.updateMaskFields }
    }
    if (w.serverTimeFields && w.serverTimeFields.length > 0) {
      write.updateTransforms = w.serverTimeFields.map((fieldPath) => ({
        fieldPath,
        setToServerValue: 'REQUEST_TIME',
      }))
    }
    return write
  })

  const res = await fetchJsonWithTimeout(commitUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ writes }),
  })
  if (!res) {
    return { ok: false, error: 'Unable to reach Firestore REST API.' }
  }
  if (!res.ok) {
    const errBody = await res.json().catch(() => null) as { error?: { message?: string } } | null
    return { ok: false, error: errBody?.error?.message || `Firestore returned HTTP ${res.status}` }
  }
  return { ok: true }
}

export async function persistLiveClassToFirestoreRest(params: {
  liveClass: LiveClass
  idToken?: string
  isCreate?: boolean
}): Promise<{ ok: boolean; error?: string }> {
  if (!params.idToken) return { ok: false, error: 'No Firebase ID token available.' }
  const { liveClass, idToken } = params
  const classId = cleanFirestoreId(liveClass.id)

  const existing = params.isCreate ? null : await getFirestoreDocument(`liveClasses/${classId}`, idToken)
  const isCreate = params.isCreate ?? !existing

  const fields: Record<string, unknown> = {
    id: classId,
    courseId: cleanFirestoreId(liveClass.courseId),
    tutorId: cleanFirestoreId(liveClass.tutorId),
    title: String(liveClass.title || 'Live Class').slice(0, 180),
    description: String(liveClass.description || '').slice(0, 1000),
    scheduledStart: liveClass.scheduledStart,
    durationMinutes: Math.max(5, Math.min(480, Number(liveClass.durationMinutes || 60))),
    status: liveClass.status,
    roomName: String(liveClass.roomName || classId).slice(0, 120),
    attendees: (liveClass.attendees || []).slice(0, 200),
    ...(liveClass.scheduledEnd ? { scheduledEnd: liveClass.scheduledEnd } : {}),
    ...(liveClass.roomUrl ? { roomUrl: String(liveClass.roomUrl).slice(0, 300) } : {}),
    ...(liveClass.provider ? { provider: liveClass.provider } : {}),
    ...(Array.isArray(liveClass.authorizedStudentIds)
      ? { authorizedStudentIds: liveClass.authorizedStudentIds.slice(0, 200).map((s) => cleanFirestoreId(s)) }
      : {}),
    ...(liveClass.recordingPath ? { recordingPath: String(liveClass.recordingPath).slice(0, 300) } : {}),
    ...(liveClass.startedAt ? { startedAt: liveClass.startedAt } : {}),
    ...(liveClass.startedBy ? { startedBy: cleanFirestoreId(liveClass.startedBy) } : {}),
    ...(liveClass.completedAt ? { completedAt: liveClass.completedAt } : {}),
    ...(liveClass.cancelledAt ? { cancelledAt: liveClass.cancelledAt } : {}),
    ...(!isCreate && existing?.createdAt
      ? { createdAt: existing.createdAt }
      : {}),
  }

  return commitFirestoreWrites(
    [
      {
        docPath: `liveClasses/${classId}`,
        fields,
        serverTimeFields: isCreate || !existing?.createdAt ? ['createdAt', 'updatedAt'] : ['updatedAt'],
      },
    ],
    idToken,
  )
}

export async function persistAgreementAcceptanceToFirestoreRest(params: {
  agreement: CommissionAgreement
  acceptance: PaymentAgreementAcceptance
  idToken?: string
}): Promise<{ ok: boolean; error?: string }> {
  if (!params.idToken) return { ok: false, error: 'No Firebase ID token available.' }
  const { agreement, acceptance, idToken } = params
  const agrId = cleanFirestoreId(agreement.id)
  const accId = cleanFirestoreId(acceptance.id)

  const existingAgr = await getFirestoreDocument(`commissionAgreements/${agrId}`, idToken)
  if (!existingAgr) {
    // Ensure parent CommissionAgreement exists if server-only or first sync
    await commitFirestoreWrites(
      [
        {
          docPath: `commissionAgreements/${agrId}`,
          fields: {
            id: agrId,
            tutorId: cleanFirestoreId(agreement.tutorId),
            tutorName: String(agreement.tutorName || 'Tutor').slice(0, 120),
            version: Number(agreement.version || 1),
            platformPercent: Number(agreement.platformPercent),
            tutorPercent: Number(agreement.tutorPercent),
            applicableServices: String(agreement.applicableServices || 'Courses and live classes').slice(0, 300),
            status: agreement.status,
            effectiveFrom: String(agreement.effectiveFrom || new Date().toISOString().slice(0, 10)),
            ...(agreement.acceptedAt ? { acceptedAt: agreement.acceptedAt } : {}),
          },
          serverTimeFields: ['createdAt', 'updatedAt'],
        },
      ],
      idToken,
    )
  } else {
    const agrFields: Record<string, unknown> = {
      id: agrId,
      tutorId: cleanFirestoreId(agreement.tutorId),
      tutorName: String(agreement.tutorName || existingAgr.tutorName || 'Tutor').slice(0, 120),
      version: Number(existingAgr.version || agreement.version || 1),
      platformPercent: Number(existingAgr.platformPercent ?? agreement.platformPercent),
      tutorPercent: Number(existingAgr.tutorPercent ?? agreement.tutorPercent),
      applicableServices: String(existingAgr.applicableServices || agreement.applicableServices || 'Courses').slice(0, 300),
      status: 'active',
      effectiveFrom: String(existingAgr.effectiveFrom || agreement.effectiveFrom),
      ...(agreement.acceptedAt ? { acceptedAt: agreement.acceptedAt } : { acceptedAt: acceptance.acceptedAt }),
      ...(existingAgr.createdAt ? { createdAt: existingAgr.createdAt } : {}),
    }
    const resAgr = await commitFirestoreWrites(
      [
        {
          docPath: `commissionAgreements/${agrId}`,
          fields: agrFields,
          serverTimeFields: existingAgr.createdAt ? ['updatedAt'] : ['createdAt', 'updatedAt'],
        },
      ],
      idToken,
    )
    if (!resAgr.ok) return resAgr
  }

  return commitFirestoreWrites(
    [
      {
        docPath: `paymentAgreementAcceptances/${accId}`,
        fields: {
          id: accId,
          tutorUid: cleanFirestoreId(acceptance.tutorUid),
          agreementId: agrId,
          agreementVersion: Number(acceptance.agreementVersion),
          commissionPercentage: Number(acceptance.commissionPercentage),
          tutorSharePercentage: Number(acceptance.tutorSharePercentage),
          acceptedAt: acceptance.acceptedAt,
          status: acceptance.status,
        },
        serverTimeFields: ['createdAt', 'updatedAt'],
      },
    ],
    idToken,
  )
}

export async function persistConversationToFirestoreRest(params: {
  conversation: Conversation
  message: Conversation['messages'][number]
  creatorId: string
  creatorRole: 'student' | 'tutor' | 'admin'
  idToken?: string
}): Promise<{ ok: boolean; error?: string }> {
  if (!params.idToken) return { ok: false, error: 'No Firebase ID token available.' }
  const { conversation, message, creatorId, creatorRole, idToken } = params
  const convId = cleanFirestoreId(conversation.id)
  const msgId = cleanFirestoreId(message.id)
  const participantIds = (conversation.participantIds || []).slice(0, 10).map((p) => cleanFirestoreId(p))

  const existingConv = await getFirestoreDocument(`conversations/${convId}`, idToken)
  const isCreate = !existingConv

  const resolvedCreator =
    existingConv && typeof existingConv.creatorId === 'string' && existingConv.creatorId
      ? existingConv.creatorId
      : cleanFirestoreId(creatorId)
  const resolvedParticipants =
    existingConv && Array.isArray(existingConv.participantIds) && existingConv.participantIds.length > 0
      ? (existingConv.participantIds as string[]).map((p) => cleanFirestoreId(p))
      : participantIds

  const convFields: Record<string, unknown> = {
    id: convId,
    kind: conversation.kind,
    subject: String(conversation.subject || 'Conversation').slice(0, 200),
    creatorId: resolvedCreator,
    participantIds: resolvedParticipants,
    ...(conversation.tutorUid ? { tutorUid: cleanFirestoreId(conversation.tutorUid) } : {}),
    ...(conversation.adminGroup !== undefined ? { adminGroup: Boolean(conversation.adminGroup) } : {}),
    ...(conversation.status ? { status: conversation.status } : { status: 'open' }),
    ...(conversation.lastMessageAt ? { lastMessageAt: conversation.lastMessageAt } : {}),
    ...(conversation.lastMessagePreview
      ? { lastMessagePreview: String(conversation.lastMessagePreview).slice(0, 300) }
      : {}),
    ...(!isCreate && existingConv?.createdAt ? { createdAt: existingConv.createdAt } : {}),
  }

  const convWriteResult = await commitFirestoreWrites(
    [
      {
        docPath: `conversations/${convId}`,
        fields: convFields,
        serverTimeFields: isCreate || !existingConv?.createdAt ? ['createdAt', 'updatedAt'] : ['updatedAt'],
      },
    ],
    idToken,
  )
  if (!convWriteResult.ok) return convWriteResult

  const cleanSenderId = cleanFirestoreId(message.senderId)
  const existingMember = await getFirestoreDocument(`conversations/${convId}/members/${cleanSenderId}`, idToken)
  if (!existingMember) {
    const memberRole =
      creatorRole === 'admin' && message.senderRole === 'admin'
        ? 'admin'
        : message.senderRole === 'tutor'
          ? 'tutor'
          : 'student'
    await commitFirestoreWrites(
      [
        {
          docPath: `conversations/${convId}/members/${cleanSenderId}`,
          fields: {
            uid: cleanSenderId,
            role: memberRole,
          },
          serverTimeFields: ['joinedAt'],
        },
      ],
      idToken,
    )
  }

  return commitFirestoreWrites(
    [
      {
        docPath: `conversations/${convId}/messages/${msgId}`,
        fields: {
          id: msgId,
          senderId: cleanSenderId,
          senderName: String(message.senderName || 'User').slice(0, 120),
          senderRole: message.senderRole,
          participantIds: resolvedParticipants,
          body: String(message.body || 'Message').slice(0, 4000),
          isRead: Boolean(message.isRead),
          ...(message.readAt ? { readAt: message.readAt } : {}),
        },
        serverTimeFields: ['createdAt'],
      },
    ],
    idToken,
  )
}

export async function persistMessagesReadToFirestoreRest(params: {
  conversationId: string
  messages: Conversation['messages']
  readerUid: string
  readAtIso: string
  isAdminReader: boolean
  idToken?: string
}): Promise<{ ok: boolean; error?: string }> {
  if (!params.idToken) return { ok: false, error: 'No Firebase ID token available.' }
  const convId = cleanFirestoreId(params.conversationId)
  const writes: CommitWriteInput[] = []

  for (const m of params.messages) {
    if (!params.isAdminReader && m.senderId === params.readerUid) continue
    const msgId = cleanFirestoreId(m.id)
    writes.push({
      docPath: `conversations/${convId}/messages/${msgId}`,
      fields: {
        isRead: true,
        readAt: params.readAtIso,
      },
      updateMaskFields: ['isRead', 'readAt'],
    })
  }
  if (writes.length === 0) return { ok: true }
  return commitFirestoreWrites(writes, params.idToken)
}

export async function fetchPublicCatalogFromFirestoreRest(): Promise<Record<string, unknown> | null> {
  if (!firebaseConfig.projectId || firebaseConfig.projectId === 'remixed-project-id') return null
  const [courses, tutorProfiles, tutorReviews, settingsDoc] = await Promise.all([
    runFirestoreQuery({
      from: [{ collectionId: 'courses' }],
      where: eqFilter('status', 'published'),
      limit: 100,
    }),
    runFirestoreQuery({
      from: [{ collectionId: 'tutorProfiles' }],
      where: {
        compositeFilter: {
          op: 'AND',
          filters: [eqFilter('verified', true), eqFilter('suspended', false)],
        },
      },
      limit: 100,
    }),
    runFirestoreQuery({
      from: [{ collectionId: 'tutorReviews' }],
      where: eqFilter('isHidden', false),
      limit: 100,
    }),
    getFirestoreDocument('settings/platform'),
  ])

  if (!courses.length && !tutorProfiles.length && !tutorReviews.length && !settingsDoc) {
    return null
  }

  return {
    courses,
    tutorProfiles,
    tutorReviews,
    ...(settingsDoc ? { settings: settingsDoc } : {}),
  }
}

async function hydrateConversationMessagesRest(
  convDocs: Record<string, unknown>[],
  uid: string,
  isConfirmedAdmin: boolean,
  idToken: string,
): Promise<Record<string, unknown>[]> {
  return Promise.all(
    convDocs.map(async (conv) => {
      const convId = cleanFirestoreId(String(conv.id || ''))
      if (!convId) return { ...conv, messages: [] }
      const rawMessages = await runFirestoreQuery(
        isConfirmedAdmin
          ? { from: [{ collectionId: 'messages' }], limit: 150 }
          : {
              from: [{ collectionId: 'messages' }],
              where: arrayContainsFilter('participantIds', uid),
              limit: 150,
            },
        idToken,
        `conversations/${convId}`,
      )
      const sortedMessages = [...rawMessages].sort((a, b) => {
        const ta = new Date(String(a.createdAt || 0)).getTime()
        const tb = new Date(String(b.createdAt || 0)).getTime()
        return ta - tb
      })
      return {
        ...conv,
        messages: sortedMessages,
      }
    }),
  )
}

export async function fetchAuthoritativeUserDataFromFirestore(params: {
  uid: string
  idToken: string
  isAdminEmail: boolean
  emailVerified: boolean
}): Promise<{ payload: Record<string, unknown>; isFirestoreAdmin: boolean } | null> {
  if (!firebaseConfig.projectId || firebaseConfig.projectId === 'remixed-project-id') return null

  const { uid, idToken, isAdminEmail, emailVerified } = params
  const [adminMarker, userPublic, userPrivate, tutorProfile] = await Promise.all([
    emailVerified ? getFirestoreDocument(`admins/${uid}`, idToken) : Promise.resolve(null),
    getFirestoreDocument(`users/${uid}`, idToken),
    getFirestoreDocument(`users/${uid}/private/info`, idToken),
    getFirestoreDocument(`tutorProfiles/${uid}`, idToken),
  ])

  const isConfirmedAdmin = Boolean(emailVerified && (adminMarker || isAdminEmail))

  if (isConfirmedAdmin) {
    const [
      users,
      tutorProfiles,
      tutorApplications,
      courses,
      commissionAgreements,
      paymentAgreementAcceptances,
      payments,
      enrollments,
      tutorEarnings,
      liveClasses,
      assessments,
      assessmentAttempts,
      certificates,
      conversationsRaw,
      complaints,
      tutorReviews,
      settings,
    ] = await Promise.all([
      runFirestoreQuery({ from: [{ collectionId: 'users' }], limit: 200 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'tutorProfiles' }], limit: 200 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'tutorApplications' }], limit: 200 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'courses' }], limit: 200 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'commissionAgreements' }], limit: 200 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'paymentAgreementAcceptances' }], limit: 200 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'payments' }], limit: 200 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'enrollments' }], limit: 200 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'tutorEarnings' }], limit: 200 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'liveClasses' }], limit: 100 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'assessments' }], limit: 100 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'assessmentAttempts' }], limit: 200 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'certificates' }], limit: 200 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'conversations' }], limit: 100 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'complaints' }], limit: 100 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'tutorReviews' }], limit: 100 }, idToken),
      getFirestoreDocument('settings/platform', idToken),
    ])

    const conversations = await hydrateConversationMessagesRest(conversationsRaw, uid, true, idToken)

    return {
      isFirestoreAdmin: true,
      payload: {
        ...(userPublic ? { userPublic } : {}),
        ...(userPrivate ? { userPrivate } : {}),
        users,
        tutorProfiles: tutorProfiles.length ? tutorProfiles : tutorProfile ? [tutorProfile] : [],
        tutorApplications,
        courses,
        commissionAgreements,
        paymentAgreementAcceptances,
        payments,
        enrollments,
        tutorEarnings,
        liveClasses,
        assessments,
        assessmentAttempts,
        certificates,
        conversations,
        complaints,
        tutorReviews,
        ...(settings ? { settings } : {}),
      },
    }
  }

  const [
    tutorApplications,
    commissionAgreements,
    paymentAgreementAcceptances,
    ownCourses,
    publishedCourses,
    enrollments,
    payments,
    tutorEarnings,
    liveClassesByTutor,
    liveClassesScheduled,
    liveClassesLive,
    assessmentAttempts,
    certificates,
    convByParticipant,
    convByTutor,
  ] = await Promise.all([
    runFirestoreQuery(
      { from: [{ collectionId: 'tutorApplications' }], where: eqFilter('userId', uid), limit: 20 },
      idToken,
    ),
    runFirestoreQuery(
      { from: [{ collectionId: 'commissionAgreements' }], where: eqFilter('tutorId', uid), limit: 20 },
      idToken,
    ),
    runFirestoreQuery(
      { from: [{ collectionId: 'paymentAgreementAcceptances' }], where: eqFilter('tutorUid', uid), limit: 20 },
      idToken,
    ),
    runFirestoreQuery(
      { from: [{ collectionId: 'courses' }], where: eqFilter('tutorId', uid), limit: 50 },
      idToken,
    ),
    runFirestoreQuery(
      { from: [{ collectionId: 'courses' }], where: eqFilter('status', 'published'), limit: 100 },
      idToken,
    ),
    runFirestoreQuery(
      { from: [{ collectionId: 'enrollments' }], where: eqFilter('studentId', uid), limit: 100 },
      idToken,
    ),
    runFirestoreQuery(
      { from: [{ collectionId: 'payments' }], where: eqFilter('studentId', uid), limit: 100 },
      idToken,
    ),
    runFirestoreQuery(
      { from: [{ collectionId: 'tutorEarnings' }], where: eqFilter('tutorId', uid), limit: 100 },
      idToken,
    ),
    runFirestoreQuery(
      { from: [{ collectionId: 'liveClasses' }], where: eqFilter('tutorId', uid), limit: 100 },
      idToken,
    ),
    runFirestoreQuery(
      { from: [{ collectionId: 'liveClasses' }], where: eqFilter('status', 'scheduled'), limit: 100 },
      idToken,
    ),
    runFirestoreQuery(
      { from: [{ collectionId: 'liveClasses' }], where: eqFilter('status', 'live'), limit: 50 },
      idToken,
    ),
    runFirestoreQuery(
      { from: [{ collectionId: 'assessmentAttempts' }], where: eqFilter('studentId', uid), limit: 100 },
      idToken,
    ),
    runFirestoreQuery(
      { from: [{ collectionId: 'certificates' }], where: eqFilter('studentId', uid), limit: 50 },
      idToken,
    ),
    runFirestoreQuery(
      { from: [{ collectionId: 'conversations' }], where: arrayContainsFilter('participantIds', uid), limit: 100 },
      idToken,
    ),
    runFirestoreQuery(
      { from: [{ collectionId: 'conversations' }], where: eqFilter('tutorUid', uid), limit: 100 },
      idToken,
    ),
  ])

  const courseMap = new Map<string, Record<string, unknown>>()
  for (const c of [...publishedCourses, ...ownCourses]) {
    if (typeof c.id === 'string') courseMap.set(c.id, c)
  }
  const liveClassMap = new Map<string, Record<string, unknown>>()
  for (const lc of [...liveClassesByTutor, ...liveClassesScheduled, ...liveClassesLive]) {
    if (typeof lc.id === 'string') liveClassMap.set(lc.id, lc)
  }
  const convMap = new Map<string, Record<string, unknown>>()
  for (const conv of [...convByParticipant, ...convByTutor]) {
    if (typeof conv.id === 'string') convMap.set(conv.id, conv)
  }
  const conversations = await hydrateConversationMessagesRest(
    Array.from(convMap.values()),
    uid,
    false,
    idToken,
  )

  const hasAny =
    Boolean(userPublic) ||
    Boolean(userPrivate) ||
    Boolean(tutorProfile) ||
    tutorApplications.length > 0 ||
    commissionAgreements.length > 0 ||
    paymentAgreementAcceptances.length > 0 ||
    enrollments.length > 0 ||
    payments.length > 0 ||
    tutorEarnings.length > 0 ||
    liveClassMap.size > 0 ||
    conversations.length > 0 ||
    courseMap.size > 0

  if (!hasAny) return null

  return {
    isFirestoreAdmin: false,
    payload: {
      ...(userPublic ? { userPublic } : {}),
      ...(userPrivate ? { userPrivate } : {}),
      ...(tutorProfile ? { tutorProfiles: [tutorProfile] } : {}),
      tutorApplications,
      commissionAgreements,
      paymentAgreementAcceptances,
      courses: Array.from(courseMap.values()),
      enrollments,
      payments,
      tutorEarnings,
      liveClasses: Array.from(liveClassMap.values()),
      assessmentAttempts,
      certificates,
      conversations,
    },
  }
}
