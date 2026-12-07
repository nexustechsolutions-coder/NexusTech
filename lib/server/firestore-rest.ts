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
): Promise<Record<string, unknown>[]> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (idToken) headers.Authorization = `Bearer ${idToken}`
  const res = await fetchJsonWithTimeout(`${getBaseUrl()}:runQuery`, {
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
      payments,
      enrollments,
      tutorEarnings,
      liveClasses,
      assessments,
      assessmentAttempts,
      certificates,
      complaints,
      tutorReviews,
      settings,
    ] = await Promise.all([
      runFirestoreQuery({ from: [{ collectionId: 'users' }], limit: 200 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'tutorProfiles' }], limit: 200 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'tutorApplications' }], limit: 200 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'courses' }], limit: 200 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'commissionAgreements' }], limit: 200 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'payments' }], limit: 200 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'enrollments' }], limit: 200 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'tutorEarnings' }], limit: 200 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'liveClasses' }], limit: 100 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'assessments' }], limit: 100 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'assessmentAttempts' }], limit: 200 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'certificates' }], limit: 200 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'complaints' }], limit: 100 }, idToken),
      runFirestoreQuery({ from: [{ collectionId: 'tutorReviews' }], limit: 100 }, idToken),
      getFirestoreDocument('settings/platform', idToken),
    ])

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
        payments,
        enrollments,
        tutorEarnings,
        liveClasses,
        assessments,
        assessmentAttempts,
        certificates,
        complaints,
        tutorReviews,
        ...(settings ? { settings } : {}),
      },
    }
  }

  const [
    tutorApplications,
    commissionAgreements,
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
  ])

  const courseMap = new Map<string, Record<string, unknown>>()
  for (const c of [...publishedCourses, ...ownCourses]) {
    if (typeof c.id === 'string') courseMap.set(c.id, c)
  }
  const liveClassMap = new Map<string, Record<string, unknown>>()
  for (const lc of [...liveClassesByTutor, ...liveClassesScheduled, ...liveClassesLive]) {
    if (typeof lc.id === 'string') liveClassMap.set(lc.id, lc)
  }

  const hasAny =
    Boolean(userPublic) ||
    Boolean(userPrivate) ||
    Boolean(tutorProfile) ||
    tutorApplications.length > 0 ||
    commissionAgreements.length > 0 ||
    enrollments.length > 0 ||
    payments.length > 0 ||
    tutorEarnings.length > 0 ||
    liveClassMap.size > 0 ||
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
      courses: Array.from(courseMap.values()),
      enrollments,
      payments,
      tutorEarnings,
      liveClasses: Array.from(liveClassMap.values()),
      assessmentAttempts,
      certificates,
    },
  }
}
