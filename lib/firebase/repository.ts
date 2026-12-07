'use client'

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  type QueryConstraint,
} from 'firebase/firestore'
import { LEGACY_DEMO_ID_SET } from '@/lib/legacy-demo-ids'
import type {
  Assessment,
  AssessmentAttempt,
  AuditLogEntry,
  Certificate,
  CommissionAgreement,
  Complaint,
  Conversation,
  Course,
  CourseQuestion,
  CourseResource,
  Enrollment,
  LiveClass,
  NotificationItem,
  PaymentAgreementAcceptance,
  PaymentTransaction,
  PlatformSettings,
  StudentProfile,
  TutorApplication,
  TutorEarning,
  TutorProfile,
  TutorReview,
  User,
} from '@/lib/types'
import { OperationType, auth, db, handleFirestoreError } from './client'
import {
  clampId,
  clampStr,
  clampStrList,
  type UserPrivateOnboardingHints,
  toFirestoreAssessment,
  toFirestoreAssessmentAttempt,
  toFirestoreAuditLog,
  toFirestoreCertificate,
  toFirestoreCommissionAgreement,
  toFirestoreComplaint,
  toFirestoreConversation,
  toFirestoreConversationMessage,
  toFirestoreCourse,
  toFirestoreCourseQuestion,
  toFirestoreCourseResource,
  toFirestoreEnrollment,
  toFirestoreLiveClass,
  toFirestoreNotificationItem,
  toFirestorePayment,
  toFirestorePaymentAgreementAcceptance,
  toFirestorePlatformSettings,
  toFirestoreTutorApplication,
  toFirestoreTutorEarning,
  toFirestoreTutorProfile,
  toFirestoreTutorReview,
  toFirestoreUserPrivate,
  toFirestoreUserPublic,
} from './mappers'

export interface SyncExportPayload {
  currentUser: User
  users?: Omit<User, 'passwordHash'>[]
  studentProfile?: StudentProfile
  tutorProfiles: TutorProfile[]
  tutorApplications: TutorApplication[]
  courses: Course[]
  courseResources: CourseResource[]
  commissionAgreements: CommissionAgreement[]
  paymentAgreementAcceptances?: PaymentAgreementAcceptance[]
  payments: PaymentTransaction[]
  enrollments: Enrollment[]
  tutorEarnings: TutorEarning[]
  liveClasses: LiveClass[]
  assessments: Assessment[]
  assessmentAttempts: AssessmentAttempt[]
  certificates: Certificate[]
  conversations: Conversation[]
  courseQuestions: CourseQuestion[]
  notifications: NotificationItem[]
  tutorReviews: TutorReview[]
  complaints: Complaint[]
  settings: PlatformSettings
  auditLogs: AuditLogEntry[]
}

export interface HydrateStorePayload {
  users?: Partial<User>[]
  userPublic?: Partial<User>
  courses?: Partial<Course>[]
  tutorProfiles?: Partial<TutorProfile>[]
  tutorReviews?: Partial<TutorReview>[]
  certificates?: Partial<Certificate>[]
  settings?: Partial<PlatformSettings>
  tutorApplications?: Partial<TutorApplication>[]
  enrollments?: Partial<Enrollment>[]
  payments?: Partial<PaymentTransaction>[]
  commissionAgreements?: Partial<CommissionAgreement>[]
  paymentAgreementAcceptances?: Partial<PaymentAgreementAcceptance>[]
  tutorEarnings?: Partial<TutorEarning>[]
  liveClasses?: Partial<LiveClass>[]
  assessments?: Partial<Assessment>[]
  assessmentAttempts?: Partial<AssessmentAttempt>[]
  courseQuestions?: Partial<CourseQuestion>[]
  conversations?: Partial<Conversation>[]
  notifications?: Partial<NotificationItem>[]
  complaints?: Partial<Complaint>[]
  userPrivate?: Partial<StudentProfile> & {
    phone?: string
    intendedRole?: 'student' | 'tutor'
    teachingType?: TutorApplication['teachingType']
    primarySubject?: string
  }
}

function normalizeDocData(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (v instanceof Timestamp) {
      out[k] = v.toDate().toISOString()
    } else {
      out[k] = v
    }
  }
  return out
}

async function safeGetDoc(pathSegments: [string, string, ...string[]]) {
  const fullPath = pathSegments.join('/')
  try {
    const ref = doc(db, ...pathSegments)
    return await getDoc(ref)
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, fullPath)
  }
}

async function safeListQuery(collectionPath: string, ...constraints: QueryConstraint[]) {
  try {
    const q = constraints.length
      ? query(collection(db, collectionPath), ...constraints)
      : collection(db, collectionPath)
    const snap = await getDocs(q)
    return snap.docs.map((d) => normalizeDocData(d.data()))
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, collectionPath)
  }
}

async function safeRawListMap(collectionPath: string, ...constraints: QueryConstraint[]) {
  try {
    const q = constraints.length
      ? query(collection(db, collectionPath), ...constraints)
      : collection(db, collectionPath)
    const snap = await getDocs(q)
    const map = new Map<string, Record<string, unknown>>()
    for (const d of snap.docs) {
      map.set(d.id, d.data())
    }
    return map
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, collectionPath)
  }
}

async function safeUpsertDoc(
  pathSegments: [string, string, ...string[]],
  buildPayload: (
    createdAtValue: unknown,
    isCreate: boolean,
    existingData?: Record<string, unknown>,
  ) => Record<string, unknown>,
) {
  const fullPath = pathSegments.join('/')
  try {
    const ref = doc(db, ...pathSegments)
    const existingSnap = await getDoc(ref)
    const isCreate = !existingSnap.exists()
    const existingData = existingSnap.data()
    const createdAtValue = isCreate ? serverTimestamp() : existingData?.createdAt ?? serverTimestamp()
    const payload = buildPayload(createdAtValue, isCreate, existingData)
    await setDoc(ref, payload)
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, fullPath)
  }
}

function isTransientFirestoreError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase()
  if (msg.includes('permission-denied') || msg.includes('missing or insufficient permissions')) {
    return false
  }
  return (
    msg.includes('unavailable') ||
    msg.includes('deadline-exceeded') ||
    msg.includes('network') ||
    msg.includes('offline') ||
    msg.includes('failed to fetch') ||
    msg.includes('aborted') ||
    msg.includes('internal')
  )
}

async function retryFirestoreOp<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await fn()
    } catch (error) {
      lastError = error
      if (i >= attempts - 1 || !isTransientFirestoreError(error)) {
        throw error
      }
      await new Promise((resolve) => setTimeout(resolve, 250 * (i + 1)))
    }
  }
  throw lastError
}

export async function getUserProfileDocs(uid: string): Promise<{
  publicExists: boolean
  privateExists: boolean
  userPublic?: Record<string, unknown>
  userPrivate?: Record<string, unknown>
}> {
  const cleanUid = clampId(uid)
  const [pubSnap, privSnap] = await retryFirestoreOp(() =>
    Promise.all([
      safeGetDoc(['users', cleanUid]),
      safeGetDoc(['users', cleanUid, 'private', 'info']),
    ]),
  )
  return {
    publicExists: pubSnap.exists(),
    privateExists: privSnap.exists(),
    userPublic: pubSnap.exists() ? normalizeDocData(pubSnap.data()) : undefined,
    userPrivate: privSnap.exists() ? normalizeDocData(privSnap.data()) : undefined,
  }
}

export async function checkExistingFirebaseAccountRole(
  uid: string,
  emailVerified = true,
): Promise<{
  exists: boolean
  roles: User['roles']
  hasTutorRecord: boolean
}> {
  const cleanUid = clampId(uid)
  const [userSnap, privateSnap, apps, profiles] = await retryFirestoreOp(() =>
    Promise.all([
      safeGetDoc(['users', cleanUid]),
      safeGetDoc(['users', cleanUid, 'private', 'info']),
      emailVerified ? safeListQuery('tutorApplications', where('userId', '==', cleanUid)) : Promise.resolve([]),
      emailVerified ? safeListQuery('tutorProfiles', where('userId', '==', cleanUid)) : Promise.resolve([]),
    ]),
  )

  const userData = userSnap.exists() ? normalizeDocData(userSnap.data()) : undefined
  const privateData = privateSnap.exists() ? normalizeDocData(privateSnap.data()) : undefined
  const roles = Array.isArray(userData?.roles) ? (userData.roles as User['roles']) : []
  const hasTutorRecord =
    roles.includes('tutor') ||
    privateData?.intendedRole === 'tutor' ||
    apps.length > 0 ||
    profiles.length > 0

  return {
    exists: userSnap.exists() || privateSnap.exists() || apps.length > 0 || profiles.length > 0,
    roles,
    hasTutorRecord,
  }
}

export async function ensureFirebaseUserDocs(params: {
  uid: string
  user: User
  studentProfile?: StudentProfile
  isAdminEmail: boolean
  onboardingHints?: UserPrivateOnboardingHints
}) {
  const uid = clampId(params.uid)
  if (params.isAdminEmail && params.user.emailVerified !== false) {
    const adminSnap = await retryFirestoreOp(() => safeGetDoc(['admins', uid]))
    if (!adminSnap.exists()) {
      try {
        await retryFirestoreOp(() =>
          setDoc(doc(db, 'admins', uid), {
            uid,
            email: clampStr(params.user.email, 254),
            createdAt: serverTimestamp(),
          }),
        )
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `admins/${uid}`)
      }
    }
  }

  const existingUserSnap = await retryFirestoreOp(() => safeGetDoc(['users', uid]))
  const canUpdateExisting = params.user.emailVerified !== false
  if (!existingUserSnap.exists()) {
    const safeNewUser: User = !params.isAdminEmail
      ? { ...params.user, id: uid, roles: ['student'], activeRole: 'student', isSuspended: false }
      : { ...params.user, id: uid }
    const payload = toFirestoreUserPublic(safeNewUser, serverTimestamp(), true)
    try {
      await retryFirestoreOp(() => setDoc(doc(db, 'users', uid), payload))
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `users/${uid}`)
    }
  } else if (canUpdateExisting) {
    const existingData = existingUserSnap.data()
    if (!params.isAdminEmail) {
      const existingRoles =
        Array.isArray(existingData.roles) && existingData.roles.length > 0
          ? (existingData.roles as User['roles'])
          : (['student'] as User['roles'])
      const existingActiveRole =
        typeof existingData.activeRole === 'string' &&
        existingRoles.includes(existingData.activeRole as User['activeRole'])
          ? (existingData.activeRole as User['activeRole'])
          : existingRoles[0]
      const existingSuspended =
        typeof existingData.isSuspended === 'boolean' ? existingData.isSuspended : params.user.isSuspended
      const payload = {
        uid,
        fullName: clampStr(
          (typeof existingData.fullName === 'string' && existingData.fullName) || params.user.fullName || 'Learner',
          120,
          'Learner',
        ),
        roles: existingRoles.slice(0, 3),
        activeRole: existingActiveRole,
        isSuspended: existingSuspended,
        emailVerified: true,
        accountStatus: existingSuspended ? 'suspended' : 'active',
        createdAt: existingData.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      }
      try {
        await retryFirestoreOp(() => setDoc(doc(db, 'users', uid), payload))
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`)
      }
    } else {
      const base = toFirestoreUserPublic({ ...params.user, id: uid, emailVerified: true }, serverTimestamp(), false)
      try {
        await retryFirestoreOp(() =>
          setDoc(doc(db, 'users', uid), { ...base, createdAt: existingData.createdAt ?? serverTimestamp() }),
        )
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`)
      }
    }
  }

  const existingPrivSnap = await retryFirestoreOp(() => safeGetDoc(['users', uid, 'private', 'info']))
  if (!existingPrivSnap.exists()) {
    const payload = toFirestoreUserPrivate(
      { ...params.user, id: uid },
      params.studentProfile,
      serverTimestamp(),
      true,
      params.onboardingHints,
    )
    try {
      await retryFirestoreOp(() => setDoc(doc(db, 'users', uid, 'private', 'info'), payload))
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `users/${uid}/private/info`)
    }
  } else if (canUpdateExisting) {
    const existingPriv = existingPrivSnap.data()
    const mergedHints: UserPrivateOnboardingHints = {
      intendedRole:
        params.onboardingHints?.intendedRole ||
        (existingPriv.intendedRole === 'tutor' || existingPriv.intendedRole === 'student'
          ? existingPriv.intendedRole
          : undefined),
      teachingType:
        params.onboardingHints?.teachingType ||
        (typeof existingPriv.teachingType === 'string'
          ? (existingPriv.teachingType as TutorApplication['teachingType'])
          : undefined),
      primarySubject:
        params.onboardingHints?.primarySubject ||
        (typeof existingPriv.primarySubject === 'string' ? existingPriv.primarySubject : undefined),
    }
    const mergedUser: User = {
      ...params.user,
      id: uid,
      phone:
        params.user.phone ||
        (typeof existingPriv.phone === 'string' ? existingPriv.phone : undefined),
    }
    const mergedStudentProfile: StudentProfile | undefined = params.studentProfile || {
      userId: uid,
      educationLevel:
        (existingPriv.educationLevel as StudentProfile['educationLevel']) || 'Senior School',
      learningInterests: ['Mathematics'],
      isMinor: Boolean(existingPriv.isMinor),
      ...(existingPriv.guardian && typeof existingPriv.guardian === 'object'
        ? { guardian: existingPriv.guardian as StudentProfile['guardian'] }
        : {}),
    }
    const payload = toFirestoreUserPrivate(
      mergedUser,
      mergedStudentProfile,
      serverTimestamp(),
      false,
      mergedHints,
    )
    try {
      await retryFirestoreOp(() =>
        setDoc(doc(db, 'users', uid, 'private', 'info'), {
          ...payload,
          createdAt: existingPriv.createdAt ?? serverTimestamp(),
        }),
      )
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/private/info`)
    }
  }
}

function excludeDemoRecords<T extends { id?: string; userId?: string }>(items: T[]): T[] {
  return items.filter((item) => {
    const key = item.id || item.userId
    return typeof key === 'string' && !LEGACY_DEMO_ID_SET.has(key)
  })
}

async function safeDeleteDoc(pathSegments: [string, string, ...string[]]) {
  const fullPath = pathSegments.join('/')
  try {
    await deleteDoc(doc(db, ...pathSegments))
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, fullPath)
  }
}

export async function purgeLegacyDemoDocsFromFirestore(payload: HydrateStorePayload): Promise<void> {
  const deletes: Array<[string, string, ...string[]]> = []

  const addMatches = (col: string, items?: Array<{ id?: string; userId?: string }>, idField: 'id' | 'userId' = 'id') => {
    for (const item of items || []) {
      const id = item[idField]
      if (id && LEGACY_DEMO_ID_SET.has(id)) {
        deletes.push([col, clampId(id)])
      }
    }
  }

  for (const c of payload.courses || []) {
    if (c.id && LEGACY_DEMO_ID_SET.has(c.id)) {
      const cid = clampId(c.id)
      const resDocs = await safeListQuery(`courses/${cid}/resources`)
      for (const r of resDocs) {
        if (typeof r.id === 'string') {
          deletes.push(['courses', cid, 'resources', clampId(r.id)])
        }
      }
      deletes.push(['courses', cid])
    }
  }

  addMatches('tutorProfiles', payload.tutorProfiles, 'userId')
  addMatches('tutorReviews', payload.tutorReviews)
  addMatches('certificates', payload.certificates)
  addMatches('tutorApplications', payload.tutorApplications)
  addMatches('enrollments', payload.enrollments)
  addMatches('payments', payload.payments)
  addMatches('commissionAgreements', payload.commissionAgreements)
  addMatches('tutorEarnings', payload.tutorEarnings)
  addMatches('liveClasses', payload.liveClasses)
  addMatches('assessments', payload.assessments)
  addMatches('assessmentAttempts', payload.assessmentAttempts)
  addMatches('courseQuestions', payload.courseQuestions)
  addMatches('notifications', payload.notifications)
  addMatches('complaints', payload.complaints)

  for (const conv of payload.conversations || []) {
    if (conv.id && LEGACY_DEMO_ID_SET.has(conv.id)) {
      const convId = clampId(conv.id)
      const [msgs, members] = await Promise.all([
        safeListQuery(`conversations/${convId}/messages`),
        safeListQuery(`conversations/${convId}/members`),
      ])
      for (const m of msgs) {
        if (typeof m.id === 'string') deletes.push(['conversations', convId, 'messages', clampId(m.id)])
      }
      for (const mem of members) {
        if (typeof mem.uid === 'string') deletes.push(['conversations', convId, 'members', clampId(mem.uid)])
      }
      deletes.push(['conversations', convId])
    }
  }

  for (const pathSegments of deletes) {
    await safeDeleteDoc(pathSegments)
  }
}

export async function fetchPublicCatalogFromFirestore(includeRawDemoForAdminCleanup = false): Promise<HydrateStorePayload> {
  const [courses, tutorProfiles, tutorReviews, certificates, settingsSnap] = await Promise.all([
    safeListQuery('courses', where('status', '==', 'published')),
    safeListQuery('tutorProfiles', where('verified', '==', true), where('suspended', '==', false)),
    safeListQuery('tutorReviews', where('isHidden', '==', false)),
    safeListQuery('certificates', where('isRevoked', '==', false)),
    safeGetDoc(['settings', 'platform']),
  ])

  const filterIfNeeded = <T extends { id?: string; userId?: string }>(items: T[]) =>
    includeRawDemoForAdminCleanup ? items : excludeDemoRecords(items)

  return {
    courses: filterIfNeeded(courses as Partial<Course>[]),
    tutorProfiles: filterIfNeeded(tutorProfiles as Partial<TutorProfile>[]),
    tutorReviews: filterIfNeeded(tutorReviews as Partial<TutorReview>[]),
    certificates: filterIfNeeded(certificates as Partial<Certificate>[]),
    settings: settingsSnap.exists()
      ? (normalizeDocData(settingsSnap.data()) as Partial<PlatformSettings>)
      : undefined,
  }
}

export async function fetchUserScopedFromFirestore(
  uid: string,
  isAdminUser: boolean,
): Promise<HydrateStorePayload> {
  const cleanUid = clampId(uid)
  const isVerified = isAdminUser || Boolean(auth.currentUser?.emailVerified)

  if (!isVerified) {
    const [userPublicSnap, privateSnap] = await retryFirestoreOp(() =>
      Promise.all([
        safeGetDoc(['users', cleanUid]),
        safeGetDoc(['users', cleanUid, 'private', 'info']),
      ]),
    )
    return {
      userPublic: userPublicSnap.exists()
        ? (normalizeDocData(userPublicSnap.data()) as Partial<User>)
        : undefined,
      userPrivate: privateSnap.exists()
        ? (normalizeDocData(privateSnap.data()) as HydrateStorePayload['userPrivate'])
        : undefined,
      courses: [],
      tutorProfiles: [],
      tutorApplications: [],
      enrollments: [],
      payments: [],
      commissionAgreements: [],
      paymentAgreementAcceptances: [],
      tutorEarnings: [],
      liveClasses: [],
      assessments: [],
      assessmentAttempts: [],
      courseQuestions: [],
      notifications: [],
      complaints: [],
      conversations: [],
    }
  }

  const [
    userPublicSnap,
    allUsers,
    courses,
    tutorProfiles,
    tutorApplications,
    enrollments,
    payments,
    commissionAgreements,
    paymentAgreementAcceptances,
    tutorEarnings,
    liveClasses,
    assessments,
    assessmentAttempts,
    courseQuestions,
    notifications,
    complaints,
    conversationsRaw,
    privateSnap,
  ] = await Promise.all([
    safeGetDoc(['users', cleanUid]),
    isAdminUser ? safeListQuery('users') : Promise.resolve([]),
    isAdminUser
      ? safeListQuery('courses')
      : safeListQuery('courses', where('tutorId', '==', cleanUid)),
    isAdminUser
      ? safeListQuery('tutorProfiles')
      : safeListQuery('tutorProfiles', where('userId', '==', cleanUid)),
    isAdminUser
      ? safeListQuery('tutorApplications')
      : safeListQuery('tutorApplications', where('userId', '==', cleanUid)),
    isAdminUser
      ? safeListQuery('enrollments')
      : safeListQuery('enrollments', where('studentId', '==', cleanUid)),
    isAdminUser
      ? safeListQuery('payments')
      : safeListQuery('payments', where('studentId', '==', cleanUid)),
    isAdminUser
      ? safeListQuery('commissionAgreements')
      : safeListQuery('commissionAgreements', where('tutorId', '==', cleanUid)),
    isAdminUser
      ? safeListQuery('paymentAgreementAcceptances')
      : safeListQuery('paymentAgreementAcceptances', where('tutorUid', '==', cleanUid)),
    isAdminUser
      ? safeListQuery('tutorEarnings')
      : safeListQuery('tutorEarnings', where('tutorId', '==', cleanUid)),
    isAdminUser
      ? safeListQuery('liveClasses')
      : Promise.all([
          safeListQuery('liveClasses', where('tutorId', '==', cleanUid)),
          safeListQuery('liveClasses', where('status', 'in', ['scheduled', 'live', 'completed'])),
        ]).then(([tutorOwned, activeOrDone]) => {
          const byId = new Map<string, Record<string, unknown>>()
          for (const item of [...tutorOwned, ...activeOrDone]) {
            const key = typeof item.id === 'string' ? item.id : ''
            if (key && !byId.has(key)) byId.set(key, item)
          }
          return Array.from(byId.values())
        }),
    isAdminUser
      ? safeListQuery('assessments')
      : safeListQuery('assessments', where('isPublished', '==', true)),
    isAdminUser
      ? safeListQuery('assessmentAttempts')
      : safeListQuery('assessmentAttempts', where('studentId', '==', cleanUid)),
    isAdminUser
      ? safeListQuery('courseQuestions')
      : safeListQuery('courseQuestions', where('isSharedWithClass', '==', true)),
    isAdminUser
      ? safeListQuery('notifications')
      : safeListQuery('notifications', where('userId', '==', cleanUid)),
    isAdminUser
      ? safeListQuery('complaints')
      : safeListQuery('complaints', where('reporterId', '==', cleanUid)),
    isAdminUser
      ? safeListQuery('conversations')
      : Promise.all([
          safeListQuery('conversations', where('participantIds', 'array-contains', cleanUid)),
          safeListQuery('conversations', where('tutorUid', '==', cleanUid)),
        ]).then(([byParticipant, byTutor]) => {
          const byId = new Map<string, Record<string, unknown>>()
          for (const item of [...byParticipant, ...byTutor]) {
            const key = typeof item.id === 'string' ? item.id : ''
            if (key && !byId.has(key)) byId.set(key, item)
          }
          return Array.from(byId.values())
        }),
    safeGetDoc(['users', cleanUid, 'private', 'info']),
  ])

  const conversations: Partial<Conversation>[] = await Promise.all(
    conversationsRaw.map(async (conv) => {
      const convId = clampId(conv.id)
      const msgs = isAdminUser
        ? await safeListQuery(`conversations/${convId}/messages`)
        : await safeListQuery(
            `conversations/${convId}/messages`,
            where('participantIds', 'array-contains', cleanUid),
          )
      const sortedMsgs = [...msgs].sort((a, b) => {
        const ta = new Date(String(a.createdAt || 0)).getTime()
        const tb = new Date(String(b.createdAt || 0)).getTime()
        return ta - tb
      })
      return {
        ...(conv as Partial<Conversation>),
        messages: sortedMsgs as Conversation['messages'],
      }
    }),
  )

  const filterOutDemo = <T extends { id?: string; userId?: string }>(items: T[]) =>
    isAdminUser ? items : excludeDemoRecords(items)

  return {
    userPublic: userPublicSnap.exists()
      ? (normalizeDocData(userPublicSnap.data()) as Partial<User>)
      : undefined,
    users: isAdminUser ? (allUsers as Partial<User>[]) : undefined,
    courses: filterOutDemo(courses as Partial<Course>[]),
    tutorProfiles: filterOutDemo(tutorProfiles as Partial<TutorProfile>[]),
    tutorApplications: filterOutDemo(tutorApplications as Partial<TutorApplication>[]),
    enrollments: filterOutDemo(enrollments as Partial<Enrollment>[]),
    payments: filterOutDemo(payments as Partial<PaymentTransaction>[]),
    commissionAgreements: filterOutDemo(commissionAgreements as Partial<CommissionAgreement>[]),
    paymentAgreementAcceptances: filterOutDemo(
      paymentAgreementAcceptances as Partial<PaymentAgreementAcceptance>[],
    ),
    tutorEarnings: filterOutDemo(tutorEarnings as Partial<TutorEarning>[]),
    liveClasses: filterOutDemo(liveClasses as Partial<LiveClass>[]),
    assessments: filterOutDemo(assessments as Partial<Assessment>[]),
    assessmentAttempts: filterOutDemo(assessmentAttempts as Partial<AssessmentAttempt>[]),
    courseQuestions: filterOutDemo(courseQuestions as Partial<CourseQuestion>[]),
    notifications: filterOutDemo(notifications as Partial<NotificationItem>[]),
    complaints: filterOutDemo(complaints as Partial<Complaint>[]),
    conversations: filterOutDemo(conversations),
    userPrivate: privateSnap.exists()
      ? (normalizeDocData(privateSnap.data()) as HydrateStorePayload['userPrivate'])
      : undefined,
  }
}

export async function syncExportedSnapshotToFirestore(
  payload: SyncExportPayload,
  firebaseUid: string,
  isAdminUser: boolean,
): Promise<void> {
  const uid = clampId(firebaseUid)

  if (isAdminUser) {
    try {
      await setDoc(doc(db, 'settings', 'platform'), toFirestorePlatformSettings(payload.settings, serverTimestamp()))
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'settings/platform')
    }

    for (const tp of payload.tutorProfiles) {
      const id = clampId(tp.userId)
      try {
        await safeUpsertDoc(['tutorProfiles', id], (createdAtVal, isCreate) => {
          const base = toFirestoreTutorProfile(tp, serverTimestamp(), isCreate)
          return isCreate ? base : { ...base, createdAt: createdAtVal }
        })
      } catch (err) {
        console.warn('Non-fatal tutorProfile sync warning:', err)
      }
    }

    for (const ag of payload.commissionAgreements) {
      const id = clampId(ag.id)
      try {
        await safeUpsertDoc(['commissionAgreements', id], (createdAtVal, isCreate) => {
          const base = toFirestoreCommissionAgreement(ag, serverTimestamp(), isCreate)
          return isCreate ? base : { ...base, createdAt: createdAtVal }
        })
      } catch (err) {
        console.warn('Non-fatal commissionAgreement sync warning:', err)
      }
    }

    for (const cert of payload.certificates) {
      const id = clampId(cert.id)
      try {
        await safeUpsertDoc(['certificates', id], (createdAtVal, isCreate) => {
          const base = toFirestoreCertificate(cert, serverTimestamp(), isCreate)
          return isCreate ? base : { ...base, createdAt: createdAtVal }
        })
      } catch (err) {
        console.warn('Non-fatal certificate sync warning:', err)
      }
    }

    for (const earning of payload.tutorEarnings) {
      const id = clampId(earning.id)
      try {
        await safeUpsertDoc(['tutorEarnings', id], (createdAtVal, isCreate) => {
          const base = toFirestoreTutorEarning(earning, serverTimestamp(), isCreate)
          return isCreate ? base : { ...base, createdAt: createdAtVal }
        })
      } catch (err) {
        console.warn('Non-fatal tutorEarning sync warning:', err)
      }
    }

    for (const u of payload.users || []) {
      const targetUid = clampId(u.firebaseUid || u.id)
      if (!targetUid || LEGACY_DEMO_ID_SET.has(targetUid) || targetUid === 'user-admin-01') continue
      try {
        await safeUpsertDoc(['users', targetUid], (createdAtVal, isCreate, existingData) => {
          const preservedId = typeof existingData?.uid === 'string' && existingData.uid ? existingData.uid : targetUid
          const base = toFirestoreUserPublic({ ...(u as User), id: preservedId }, serverTimestamp(), isCreate)
          return isCreate ? base : { ...base, createdAt: createdAtVal }
        })
      } catch (err) {
        console.warn('Non-fatal user directory sync warning:', err)
      }
    }

    for (const notif of (payload.notifications || []).slice(0, 30)) {
      const id = clampId(notif.id)
      try {
        await safeUpsertDoc(['notifications', id], (createdAtVal, isCreate) => {
          const base = toFirestoreNotificationItem(notif, serverTimestamp(), isCreate)
          return isCreate ? base : { ...base, createdAt: createdAtVal }
        })
      } catch (err) {
        console.warn('Non-fatal notification sync warning:', err)
      }
    }

    for (const log of payload.auditLogs.slice(0, 15)) {
      const id = clampId(log.id)
      try {
        const snap = await safeGetDoc(['auditLogs', id])
        if (!snap.exists()) {
          await setDoc(doc(db, 'auditLogs', id), toFirestoreAuditLog(log, serverTimestamp()))
        }
      } catch (err) {
        console.warn('Non-fatal audit log sync warning:', err)
      }
    }
  } else {
    // Non-admin tutor can update their own profile fields if it already exists
    const ownProfilesToUpdate = payload.tutorProfiles.filter((t) => clampId(t.userId) === uid)
    if (ownProfilesToUpdate.length > 0) {
      const existingProfiles = await safeRawListMap('tutorProfiles', where('userId', '==', uid))
      for (const tp of ownProfilesToUpdate) {
        const existingData = existingProfiles.get(uid)
        if (existingData) {
          const base = toFirestoreTutorProfile(tp, serverTimestamp(), false)
          try {
            await setDoc(doc(db, 'tutorProfiles', uid), {
              ...base,
              slug: existingData.slug ?? base.slug,
              name: existingData.name ?? base.name,
              experienceYears: existingData.experienceYears ?? base.experienceYears,
              verified: existingData.verified,
              suspended: existingData.suspended,
              rating: existingData.rating,
              reviewCount: existingData.reviewCount,
              createdAt: existingData.createdAt,
            })
          } catch (error) {
            console.warn('Non-fatal own tutorProfile sync warning:', error)
          }
        }
      }
    }

    // Tutor accepting a pending commission agreement
    const acceptedAgreements = payload.commissionAgreements.filter(
      (a) => clampId(a.tutorId) === uid && a.status === 'active',
    )
    if (acceptedAgreements.length > 0) {
      const existingAgreements = await safeRawListMap('commissionAgreements', where('tutorId', '==', uid))
      for (const ag of acceptedAgreements) {
        const id = clampId(ag.id)
        const existingData = existingAgreements.get(id)
        if (existingData && existingData.status === 'pending_acceptance') {
          try {
            await setDoc(doc(db, 'commissionAgreements', id), {
              ...existingData,
              status: 'active',
              acceptedAt: ag.acceptedAt || new Date().toISOString(),
              updatedAt: serverTimestamp(),
            })
          } catch (error) {
            handleFirestoreError(error, OperationType.UPDATE, `commissionAgreements/${id}`)
          }
        }
      }
    }
  }

  // Payment Agreement Acceptances (immutable for tutors; admins sync all)
  const writableAcceptances = isAdminUser
    ? payload.paymentAgreementAcceptances || []
    : (payload.paymentAgreementAcceptances || []).filter(
        (acc) => clampId(acc.tutorUid) === uid && acc.status === 'active',
      )
  for (const acc of writableAcceptances) {
    const accId = clampId(acc.id)
    if (!isAdminUser) {
      try {
        const existingSnap = await safeGetDoc(['paymentAgreementAcceptances', accId])
        if (!existingSnap.exists()) {
          await setDoc(
            doc(db, 'paymentAgreementAcceptances', accId),
            toFirestorePaymentAgreementAcceptance(acc, serverTimestamp(), true),
          )
        }
      } catch (err) {
        console.warn('Non-fatal paymentAgreementAcceptance sync warning:', err)
      }
    } else {
      try {
        await safeUpsertDoc(['paymentAgreementAcceptances', accId], (createdAtVal, isCreate) => {
          const base = toFirestorePaymentAgreementAcceptance(acc, serverTimestamp(), isCreate)
          return isCreate ? base : { ...base, createdAt: createdAtVal }
        })
      } catch (err) {
        console.warn('Non-fatal paymentAgreementAcceptance admin sync warning:', err)
      }
    }
  }

  // Courses & Resources (admin or owning tutor)
  const writableCourses = isAdminUser
    ? payload.courses
    : payload.courses.filter((c) => clampId(c.tutorId) === uid)
  const existingUserCourses =
    !isAdminUser && writableCourses.length > 0
      ? await safeRawListMap('courses', where('tutorId', '==', uid))
      : undefined

  for (const course of writableCourses) {
    const cid = clampId(course.id)
    if (!isAdminUser) {
      const existingCourse = existingUserCourses?.get(cid)
      if (existingCourse && !['draft', 'pending_review'].includes(String(existingCourse.status))) {
        continue
      }
      if (!['draft', 'pending_review'].includes(course.status)) continue
      const isCreate = !existingCourse
      const createdAtVal = isCreate ? serverTimestamp() : existingCourse.createdAt ?? serverTimestamp()
      const base = toFirestoreCourse(course, serverTimestamp(), isCreate)
      try {
        await setDoc(doc(db, 'courses', cid), isCreate ? base : { ...base, createdAt: createdAtVal })
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `courses/${cid}`)
      }
    } else {
      await safeUpsertDoc(['courses', cid], (createdAtVal, isCreate) => {
        const base = toFirestoreCourse(course, serverTimestamp(), isCreate)
        return isCreate ? base : { ...base, createdAt: createdAtVal }
      })
    }

    const resources = payload.courseResources.filter((r) => clampId(r.courseId) === cid)
    if (resources.length > 0) {
      const existingResMap = !isAdminUser
        ? await safeRawListMap(`courses/${cid}/resources`, where('tutorId', '==', uid))
        : undefined
      for (const res of resources) {
        const rid = clampId(res.id)
        if (!isAdminUser) {
          const existingRes = existingResMap?.get(rid)
          const isCreate = !existingRes
          const createdAtVal = isCreate ? serverTimestamp() : existingRes.createdAt ?? serverTimestamp()
          const base = toFirestoreCourseResource(res, course.tutorId, serverTimestamp(), isCreate)
          try {
            await setDoc(
              doc(db, 'courses', cid, 'resources', rid),
              isCreate ? base : { ...base, createdAt: createdAtVal },
            )
          } catch (error) {
            handleFirestoreError(error, OperationType.WRITE, `courses/${cid}/resources/${rid}`)
          }
        } else {
          await safeUpsertDoc(['courses', cid, 'resources', rid], (createdAtVal, isCreate) => {
            const base = toFirestoreCourseResource(res, course.tutorId, serverTimestamp(), isCreate)
            return isCreate ? base : { ...base, createdAt: createdAtVal }
          })
        }
      }
    }
  }

  // Tutor Applications (admin or applicant)
  const localUserIds = new Set([uid, clampId(payload.currentUser.id)])
  const writableApps = isAdminUser
    ? payload.tutorApplications
    : payload.tutorApplications.filter((a) => localUserIds.has(clampId(a.userId)))
  const existingUserApps =
    !isAdminUser && writableApps.length > 0
      ? await safeRawListMap('tutorApplications', where('userId', '==', uid))
      : undefined
  for (const app of writableApps) {
    const aid = clampId(app.id)
    let existingData: Record<string, unknown> | undefined
    if (!isAdminUser) {
      existingData = existingUserApps?.get(aid)
      if (existingData && !['draft', 'info_required', 'rejected'].includes(String(existingData.status))) {
        continue
      }
      if (!['draft', 'submitted'].includes(app.status)) continue
    } else {
      const snap = await safeGetDoc(['tutorApplications', aid])
      existingData = snap.exists() ? snap.data() : undefined
    }
    const isCreate = !existingData
    const createdAtVal = isCreate ? serverTimestamp() : existingData?.createdAt ?? serverTimestamp()
    const normalizedApp: TutorApplication = isAdminUser ? app : { ...app, userId: uid }
    const base = toFirestoreTutorApplication(normalizedApp, serverTimestamp(), isCreate)
    if (!isAdminUser && existingData) {
      if (existingData.reviewerNotes !== undefined) {
        ;(base as Record<string, unknown>).reviewerNotes = existingData.reviewerNotes
      } else {
        delete (base as Record<string, unknown>).reviewerNotes
      }
      if (existingData.submittedAt !== undefined && !base.submittedAt) {
        ;(base as Record<string, unknown>).submittedAt = existingData.submittedAt
      }
      base.identityVerified = Boolean(existingData.identityVerified)
      base.qualificationsVerified = Boolean(existingData.qualificationsVerified)
      base.safeguardingVerified = Boolean(existingData.safeguardingVerified)
    }
    try {
      await setDoc(doc(db, 'tutorApplications', aid), isCreate ? base : { ...base, createdAt: createdAtVal })
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `tutorApplications/${aid}`)
    }
  }

  // Payments (admin or student initiated/pending)
  const writablePayments = isAdminUser
    ? payload.payments
    : payload.payments.filter((p) => clampId(p.studentId) === uid && ['initiated', 'pending'].includes(p.status))
  const existingUserPayments =
    !isAdminUser && writablePayments.length > 0
      ? await safeRawListMap('payments', where('studentId', '==', uid))
      : undefined
  for (const p of writablePayments) {
    const pid = clampId(p.id)
    if (!isAdminUser) {
      if (existingUserPayments?.has(pid)) continue
      try {
        await setDoc(doc(db, 'payments', pid), toFirestorePayment(p, serverTimestamp(), true))
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `payments/${pid}`)
      }
    } else {
      await safeUpsertDoc(['payments', pid], (createdAtVal, isCreate) => {
        const base = toFirestorePayment(p, serverTimestamp(), isCreate)
        return isCreate ? base : { ...base, createdAt: createdAtVal }
      })
    }
  }

  // Enrollments (admin creates/updates; student updates completedLessonIds)
  const courseById = new Map(payload.courses.map((c) => [c.id, c]))
  const writableEnrollments = isAdminUser
    ? payload.enrollments
    : payload.enrollments.filter((e) => clampId(e.studentId) === uid)
  for (const enr of writableEnrollments) {
    const eid = clampId(enr.id)
    const tutorId = courseById.get(enr.courseId)?.tutorId || uid
    if (!isAdminUser) {
      const snap = await safeGetDoc(['enrollments', eid])
      if (!snap.exists() || snap.data().status !== 'active') continue
    }
    await safeUpsertDoc(['enrollments', eid], (createdAtVal, isCreate) => {
      const base = toFirestoreEnrollment(enr, tutorId, serverTimestamp(), isCreate)
      return isCreate ? base : { ...base, createdAt: createdAtVal }
    })
  }

  // Live Classes
  const writableClasses = isAdminUser
    ? payload.liveClasses
    : payload.liveClasses.filter((lc) => clampId(lc.tutorId) === uid)
  for (const cls of writableClasses) {
    const lcid = clampId(cls.id)
    await safeUpsertDoc(['liveClasses', lcid], (createdAtVal, isCreate) => {
      const base = toFirestoreLiveClass(cls, serverTimestamp(), isCreate)
      return isCreate ? base : { ...base, createdAt: createdAtVal }
    })
  }

  // Assessments
  const writableAssessments = isAdminUser
    ? payload.assessments
    : payload.assessments.filter((a) => clampId(a.tutorId) === uid)
  for (const asmt of writableAssessments) {
    const asid = clampId(asmt.id)
    await safeUpsertDoc(['assessments', asid], (createdAtVal, isCreate) => {
      const base = toFirestoreAssessment(asmt, serverTimestamp(), isCreate)
      return isCreate ? base : { ...base, createdAt: createdAtVal }
    })
  }

  // Assessment Attempts
  const assessmentById = new Map(payload.assessments.map((a) => [a.id, a]))
  const writableAttempts = isAdminUser
    ? payload.assessmentAttempts
    : payload.assessmentAttempts.filter((att) => {
        const asmt = assessmentById.get(att.assessmentId)
        return clampId(att.studentId) === uid || (asmt && clampId(asmt.tutorId) === uid)
      })
  for (const att of writableAttempts) {
    const attId = clampId(att.id)
    const tutorId = assessmentById.get(att.assessmentId)?.tutorId || uid
    if (!isAdminUser) {
      const snap = await safeGetDoc(['assessmentAttempts', attId])
      if (snap.exists() && snap.data().status === 'published') continue
      if (!snap.exists() && att.tutorApproved) continue
    }
    await safeUpsertDoc(['assessmentAttempts', attId], (createdAtVal, isCreate) => {
      const base = toFirestoreAssessmentAttempt(att, tutorId, serverTimestamp(), isCreate)
      return isCreate ? base : { ...base, createdAt: createdAtVal }
    })
  }

  // Course Questions
  const writableQuestions = isAdminUser
    ? payload.courseQuestions
    : payload.courseQuestions.filter((q) => {
        const c = courseById.get(q.courseId)
        return clampId(q.studentId) === uid || (c && clampId(c.tutorId) === uid)
      })
  for (const q of writableQuestions) {
    const qid = clampId(q.id)
    const tutorId = courseById.get(q.courseId)?.tutorId || uid
    if (!isAdminUser) {
      const snap = await safeGetDoc(['courseQuestions', qid])
      if (snap.exists() && clampId(tutorId) !== uid) continue
    }
    await safeUpsertDoc(['courseQuestions', qid], (createdAtVal, isCreate) => {
      const base = toFirestoreCourseQuestion(q, tutorId, serverTimestamp(), isCreate)
      return isCreate ? base : { ...base, createdAt: createdAtVal }
    })
  }

  // Tutor Reviews
  const writableReviews = isAdminUser
    ? payload.tutorReviews
    : payload.tutorReviews.filter((r) => clampId(r.studentId) === uid || clampId(r.tutorId) === uid)
  for (const rev of writableReviews) {
    const rid = clampId(rev.id)
    if (!isAdminUser) {
      const snap = await safeGetDoc(['tutorReviews', rid])
      if (snap.exists() && clampId(rev.tutorId) !== uid) continue
      if (!snap.exists() && (clampId(rev.studentId) !== uid || rev.isHidden)) continue
    }
    await safeUpsertDoc(['tutorReviews', rid], (createdAtVal, isCreate) => {
      const base = toFirestoreTutorReview(rev, serverTimestamp(), isCreate)
      return isCreate ? base : { ...base, createdAt: createdAtVal }
    })
  }

  // Complaints
  const writableComplaints = isAdminUser
    ? payload.complaints
    : payload.complaints.filter((c) => clampId(c.reporterId) === uid)
  for (const comp of writableComplaints) {
    const cid = clampId(comp.id)
    const snap = await safeGetDoc(['complaints', cid])
    if (snap.exists() && ['resolved', 'dismissed'].includes(String(snap.data().status))) {
      continue
    }
    if (!isAdminUser && (snap.exists() || comp.status !== 'open')) continue
    await safeUpsertDoc(['complaints', cid], (createdAtVal, isCreate) => {
      const base = toFirestoreComplaint(comp, serverTimestamp(), isCreate)
      return isCreate ? base : { ...base, createdAt: createdAtVal }
    })
  }

  // Conversations & Master Gate members + messages
  const writableConversations = isAdminUser
    ? payload.conversations
    : payload.conversations.filter(
        (c) =>
          c.participantIds.some((p) => clampId(p) === uid) ||
          (c.tutorUid ? clampId(c.tutorUid) === uid : false),
      )
  for (const conv of writableConversations) {
    const convId = clampId(conv.id)
    const participantIds = clampStrList(conv.participantIds, 10, 128).map((p) => clampId(p))
    const creatorId = clampId(conv.participantIds[0] || uid)
    await safeUpsertDoc(['conversations', convId], (createdAtVal, isCreate, existingData) => {
      const resolvedCreator =
        typeof existingData?.creatorId === 'string' && existingData.creatorId
          ? existingData.creatorId
          : creatorId
      const resolvedParticipants =
        Array.isArray(existingData?.participantIds) && existingData.participantIds.length > 0
          ? (existingData.participantIds as string[])
          : participantIds
      const base = toFirestoreConversation(
        { ...conv, participantIds: resolvedParticipants },
        resolvedCreator,
        serverTimestamp(),
        isCreate,
      )
      return isCreate ? base : { ...base, createdAt: createdAtVal }
    })

    for (const pid of participantIds) {
      const isSelf = pid === uid
      if (!isAdminUser && !isSelf) continue
      const memberRole: 'student' | 'tutor' | 'admin' =
        isAdminUser && isSelf
          ? 'admin'
          : isSelf && (payload.currentUser.activeRole === 'tutor' || payload.currentUser.roles.includes('tutor'))
            ? 'tutor'
            : conv.tutorUid && clampId(conv.tutorUid) === pid
              ? 'tutor'
              : 'student'
      const memSnap = await safeGetDoc(['conversations', convId, 'members', pid])
      if (!memSnap.exists()) {
        try {
          await setDoc(doc(db, 'conversations', convId, 'members', pid), {
            uid: pid,
            role: memberRole,
            joinedAt: serverTimestamp(),
          })
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, `conversations/${convId}/members/${pid}`)
        }
      }
    }

    for (const msg of conv.messages) {
      const msgId = clampId(msg.id)
      const msgSnap = await safeGetDoc(['conversations', convId, 'messages', msgId])
      if (!msgSnap.exists()) {
        if (!isAdminUser && clampId(msg.senderId) !== uid) continue
        try {
          await setDoc(
            doc(db, 'conversations', convId, 'messages', msgId),
            toFirestoreConversationMessage(msg, participantIds, serverTimestamp()),
          )
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, `conversations/${convId}/messages/${msgId}`)
        }
      } else {
        const existingMsg = msgSnap.data()
        const shouldMarkRead =
          Boolean(msg.isRead) &&
          existingMsg.isRead !== true &&
          (isAdminUser || clampId(msg.senderId) !== uid)
        if (shouldMarkRead) {
          try {
            await setDoc(doc(db, 'conversations', convId, 'messages', msgId), {
              ...existingMsg,
              isRead: true,
              readAt: clampStr(msg.readAt || new Date().toISOString(), 64),
            })
          } catch (error) {
            console.warn('Non-fatal message read-receipt sync warning:', error)
          }
        }
      }
    }
  }
}
