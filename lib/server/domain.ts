import crypto from 'node:crypto'
import type { NextRequest } from 'next/server'
import { isConfiguredAdminEmail, isTrustedAdminIdentity } from '@/lib/auth/admin-config'
import { buildDailyRoomName } from '@/lib/integrations/daily'
import { letterGrade } from '@/lib/format'
import { calculateCommission } from '@/lib/finance/commission'
import { markProseAnswerWithAI, isAiConfigured } from '@/lib/integrations/ai'
import { dispatchNotificationMessage } from '@/lib/integrations/notifications'
import { LEGACY_DEMO_ID_SET } from '@/lib/legacy-demo-ids'
import { initiateGatewayCheckout } from '@/lib/integrations/payments'
import {
  getRawFirebaseToken,
  getRawSessionToken,
  hashPassword,
  isEmailVerifiedOrAdmin,
  verifyPassword,
  verifySessionToken,
} from './auth'
import { verifyFirebaseIdToken } from './firebase-token'
import { getStore, persistStore } from './store'
import type {
  AppRole,
  ApplicationStatus,
  Assessment,
  AssessmentAttempt,
  Certificate,
  CommissionAgreement,
  Conversation,
  Course,
  CourseQuestion,
  CourseResource,
  EducationLevel,
  Enrollment,
  LiveClass,
  PaymentAgreementAcceptance,
  PaymentTransaction,
  PayoutBatch,
  Question,
  TutorApplication,
  TutorProfile,
  TutorReview,
  User,
} from '@/lib/types'

export function getUserIdsSet(user: Pick<User, 'id' | 'firebaseUid'> | null | undefined): Set<string> {
  if (!user) return new Set()
  return new Set([user.id, ...(user.firebaseUid ? [user.firebaseUid] : [])])
}

export function matchesUserId(
  candidateId: string | undefined | null,
  user: Pick<User, 'id' | 'firebaseUid'> | null | undefined,
): boolean {
  if (!candidateId || !user) return false
  return candidateId === user.id || Boolean(user.firebaseUid && candidateId === user.firebaseUid)
}

export function isAdminUser(user: User | null | undefined): boolean {
  return Boolean(user && isEmailVerifiedOrAdmin(user) && user.roles.includes('admin'))
}

export async function requireAdminUser(req?: NextRequest): Promise<User> {
  const user = await getAuthenticatedUser(req)
  if (!user || !isAdminUser(user)) {
    throw new Error('Administrator privileges required.')
  }
  return user
}

function uuid(prefix: string) {
  return `${prefix}-${crypto.randomUUID().slice(0, 12)}`
}

export function addAuditLog(params: {
  actorId: string
  actorName: string
  action: string
  entityType: string
  entityId?: string
  details?: Record<string, unknown>
}) {
  const store = getStore()
  store.auditLogs.unshift({
    id: uuid('aud'),
    actorId: params.actorId,
    actorName: params.actorName,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    details: params.details,
    createdAt: new Date().toISOString(),
  })
}

export function pushNotification(params: {
  userId: string
  category: string
  title: string
  body: string
  link?: string
}) {
  const store = getStore()
  store.notifications.unshift({
    id: uuid('notif'),
    userId: params.userId,
    category: params.category,
    title: params.title,
    body: params.body,
    link: params.link,
    createdAt: new Date().toISOString(),
  })
  const user = store.users.find((u) => u.id === params.userId)
  if (user) {
    dispatchNotificationMessage({
      channel: 'email',
      to: user.email,
      subject: params.title,
      body: params.body,
    })
  }
}

const TUTOR_APP_PRIORITY: Record<TutorApplication['status'], number> = {
  draft: 0,
  rejected: 1,
  info_required: 2,
  submitted: 3,
  under_review: 4,
  approved: 5,
}

function appCompletenessScore(app: TutorApplication): number {
  let score = 0
  if (app.idNumber) score += 2
  if (app.residentialAddress) score += 1
  if (app.qualificationsSummary) score += 2
  if (app.referencesSummary) score += 1
  if (app.documents.length > 0) score += 3
  if (app.submittedAt) score += 2
  return score
}

export function getTutorApplicationForUser(
  userId: string,
  firebaseUid?: string,
): TutorApplication | undefined {
  const store = getStore()
  const ids = new Set([userId, ...(firebaseUid ? [firebaseUid] : [])])
  const candidates = store.tutorApplications.filter((a) => ids.has(a.userId))
  if (candidates.length === 0) return undefined
  return [...candidates].sort((a, b) => {
    const rankDiff = (TUTOR_APP_PRIORITY[b.status] ?? 0) - (TUTOR_APP_PRIORITY[a.status] ?? 0)
    if (rankDiff !== 0) return rankDiff
    const scoreDiff = appCompletenessScore(b) - appCompletenessScore(a)
    if (scoreDiff !== 0) return scoreDiff
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  })[0]
}

export function isVerifiedTutorAccount(user: User, store = getStore()): boolean {
  if (user.isSuspended) return false
  if (user.roles.includes('admin')) return true
  const userIds = new Set([user.id, ...(user.firebaseUid ? [user.firebaseUid] : [])])
  const profile = store.tutorProfiles.find((t) => userIds.has(t.userId))
  if (profile?.suspended) return false
  const application = getTutorApplicationForUser(user.id, user.firebaseUid)
  if (
    application &&
    ['submitted', 'under_review', 'info_required', 'rejected'].includes(application.status)
  ) {
    return false
  }
  const hasApprovedProfile = Boolean(profile?.verified && !profile.suspended)
  const hasTutorRole = user.roles.includes('tutor') || user.activeRole === 'tutor'
  if (application && application.status === 'draft' && !hasApprovedProfile) {
    return false
  }
  return (hasTutorRole || hasApprovedProfile) && (hasApprovedProfile || application?.status === 'approved')
}

export async function getAuthenticatedUser(req?: NextRequest): Promise<User | null> {
  const token = await getRawSessionToken(req)
  if (token) {
    const payload = verifySessionToken(token)
    if (payload) {
      const store = getStore()
      let user = store.users.find((u) => u.id === payload.userId)
      if (!user && payload.email) {
        const emailLower = payload.email.trim().toLowerCase()
        const isBootstrappedAdmin = isTrustedAdminIdentity({
          email: emailLower,
          uid: payload.userId,
          emailVerified: payload.emailVerified !== false,
        })
        const rawRoles: AppRole[] =
          payload.roles && payload.roles.length > 0
            ? payload.roles
            : [isBootstrappedAdmin ? 'admin' : payload.activeRole]
        const roles: AppRole[] = isBootstrappedAdmin
          ? Array.from(new Set<AppRole>([...rawRoles.filter((r) => r !== 'student'), 'admin']))
          : !rawRoles.includes('admin') && rawRoles.includes('tutor')
            ? ['tutor']
            : rawRoles
        const activeRole: AppRole = isBootstrappedAdmin || roles.includes('admin')
          ? payload.activeRole === 'tutor' && roles.includes('tutor')
            ? 'tutor'
            : 'admin'
          : !roles.includes('admin') && roles.includes('tutor')
            ? 'tutor'
            : payload.activeRole
        const emailVerified = payload.emailVerified !== false
        user = {
          id: payload.userId,
          email: emailLower,
          fullName: payload.fullName || emailLower.split('@')[0] || 'Nexus User',
          ...(payload.phone ? { phone: payload.phone } : {}),
          roles,
          activeRole,
          emailVerified,
          accountStatus: emailVerified ? 'active' : 'pending_verification',
          isSuspended: false,
          createdAt: new Date().toISOString(),
        }
        store.users.push(user)
        if (
          roles.includes('student') &&
          payload.intendedRole !== 'tutor' &&
          !store.studentProfiles.some((s) => s.userId === user!.id)
        ) {
          store.studentProfiles.push({
            userId: user.id,
            educationLevel: 'Senior School',
            learningInterests: ['Mathematics'],
            isMinor: false,
          })
        }
        if (
          payload.intendedRole === 'tutor' &&
          !roles.includes('tutor') &&
          !store.tutorApplications.some((a) => a.userId === user!.id)
        ) {
          store.tutorApplications.push({
            id: payload.applicationId || uuid('app'),
            userId: user.id,
            fullLegalName: user.fullName,
            email: user.email,
            phone: user.phone || '',
            residentialAddress: '',
            idNumber: '',
            teachingType: payload.teachingType || 'Academic School',
            teachesMinors: false,
            experienceYears: 0,
            qualificationsSummary: '',
            referencesSummary: '',
            subjects: payload.primarySubject?.trim() ? [payload.primarySubject.trim()] : [],
            levels: [],
            status: payload.applicationStatus || 'draft',
            documents: [],
            identityVerified: false,
            qualificationsVerified: false,
            safeguardingVerified: false,
            createdAt: new Date().toISOString(),
          })
        }
        persistStore()
      }
      if (
        user &&
        payload.intendedRole === 'tutor' &&
        !user.roles.includes('tutor') &&
        !user.roles.includes('admin')
      ) {
        const existingApp = getTutorApplicationForUser(user.id)
        if (!existingApp) {
          store.tutorApplications.push({
            id: payload.applicationId || uuid('app'),
            userId: user.id,
            fullLegalName: user.fullName,
            email: user.email,
            phone: user.phone || payload.phone || '',
            residentialAddress: '',
            idNumber: '',
            teachingType: payload.teachingType || 'Academic School',
            teachesMinors: false,
            experienceYears: 0,
            qualificationsSummary: '',
            referencesSummary: '',
            subjects: payload.primarySubject?.trim() ? [payload.primarySubject.trim()] : [],
            levels: [],
            status: payload.applicationStatus || 'draft',
            documents: [],
            identityVerified: false,
            qualificationsVerified: false,
            safeguardingVerified: false,
            createdAt: new Date().toISOString(),
          })
          persistStore()
        } else if (
          existingApp.status === 'draft' &&
          !existingApp.reviewerId &&
          !existingApp.decidedAt &&
          payload.applicationStatus &&
          payload.applicationStatus !== 'draft'
        ) {
          existingApp.status = payload.applicationStatus
          persistStore()
        }
      }
      if (user && !user.roles.includes('admin')) {
        const hasVerifiedProfile = store.tutorProfiles.some(
          (t) => t.userId === user!.id && t.verified && !t.suspended,
        )
        const userApp = getTutorApplicationForUser(user.id)
        const hasApprovedApp = userApp?.status === 'approved'
        if (hasVerifiedProfile || hasApprovedApp || user.roles.includes('tutor')) {
          if (user.roles.length !== 1 || user.roles[0] !== 'tutor' || user.activeRole !== 'tutor') {
            user.roles = ['tutor']
            user.activeRole = 'tutor'
            persistStore()
          }
        }
      }
      if (user && typeof payload.emailVerified === 'boolean') {
        if (payload.emailVerified && user.emailVerified === false) {
          user.emailVerified = true
          user.accountStatus = user.isSuspended ? 'suspended' : 'active'
          persistStore()
        } else if (!payload.emailVerified && user.emailVerified !== false) {
          user.emailVerified = false
          user.accountStatus = user.isSuspended ? 'suspended' : 'pending_verification'
          persistStore()
        }
      }
      if (
        user &&
        !user.isSuspended &&
        isTrustedAdminIdentity({
          email: user.email,
          uid: user.firebaseUid || user.id,
          emailVerified: user.emailVerified !== false && payload.emailVerified !== false,
        })
      ) {
        if (!user.roles.includes('admin') || user.activeRole === 'student') {
          user.roles = Array.from(new Set<AppRole>([...user.roles.filter((r) => r !== 'student'), 'admin']))
          if (user.activeRole === 'student' || !user.roles.includes(user.activeRole)) {
            user.activeRole = 'admin'
          }
          persistStore()
        }
      } else if (user && user.roles.includes('admin') && user.activeRole === 'student') {
        user.roles = Array.from(new Set<AppRole>([...user.roles.filter((r) => r !== 'student'), 'admin']))
        user.activeRole = 'admin'
        persistStore()
      }
      if (
        user &&
        payload.isVerifiedTutor &&
        user.roles.includes('tutor') &&
        !user.roles.includes('admin') &&
        !store.tutorProfiles.some((t) => t.userId === user!.id || t.userId === user!.firebaseUid)
      ) {
        const existingApp = getTutorApplicationForUser(user.id, user.firebaseUid)
        if (!existingApp || existingApp.status === 'approved') {
          const baseSlug =
            user.fullName
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-+|-+$/g, '') || 'tutor'
          store.tutorProfiles.push({
            userId: user.id,
            slug: `${baseSlug}-${user.id.slice(-4).replace(/[^a-zA-Z0-9_-]/g, 't')}`,
            name: user.fullName || 'Verified Tutor',
            title: `${payload.primarySubject || 'Subject'} Educator`,
            verified: true,
            suspended: false,
            subjects: payload.primarySubject ? [payload.primarySubject] : ['Mathematics'],
            levels: ['Senior School'],
            bio: 'Verified educator on Nexus E-Learning.',
            methodology: 'Structured lessons, live Q&A and rubric-guided assessments.',
            qualifications: [],
            experienceYears: 1,
            rating: 5.0,
            reviewCount: 0,
            availability: 'Flexible',
            joinedAt: new Date().toISOString().slice(0, 10),
          })
          persistStore()
        }
      }
      if (user && !user.isSuspended) return user
    }
  }

  const fbToken =
    (await getRawFirebaseToken(req)) ??
    (token && token.split('.').length === 3 ? token : null)
  if (!fbToken) return null

  try {
    const decoded = await verifyFirebaseIdToken(fbToken, { allowUnverified: true })
    const store = getStore()
    const emailLower = decoded.email.trim().toLowerCase()
    const existing = store.users.find(
      (u) =>
        u.firebaseUid === decoded.uid ||
        u.id === decoded.uid ||
        u.email.toLowerCase() === emailLower,
    )
    if (existing) {
      if (decoded.emailVerified === false && existing.emailVerified !== false) {
        existing.emailVerified = false
        existing.accountStatus = existing.isSuspended ? 'suspended' : 'pending_verification'
        persistStore()
      }
      return existing.isSuspended ? null : existing
    }
    if (isTrustedAdminIdentity({ email: emailLower, uid: decoded.uid, emailVerified: decoded.emailVerified })) {
      const admin = upsertFirebaseUser({
        uid: decoded.uid,
        email: decoded.email,
        fullName: decoded.name,
        emailVerified: decoded.emailVerified,
      })
      return admin.isSuspended ? null : admin
    }
    return null
  } catch {
    return null
  }
}

export function switchUserActiveRole(userId: string, targetRole: AppRole): User {
  const store = getStore()
  const user = store.users.find((u) => u.id === userId)
  if (!user) throw new Error('Account not found.')
  if (user.isSuspended) throw new Error('This account has been suspended.')
  if (!user.roles.includes('admin') && targetRole !== user.activeRole) {
    throw new Error(
      'Student and tutor accounts are strictly separated. Please use a separate email address to access the other portal.',
    )
  }
  if (!user.roles.includes(targetRole)) {
    throw new Error(`You do not have ${targetRole} portal access yet.`)
  }
  user.activeRole = targetRole
  persistStore()
  return user
}

export function registerStudentAccount(params: {
  fullName: string
  email: string
  password: string
  phone?: string
  educationLevel?: EducationLevel
  isMinor?: boolean
  guardianName?: string
  guardianRelationship?: string
  guardianPhone?: string
  guardianEmail?: string
  guardianConsent?: boolean
}): User {
  const store = getStore()
  const email = params.email.trim().toLowerCase()
  const existingUser = store.users.find((u) => u.email.toLowerCase() === email)
  if (existingUser) {
    const isTutorAccount =
      existingUser.roles.includes('tutor') ||
      store.tutorApplications.some((a) => a.userId === existingUser.id) ||
      store.tutorProfiles.some((t) => t.userId === existingUser.id)
    if (isTutorAccount) {
      throw new Error(
        'This email is already registered as a tutor account. Student and tutor accounts must use separate email addresses.',
      )
    }
    throw new Error('A student account with this email already exists. Please sign in instead.')
  }
  if (params.isMinor && !params.guardianConsent) {
    throw new Error('Guardian consent is required for learners under 18.')
  }
  const userId = uuid('usr')
  const user: User = {
    id: userId,
    email,
    fullName: params.fullName.trim(),
    phone: params.phone?.trim(),
    roles: ['student'],
    activeRole: 'student',
    emailVerified: true,
    isSuspended: false,
    passwordHash: hashPassword(params.password),
    createdAt: new Date().toISOString(),
  }
  store.users.push(user)
  store.studentProfiles.push({
    userId,
    educationLevel: params.educationLevel || 'Senior School',
    learningInterests: ['Mathematics'],
    isMinor: Boolean(params.isMinor),
    guardian: params.isMinor
      ? {
          fullName: params.guardianName || '',
          relationship: params.guardianRelationship || 'Parent / Guardian',
          phone: params.guardianPhone || '',
          email: params.guardianEmail || '',
          consentGranted: Boolean(params.guardianConsent),
          consentTimestamp: new Date().toISOString(),
        }
      : undefined,
  })

  pushNotification({
    userId,
    category: 'account',
    title: 'Welcome to Nexus E-Learning',
    body: 'Your student account is active. Explore courses and verified tutors anytime.',
    link: '/student/dashboard',
  })

  addAuditLog({
    actorId: userId,
    actorName: user.fullName,
    action: 'REGISTER_STUDENT_ACCOUNT',
    entityType: 'user',
    entityId: userId,
  })
  persistStore()
  return user
}

export function registerTutorApplicantAccount(params: {
  fullName: string
  email: string
  password: string
  phone?: string
  teachingType?: TutorApplication['teachingType']
  primarySubject?: string
}): User {
  const store = getStore()
  const email = params.email.trim().toLowerCase()
  const existingUser = store.users.find((u) => u.email.toLowerCase() === email)
  if (existingUser) {
    const isTutorAccount =
      existingUser.roles.includes('tutor') ||
      store.tutorApplications.some((a) => a.userId === existingUser.id) ||
      store.tutorProfiles.some((t) => t.userId === existingUser.id)
    if (isTutorAccount) {
      throw new Error(
        'A tutor account with this email already exists. Please sign in to continue your verification application.',
      )
    }
    throw new Error(
      'This email is already registered as a student account. Student and tutor accounts must use separate email addresses.',
    )
  }
  const userId = uuid('usr')
  const user: User = {
    id: userId,
    email,
    fullName: params.fullName.trim(),
    phone: params.phone?.trim(),
    // Tutor role is granted only after administrator verification of credentials
    roles: ['student'],
    activeRole: 'student',
    emailVerified: true,
    isSuspended: false,
    passwordHash: hashPassword(params.password),
    createdAt: new Date().toISOString(),
  }
  store.users.push(user)

  store.tutorApplications.push({
    id: uuid('app'),
    userId,
    fullLegalName: user.fullName,
    email: user.email,
    phone: user.phone || '',
    residentialAddress: '',
    idNumber: '',
    teachingType: params.teachingType || 'Academic School',
    teachesMinors: false,
    experienceYears: 0,
    qualificationsSummary: '',
    referencesSummary: '',
    subjects: params.primarySubject?.trim() ? [params.primarySubject.trim()] : [],
    levels: [],
    status: 'draft',
    documents: [],
    identityVerified: false,
    qualificationsVerified: false,
    safeguardingVerified: false,
    createdAt: new Date().toISOString(),
  })

  pushNotification({
    userId,
    category: 'account',
    title: 'Welcome to Nexus E-Learning Tutor Onboarding',
    body: 'Your account is ready. Complete and submit your tutor verification application to start teaching.',
    link: '/tutor/application',
  })

  addAuditLog({
    actorId: userId,
    actorName: user.fullName,
    action: 'REGISTER_TUTOR_APPLICANT',
    entityType: 'user',
    entityId: userId,
  })
  persistStore()
  return user
}

export function registerAccount(params: {
  fullName: string
  email: string
  password: string
  phone?: string
  intendedRole?: 'student' | 'tutor'
  educationLevel?: EducationLevel
  isMinor?: boolean
  guardianName?: string
  guardianRelationship?: string
  guardianPhone?: string
  guardianEmail?: string
  guardianConsent?: boolean
  teachingType?: TutorApplication['teachingType']
  primarySubject?: string
}): User {
  if (params.intendedRole === 'tutor') {
    return registerTutorApplicantAccount({
      fullName: params.fullName,
      email: params.email,
      password: params.password,
      phone: params.phone,
      teachingType: params.teachingType,
      primarySubject: params.primarySubject,
    })
  }
  return registerStudentAccount(params)
}

export function authenticateUser(email: string, password: string): User {
  const store = getStore()
  const user = store.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase())
  if (!user) {
    throw new Error('Invalid email or password.')
  }
  if (user.isSuspended) {
    throw new Error('This account has been suspended. Please contact support.')
  }
  // Check ADMIN_BOOTSTRAP_PASSWORD override if user is admin and env var is set
  if (user.roles.includes('admin') && process.env.ADMIN_BOOTSTRAP_PASSWORD?.trim()) {
    if (password === process.env.ADMIN_BOOTSTRAP_PASSWORD.trim()) {
      return user
    }
  }
  if (!user.passwordHash || !verifyPassword(password, user.passwordHash)) {
    throw new Error('Invalid email or password.')
  }
  return user
}

export function requestPasswordReset(email: string): { resetToken?: string } {
  const store = getStore()
  const user = store.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase())
  if (!user) return {}
  const token = crypto.randomBytes(20).toString('hex')
  store.passwordResetTokens.push({
    token,
    userId: user.id,
    expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
    used: false,
  })
  dispatchNotificationMessage({
    channel: 'email',
    to: user.email,
    subject: 'Nexus E-Learning Password Reset',
    body: `Use reset token ${token} to reset your password within 30 minutes.`,
  })
  persistStore()
  return process.env.NODE_ENV === 'production' ? {} : { resetToken: token }
}

export function resetPasswordWithToken(token: string, newPassword: string): void {
  const store = getStore()
  const record = store.passwordResetTokens.find(
    (t) => t.token === token && !t.used && new Date(t.expiresAt).getTime() > Date.now(),
  )
  if (!record) {
    throw new Error('Invalid or expired password reset token.')
  }
  const user = store.users.find((u) => u.id === record.userId)
  if (!user) throw new Error('User account not found.')
  user.passwordHash = hashPassword(newPassword)
  record.used = true
  persistStore()
}

// Tutor Applications & Verification -------------------------------------------

function isValidPhoneValue(phone: string): boolean {
  const trimmed = phone.trim()
  if (!/^[+0-9()\-\s]{7,24}$/.test(trimmed)) return false
  const digits = trimmed.replace(/\D/g, '')
  return digits.length >= 9 && digits.length <= 15
}

function isValidNationalIdOrPassport(idNumber: string): boolean {
  const trimmed = idNumber.trim()
  if (!/^[A-Za-z0-9\-/ ]{5,24}$/.test(trimmed)) return false
  const alnum = trimmed.replace(/[^A-Za-z0-9]/g, '')
  return alnum.length >= 5 && alnum.length <= 20
}

function isSafeDocumentStoragePath(storagePath: string): boolean {
  if (!storagePath || storagePath.includes('..') || storagePath.includes('\\')) return false
  return (
    storagePath.startsWith('tutor-verification/') ||
    storagePath.startsWith('private/tutor-docs/')
  )
}

export function upsertTutorApplication(
  userId: string,
  input: Omit<
    TutorApplication,
    | 'id'
    | 'userId'
    | 'status'
    | 'documents'
    | 'identityVerified'
    | 'qualificationsVerified'
    | 'safeguardingVerified'
    | 'createdAt'
  > & {
    submitNow?: boolean
    newDocuments?: {
      kind: TutorApplication['documents'][number]['kind']
      fileName: string
      mimeType: string
      sizeBytes: number
      storagePath?: string
    }[]
  },
  firebaseUid?: string,
): TutorApplication {
  if (input.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
    throw new Error('Please enter a valid email address.')
  }
  if (input.phone.trim() && !isValidPhoneValue(input.phone)) {
    throw new Error('Please enter a valid phone number (9 to 15 digits, e.g. +254712345678).')
  }
  if (input.idNumber.trim() && !isValidNationalIdOrPassport(input.idNumber)) {
    throw new Error('Please enter a valid National ID or Passport number (5 to 20 letters/digits).')
  }
  if (input.tscNumber?.trim() && !/^[A-Za-z0-9\-/]{3,24}$/.test(input.tscNumber.trim())) {
    throw new Error('TSC / licence number must be 3 to 24 letters, digits, or hyphens.')
  }
  if (
    !Number.isInteger(input.experienceYears) ||
    input.experienceYears < 0 ||
    input.experienceYears > 60
  ) {
    throw new Error('Years of teaching experience must be a whole number between 0 and 60.')
  }

  if (input.submitNow) {
    if (input.fullLegalName.trim().length < 2) throw new Error('Please enter your full legal name.')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
      throw new Error('Please enter a valid email address.')
    }
    if (!isValidPhoneValue(input.phone)) {
      throw new Error('Please enter a valid phone number (9 to 15 digits, e.g. +254712345678).')
    }
    if (!isValidNationalIdOrPassport(input.idNumber)) {
      throw new Error('Please enter a valid National ID or Passport number (5 to 20 letters/digits).')
    }
    if (input.residentialAddress.trim().length < 5) {
      throw new Error('Please enter your complete residential address (at least 5 characters).')
    }
    if (input.qualificationsSummary.trim().length < 5) {
      throw new Error('Please describe your academic qualifications and institutions.')
    }
    if (input.referencesSummary.trim().length < 5) {
      throw new Error('Please list at least one professional referee.')
    }
    if (!input.subjects.length) throw new Error('Please select at least one teaching subject.')
    if (!input.levels.length) throw new Error('Please select at least one education level.')
  }

  const store = getStore()
  let app = getTutorApplicationForUser(userId, firebaseUid)
  if (!app) {
    app = {
      id: uuid('app'),
      userId,
      fullLegalName: input.fullLegalName.trim(),
      email: input.email.trim(),
      phone: input.phone.trim(),
      residentialAddress: input.residentialAddress.trim(),
      idNumber: input.idNumber.trim(),
      teachingType: input.teachingType,
      teachesMinors: input.teachesMinors,
      tscNumber: input.tscNumber?.trim() || undefined,
      experienceYears: input.experienceYears,
      qualificationsSummary: input.qualificationsSummary.trim(),
      referencesSummary: input.referencesSummary.trim(),
      subjects: input.subjects,
      levels: input.levels,
      status: input.submitNow ? 'submitted' : 'draft',
      documents: [],
      identityVerified: false,
      qualificationsVerified: false,
      safeguardingVerified: false,
      submittedAt: input.submitNow ? new Date().toISOString() : undefined,
      createdAt: new Date().toISOString(),
    }
    store.tutorApplications.push(app)
  } else {
    if (app.status === 'approved') {
      throw new Error('Application is already approved.')
    }
    if (app.status === 'submitted' || app.status === 'under_review') {
      throw new Error('Your verification application has already been submitted and is awaiting administrator review.')
    }
    app.fullLegalName = input.fullLegalName.trim()
    app.email = input.email.trim()
    app.phone = input.phone.trim()
    app.residentialAddress = input.residentialAddress.trim()
    app.idNumber = input.idNumber.trim()
    app.teachingType = input.teachingType
    app.teachesMinors = input.teachesMinors
    app.tscNumber = input.tscNumber?.trim() || undefined
    app.experienceYears = input.experienceYears
    app.qualificationsSummary = input.qualificationsSummary.trim()
    app.referencesSummary = input.referencesSummary.trim()
    app.subjects = input.subjects
    app.levels = input.levels
    if (input.submitNow) {
      app.status = 'submitted'
      app.submittedAt = new Date().toISOString()
    }
  }

  if (input.newDocuments?.length) {
    for (const d of input.newDocuments) {
      const safeName = d.fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'document'
      const resolvedStoragePath =
        d.storagePath && isSafeDocumentStoragePath(d.storagePath)
          ? d.storagePath
          : `private/tutor-docs/${app.id}/${Date.now()}-${safeName}`
      const duplicate = app.documents.some(
        (existingDoc) =>
          existingDoc.storagePath === resolvedStoragePath ||
          (existingDoc.kind === d.kind &&
            existingDoc.fileName === d.fileName &&
            existingDoc.sizeBytes === d.sizeBytes),
      )
      if (!duplicate) {
        app.documents.push({
          id: uuid('doc'),
          applicationId: app.id,
          kind: d.kind,
          fileName: d.fileName,
          mimeType: d.mimeType,
          sizeBytes: d.sizeBytes,
          storagePath: resolvedStoragePath,
          uploadedAt: new Date().toISOString(),
        })
      }
    }
  }

  if (input.submitNow) {
    const admins = store.users.filter((u) => u.roles.includes('admin'))
    for (const admin of admins) {
      pushNotification({
        userId: admin.id,
        category: 'verification',
        title: 'New tutor application submitted',
        body: `${app.fullLegalName} submitted verification documents for review.`,
        link: '/admin/tutor-applications',
      })
    }
  }

  persistStore()
  return app
}

export function reviewTutorApplication(params: {
  applicationId: string
  admin: User
  status: 'under_review' | 'info_required' | 'approved' | 'rejected'
  reviewerNotes: string
  identityVerified: boolean
  qualificationsVerified: boolean
  safeguardingVerified: boolean
  initialPlatformPercent?: number
}): TutorApplication {
  if (!isAdminUser(params.admin)) {
    throw new Error('Verified administrator privileges required to review tutor applications.')
  }
  const store = getStore()
  const app = store.tutorApplications.find((a) => a.id === params.applicationId)
  if (!app) throw new Error('Tutor application not found.')

  const previousStatus: ApplicationStatus = app.status
  const trimmedNotes = params.reviewerNotes.trim()

  if (params.status === 'approved') {
    if (previousStatus === 'draft' || previousStatus === 'rejected') {
      throw new Error('Tutor application must be submitted by the applicant before approval.')
    }
    if (!params.identityVerified || !params.qualificationsVerified) {
      throw new Error('Identity and qualifications verification checks must both be confirmed before approving a tutor.')
    }
    if (app.teachesMinors && !params.safeguardingVerified) {
      throw new Error('Safeguarding clearance is mandatory before approving a tutor who teaches minors.')
    }
    if (!app.fullLegalName.trim() || !app.email.trim() || !app.phone.trim() || app.subjects.length === 0) {
      throw new Error('Application is incomplete and cannot be approved.')
    }
  }

  if ((params.status === 'rejected' || params.status === 'info_required') && !trimmedNotes) {
    throw new Error('Reviewer notes explaining the decision or required information are mandatory.')
  }

  const nowIso = new Date().toISOString()
  app.status = params.status
  app.reviewerId = params.admin.id
  app.reviewerNotes = trimmedNotes
  app.identityVerified = params.identityVerified
  app.qualificationsVerified = params.qualificationsVerified
  app.safeguardingVerified = params.safeguardingVerified

  if (params.status === 'approved' || params.status === 'rejected' || params.status === 'info_required') {
    app.decidedAt = nowIso
  }

  app.decisionHistory = app.decisionHistory || []
  app.decisionHistory.unshift({
    id: uuid('dec'),
    applicationId: app.id,
    tutorUid: app.userId,
    adminUid: params.admin.id,
    adminName: params.admin.fullName,
    previousStatus,
    newStatus: params.status,
    timestamp: nowIso,
    notes: trimmedNotes,
    identityVerified: params.identityVerified,
    qualificationsVerified: params.qualificationsVerified,
    safeguardingVerified: params.safeguardingVerified,
  })

  if (params.status === 'approved') {
    let applicant = store.users.find((u) => matchesUserId(app.userId, u))
    if (applicant) {
      applicant.roles = applicant.roles.includes('admin') ? ['admin', 'tutor'] : ['tutor']
      applicant.activeRole = applicant.roles.includes('admin') ? 'admin' : 'tutor'
      if (!applicant.fullName && app.fullLegalName) applicant.fullName = app.fullLegalName
      if (!applicant.phone && app.phone) applicant.phone = app.phone
      applicant.updatedAt = nowIso
      store.studentProfiles = store.studentProfiles.filter((s) => !matchesUserId(s.userId, applicant))
    } else {
      applicant = {
        id: app.userId,
        firebaseUid: app.userId,
        email: app.email,
        fullName: app.fullLegalName,
        phone: app.phone || undefined,
        roles: ['tutor'],
        activeRole: 'tutor',
        emailVerified: true,
        accountStatus: 'active',
        isSuspended: false,
        createdAt: app.createdAt || nowIso,
        updatedAt: nowIso,
      }
      store.users.push(applicant)
    }
    const existingTutor = store.tutorProfiles.find((t) => matchesUserId(t.userId, applicant) || t.userId === app.userId)
    if (!existingTutor) {
      const baseSlug =
        app.fullLegalName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'tutor'
      const slug = `${baseSlug}-${app.userId.slice(-4).replace(/[^a-zA-Z0-9_-]/g, 't')}`
      store.tutorProfiles.push({
        userId: app.userId,
        slug,
        name: app.fullLegalName || applicant.fullName || 'Verified Tutor',
        title: `${app.subjects[0] || 'Subject'} Educator`,
        verified: true,
        suspended: applicant.isSuspended,
        subjects: app.subjects.length ? app.subjects : ['Mathematics'],
        levels: app.levels.length ? app.levels : ['Senior School'],
        bio: app.qualificationsSummary || 'Verified educator on Nexus E-Learning.',
        methodology: 'Structured lessons, live Q&A and rubric-guided assessments.',
        qualifications: app.qualificationsSummary
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        experienceYears: app.experienceYears,
        rating: 5.0,
        reviewCount: 0,
        availability: 'Flexible',
        joinedAt: nowIso.slice(0, 10),
      })
    } else {
      existingTutor.verified = true
      existingTutor.suspended = applicant.isSuspended
    }

    // Create initial commission agreement awaiting tutor acceptance if none exists
    const hasAgreement = store.commissionAgreements.some(
      (ag) => matchesUserId(ag.tutorId, applicant) || ag.tutorId === app.userId,
    )
    if (!hasAgreement) {
      const platformPct = params.initialPlatformPercent ?? store.settings.defaultPlatformCommissionPercent
      createCommissionAgreement({
        tutorId: app.userId,
        admin: params.admin,
        platformPercent: platformPct,
        applicableServices: 'Courses, live classes & assessments',
        effectiveFrom: nowIso.slice(0, 10),
      })
    }
  }

  pushNotification({
    userId: app.userId,
    category: 'verification',
    title: `Tutor application update: ${params.status.replace('_', ' ')}`,
    body: trimmedNotes || 'Your tutor application status has been updated.',
    link: '/tutor/application',
  })

  addAuditLog({
    actorId: params.admin.id,
    actorName: params.admin.fullName,
    action: `TUTOR_APPLICATION_${params.status.toUpperCase()}`,
    entityType: 'tutor_application',
    entityId: app.id,
    details: {
      applicantId: app.userId,
      previousStatus,
      newStatus: params.status,
      identityVerified: params.identityVerified,
      qualificationsVerified: params.qualificationsVerified,
      safeguardingVerified: params.safeguardingVerified,
    },
  })

  persistStore()
  return app
}

export function setAccountSuspension(params: {
  targetId: string
  admin: User
  suspended: boolean
}): { user?: User; tutor?: TutorProfile; updatedCourses: number } {
  if (!isAdminUser(params.admin)) {
    throw new Error('Administrator privileges required.')
  }
  const store = getStore()
  const targetUser = store.users.find((u) => matchesUserId(params.targetId, u))
  const tutor = store.tutorProfiles.find(
    (t) => t.userId === params.targetId || (targetUser ? matchesUserId(t.userId, targetUser) : false),
  )

  if (!targetUser && !tutor) {
    throw new Error('Account or tutor profile not found.')
  }
  if (targetUser && matchesUserId(params.admin.id, targetUser)) {
    throw new Error('Cannot suspend your own administrator account.')
  }

  const nowIso = new Date().toISOString()
  if (targetUser) {
    targetUser.isSuspended = params.suspended
    targetUser.accountStatus = params.suspended
      ? 'suspended'
      : targetUser.emailVerified
        ? 'active'
        : 'pending_verification'
    targetUser.updatedAt = nowIso
  }

  if (tutor) {
    tutor.suspended = params.suspended
  }

  let updatedCourses = 0
  if (params.suspended) {
    for (const c of store.courses) {
      const ownsCourse =
        c.tutorId === params.targetId ||
        (targetUser ? matchesUserId(c.tutorId, targetUser) : false) ||
        (tutor ? c.tutorId === tutor.userId : false)
      if (ownsCourse && (c.status === 'published' || c.status === 'pending_review')) {
        c.status = 'suspended'
        updatedCourses += 1
      }
    }
  }

  addAuditLog({
    actorId: params.admin.id,
    actorName: params.admin.fullName,
    action: params.suspended ? 'SUSPEND_ACCOUNT' : 'REINSTATE_ACCOUNT',
    entityType: tutor ? 'tutor_profile' : 'user',
    entityId: targetUser?.id || tutor?.userId || params.targetId,
    details: { suspended: params.suspended, updatedCourses },
  })

  const notifyId = targetUser?.id || tutor?.userId
  if (notifyId) {
    pushNotification({
      userId: notifyId,
      category: 'account',
      title: params.suspended ? 'Account suspended' : 'Account reinstated',
      body: params.suspended
        ? 'Your Nexus E-Learning account has been suspended by an administrator. Please contact support.'
        : 'Your Nexus E-Learning account has been reinstated.',
    })
  }

  persistStore()
  return { user: targetUser, tutor, updatedCourses }
}

// Commission Agreements -------------------------------------------------------

export function createCommissionAgreement(params: {
  tutorId: string
  admin: User
  platformPercent: number
  applicableServices: string
  effectiveFrom: string
}): CommissionAgreement {
  const store = getStore()
  if (params.platformPercent < 0 || params.platformPercent > 100) {
    throw new Error('Platform commission percentage must be between 0 and 100.')
  }
  const tutor = store.tutorProfiles.find((t) => t.userId === params.tutorId)
  if (!tutor) throw new Error('Tutor profile not found.')

  const existingVersions = store.commissionAgreements
    .filter((a) => a.tutorId === params.tutorId)
    .map((a) => a.version)
  const nextVersion = existingVersions.length ? Math.max(...existingVersions) + 1 : 1

  const agreement: CommissionAgreement = {
    id: uuid('agr'),
    tutorId: params.tutorId,
    tutorName: tutor.name,
    version: nextVersion,
    platformPercent: params.platformPercent,
    tutorPercent: 100 - params.platformPercent,
    applicableServices: params.applicableServices,
    status: 'pending_acceptance',
    effectiveFrom: params.effectiveFrom,
    approvedBy: params.admin.id,
    createdAt: new Date().toISOString(),
  }

  store.commissionAgreements.unshift(agreement)
  pushNotification({
    userId: params.tutorId,
    category: 'agreement',
    title: `Revenue-sharing agreement v${nextVersion} ready for acceptance`,
    body: `Terms: ${agreement.tutorPercent}% tutor share / ${agreement.platformPercent}% platform commission.`,
    link: '/tutor/earnings',
  })
  addAuditLog({
    actorId: params.admin.id,
    actorName: params.admin.fullName,
    action: 'CREATE_COMMISSION_AGREEMENT',
    entityType: 'commission_agreement',
    entityId: agreement.id,
    details: { tutorId: params.tutorId, version: nextVersion, platformPercent: params.platformPercent },
  })
  persistStore()
  return agreement
}

export function getTutorPaymentAgreementState(
  tutorUserOrId: User | string,
  store = getStore(),
): {
  agreements: CommissionAgreement[]
  acceptances: PaymentAgreementAcceptance[]
  latestAgreement?: CommissionAgreement
  pendingAgreement?: CommissionAgreement
  activeAgreement?: CommissionAgreement
  latestAcceptance?: PaymentAgreementAcceptance
  hasAcceptedLatest: boolean
} {
  let idSet: Set<string>
  if (typeof tutorUserOrId === 'string') {
    const matchedUser = store.users.find(
      (u) => u.id === tutorUserOrId || u.firebaseUid === tutorUserOrId,
    )
    idSet = new Set([
      tutorUserOrId,
      ...(matchedUser ? [matchedUser.id, ...(matchedUser.firebaseUid ? [matchedUser.firebaseUid] : [])] : []),
    ])
  } else {
    idSet = getUserIdsSet(tutorUserOrId)
  }

  const agreements = store.commissionAgreements
    .filter((a) => idSet.has(a.tutorId))
    .sort((a, b) => {
      if (b.version !== a.version) return b.version - a.version
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    })

  const latestAgreement = agreements[0]
  const pendingAgreement = agreements.find((a) => a.status === 'pending_acceptance')
  const activeAgreement =
    latestAgreement && latestAgreement.status === 'active' && !pendingAgreement
      ? latestAgreement
      : undefined
  const hasAcceptedLatest = Boolean(activeAgreement)
  const acceptances = store.paymentAgreementAcceptances
    .filter((acc) => idSet.has(acc.tutorUid))
    .sort((a, b) => {
      if (b.agreementVersion !== a.agreementVersion) return b.agreementVersion - a.agreementVersion
      return new Date(b.acceptedAt).getTime() - new Date(a.acceptedAt).getTime()
    })
  const latestAcceptance = activeAgreement
    ? acceptances.find((acc) => acc.agreementId === activeAgreement.id && acc.status === 'active') ||
      acceptances.find(
        (acc) => acc.agreementVersion === activeAgreement.version && acc.status === 'active',
      )
    : undefined

  return {
    agreements,
    acceptances,
    latestAgreement,
    pendingAgreement,
    activeAgreement,
    latestAcceptance,
    hasAcceptedLatest,
  }
}

export function acceptCommissionAgreement(agreementId: string, tutorUser: User): CommissionAgreement {
  const store = getStore()
  const agreement = store.commissionAgreements.find((a) => a.id === agreementId)
  if (!agreement) throw new Error('Agreement not found.')
  if (!matchesUserId(agreement.tutorId, tutorUser)) throw new Error('Forbidden.')
  if (agreement.status !== 'pending_acceptance') {
    throw new Error('Agreement is not awaiting acceptance.')
  }

  const nowIso = new Date().toISOString()

  // Supersede previous active agreements & acceptance records for this tutor
  for (const existing of store.commissionAgreements) {
    if (matchesUserId(existing.tutorId, tutorUser) && existing.status === 'active') {
      existing.status = 'superseded'
    }
  }
  for (const existingAcc of store.paymentAgreementAcceptances) {
    if (matchesUserId(existingAcc.tutorUid, tutorUser) && existingAcc.status === 'active') {
      existingAcc.status = 'superseded'
      existingAcc.updatedAt = nowIso
    }
  }

  agreement.status = 'active'
  agreement.acceptedAt = nowIso

  const acceptance: PaymentAgreementAcceptance = {
    id: uuid('acc'),
    tutorUid: agreement.tutorId,
    agreementId: agreement.id,
    agreementVersion: agreement.version,
    commissionPercentage: agreement.platformPercent,
    tutorSharePercentage: agreement.tutorPercent,
    acceptedAt: nowIso,
    status: 'active',
    createdAt: nowIso,
    updatedAt: nowIso,
  }
  store.paymentAgreementAcceptances.unshift(acceptance)

  addAuditLog({
    actorId: tutorUser.id,
    actorName: tutorUser.fullName,
    action: 'ACCEPT_COMMISSION_AGREEMENT',
    entityType: 'commission_agreement',
    entityId: agreement.id,
    details: {
      acceptanceId: acceptance.id,
      version: agreement.version,
      tutorPercent: agreement.tutorPercent,
      platformPercent: agreement.platformPercent,
    },
  })
  persistStore()
  return agreement
}

// Courses & Materials ---------------------------------------------------------

export function createCourse(
  tutorUser: User,
  input: {
    title: string
    subject: string
    level: EducationLevel
    summary: string
    methodology: string
    objectives: string[]
    assessmentApproach: string
    liveClassesPerWeek: number
    maxEnrollment?: number
    modules: { title: string; lessons: { title: string; isPreview?: boolean; durationMinutes?: number }[] }[]
    plans: { label: string; durationDays: number; priceKes: number }[]
    submitForReview: boolean
  },
): Course {
  const store = getStore()
  const tutor = store.tutorProfiles.find((t) => matchesUserId(t.userId, tutorUser))
  if (!tutor || !tutor.verified || tutor.suspended || tutorUser.isSuspended) {
    throw new Error('Only verified, active tutors can create courses.')
  }
  const agreementState = getTutorPaymentAgreementState(tutorUser, store)
  if (input.submitForReview && !agreementState.hasAcceptedLatest) {
    throw new Error(
      agreementState.pendingAgreement
        ? `Please accept the latest payment agreement and commission agreement (v${agreementState.pendingAgreement.version}) before submitting a course for publication.`
        : 'You must accept an active revenue-sharing commission agreement before submitting a paid course for publication.',
    )
  }

  const courseId = `${input.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32)}-${crypto.randomUUID().slice(0, 4)}`
  const course: Course = {
    id: courseId,
    tutorId: tutorUser.id,
    title: input.title.trim(),
    subject: input.subject,
    level: input.level,
    summary: input.summary.trim(),
    methodology: input.methodology.trim(),
    objectives: input.objectives.filter(Boolean),
    assessmentApproach: input.assessmentApproach.trim(),
    liveClassesPerWeek: input.liveClassesPerWeek,
    maxEnrollment: input.maxEnrollment,
    modules: input.modules.map((m, mi) => ({
      id: uuid('mod'),
      title: m.title,
      position: mi + 1,
      lessons: m.lessons.map((l, li) => ({
        id: uuid('les'),
        title: l.title,
        position: li + 1,
        isPreview: Boolean(l.isPreview),
        isPublished: true,
        durationMinutes: l.durationMinutes || 30,
      })),
    })),
    plans: input.plans.map((p) => ({
      id: uuid('plan'),
      label: p.label,
      durationDays: p.durationDays,
      priceKes: p.priceKes,
    })),
    status: input.submitForReview ? 'pending_review' : 'draft',
    enrolledCount: 0,
    createdAt: new Date().toISOString(),
  }

  store.courses.unshift(course)
  addAuditLog({
    actorId: tutorUser.id,
    actorName: tutorUser.fullName,
    action: 'CREATE_COURSE',
    entityType: 'course',
    entityId: course.id,
    details: { status: course.status },
  })
  persistStore()
  return course
}

export function submitDraftCourseForReview(courseId: string, tutorUser: User): Course {
  const store = getStore()
  const course = store.courses.find((c) => c.id === courseId)
  if (!course) throw new Error('Course not found.')
  if (!matchesUserId(course.tutorId, tutorUser) && !tutorUser.roles.includes('admin')) {
    throw new Error('Forbidden.')
  }
  const tutor = store.tutorProfiles.find((t) => t.userId === course.tutorId || matchesUserId(t.userId, tutorUser))
  if (!tutor || !tutor.verified || tutor.suspended) {
    throw new Error('Your tutor profile must be verified and active before submitting courses.')
  }
  const agreementState = getTutorPaymentAgreementState(tutorUser, store)
  const courseAgreementState = getTutorPaymentAgreementState(course.tutorId, store)
  if (!agreementState.hasAcceptedLatest && !courseAgreementState.hasAcceptedLatest) {
    throw new Error(
      agreementState.pendingAgreement || courseAgreementState.pendingAgreement
        ? 'You must accept the latest Platform Payment Agreement version on your Tutor Dashboard before submitting a course for publication.'
        : 'You must accept an active revenue-sharing commission agreement on Earnings & Agreement before submitting a course for publication.',
    )
  }
  course.status = 'pending_review'
  addAuditLog({
    actorId: tutorUser.id,
    actorName: tutorUser.fullName,
    action: 'SUBMIT_COURSE_REVIEW',
    entityType: 'course',
    entityId: course.id,
  })
  persistStore()
  return course
}

export function reviewCourseStatus(params: {
  courseId: string
  admin: User
  status: 'published' | 'suspended' | 'draft'
  notes?: string
}): Course {
  const store = getStore()
  const course = store.courses.find((c) => c.id === params.courseId)
  if (!course) throw new Error('Course not found.')

  if (params.status === 'published') {
    const tutor = store.tutorProfiles.find((t) => t.userId === course.tutorId)
    if (!tutor || !tutor.verified || tutor.suspended) {
      throw new Error('Cannot publish course: tutor is not verified or is suspended.')
    }
    const courseAgreementState = getTutorPaymentAgreementState(course.tutorId, store)
    if (!courseAgreementState.hasAcceptedLatest) {
      throw new Error(
        courseAgreementState.pendingAgreement
          ? `Cannot publish paid course: tutor has not accepted an active commission agreement (latest payment agreement v${courseAgreementState.pendingAgreement.version}).`
          : 'Cannot publish paid course: tutor has not accepted an active commission agreement.',
      )
    }
  }

  course.status = params.status
  pushNotification({
    userId: course.tutorId,
    category: 'course',
    title: `Course "${course.title}" status: ${params.status}`,
    body: params.notes || `An administrator updated your course status to ${params.status}.`,
    link: '/tutor/courses',
  })
  addAuditLog({
    actorId: params.admin.id,
    actorName: params.admin.fullName,
    action: `COURSE_${params.status.toUpperCase()}`,
    entityType: 'course',
    entityId: course.id,
    details: { notes: params.notes },
  })
  persistStore()
  return course
}

export function addCourseResource(
  tutorUser: User,
  input: Omit<CourseResource, 'id' | 'storagePath' | 'position' | 'createdAt'>,
): CourseResource {
  const store = getStore()
  const course = store.courses.find((c) => c.id === input.courseId)
  if (!course) throw new Error('Course not found.')
  if (!matchesUserId(course.tutorId, tutorUser) && !tutorUser.roles.includes('admin')) {
    throw new Error('Forbidden.')
  }
  const existingCount = store.courseResources.filter((r) => r.courseId === input.courseId).length
  const resource: CourseResource = {
    ...input,
    id: uuid('res'),
    storagePath: `private/course-materials/${input.courseId}/${Date.now()}-${input.fileName}`,
    position: existingCount + 1,
    createdAt: new Date().toISOString(),
  }
  store.courseResources.push(resource)
  persistStore()
  return resource
}

// Subscriptions, Payments & Commission Accounting -----------------------------

export function refreshSubscriptionExpiries(): void {
  const store = getStore()
  const now = Date.now()
  let changed = false
  for (const enr of store.enrollments) {
    if (enr.status === 'active' && new Date(enr.expiresAt).getTime() <= now) {
      enr.status = 'expired'
      changed = true
    } else if (
      enr.status === 'active' &&
      !enr.expiryNotified &&
      new Date(enr.expiresAt).getTime() - now <= 7 * 86_400_000
    ) {
      enr.expiryNotified = true
      const course = store.courses.find((c) => c.id === enr.courseId)
      pushNotification({
        userId: enr.studentId,
        category: 'subscription',
        title: `${course?.title || 'Course'} subscription expiring soon`,
        body: 'Your subscription expires within 7 days. Renew to maintain access to materials and live classes.',
        link: '/student/courses',
      })
      changed = true
    }
  }
  if (changed) persistStore()
}

export function hasActiveEnrollment(studentId: string, courseId: string): boolean {
  refreshSubscriptionExpiries()
  const store = getStore()
  return store.enrollments.some(
    (e) =>
      e.studentId === studentId &&
      e.courseId === courseId &&
      e.status === 'active' &&
      new Date(e.expiresAt).getTime() > Date.now(),
  )
}

export async function initiateEnrollmentPayment(params: {
  student: User
  courseId: string
  planId: string
  idempotencyKey: string
  channel: 'mpesa' | 'card'
  phone?: string
}) {
  refreshSubscriptionExpiries()
  const store = getStore()

  // Idempotency: return existing payment if key already seen
  const existingByKey = store.paymentTransactions.find(
    (p) => p.idempotencyKey === params.idempotencyKey,
  )
  if (existingByKey) {
    return {
      transaction: existingByKey,
      mode: existingByKey.provider === 'dev_sandbox' ? ('dev_sandbox' as const) : ('live' as const),
      instructions: 'Existing checkout session retrieved via idempotency key.',
    }
  }

  const course = store.courses.find((c) => c.id === params.courseId)
  if (!course || course.status !== 'published') {
    throw new Error('Course is not available for enrollment.')
  }
  const plan = course.plans.find((p) => p.id === params.planId)
  if (!plan) throw new Error('Selected subscription plan not found.')

  if (hasActiveEnrollment(params.student.id, course.id)) {
    throw new Error('You already have an active subscription to this course.')
  }
  if (course.maxEnrollment && course.enrolledCount >= course.maxEnrollment) {
    throw new Error('This course has reached maximum enrollment capacity.')
  }

  const txId = uuid('pay')
  const gateway = await initiateGatewayCheckout({
    transactionId: txId,
    amountKes: plan.priceKes,
    email: params.student.email,
    phone: params.phone || params.student.phone,
    courseTitle: course.title,
    planLabel: plan.label,
    channel: params.channel,
  })

  const tx: PaymentTransaction = {
    id: txId,
    studentId: params.student.id,
    courseId: course.id,
    coursePlanId: plan.id,
    planLabel: plan.label,
    provider: gateway.provider,
    providerReference: gateway.providerReference,
    idempotencyKey: params.idempotencyKey,
    amountMinor: plan.priceKes * 100,
    feesMinor: Math.round(plan.priceKes * 100 * 0.025),
    currency: 'KES',
    status: 'pending',
    createdAt: new Date().toISOString(),
  }
  store.paymentTransactions.unshift(tx)
  persistStore()

  return {
    transaction: tx,
    mode: gateway.mode,
    instructions: gateway.instructions,
  }
}

export function verifyAndCompletePayment(params: {
  paymentId: string
  actorId: string
  actorName: string
  providerReference?: string
}): { transaction: PaymentTransaction; enrollment: Enrollment } {
  const store = getStore()
  const tx = store.paymentTransactions.find((p) => p.id === params.paymentId)
  if (!tx) throw new Error('Payment transaction not found.')

  // Prevent duplicate enrollment & duplicate payment processing
  if (tx.status === 'succeeded') {
    const existingEnr = store.enrollments.find((e) => e.paymentId === tx.id)
    if (existingEnr) {
      return { transaction: tx, enrollment: existingEnr }
    }
  }
  if (tx.status === 'refunded' || tx.status === 'failed') {
    throw new Error(`Cannot verify payment in ${tx.status} state.`)
  }

  const course = store.courses.find((c) => c.id === tx.courseId)
  if (!course) throw new Error('Course not found.')
  const plan = course.plans.find((p) => p.id === tx.coursePlanId)
  if (!plan) throw new Error('Course plan not found.')

  if (hasActiveEnrollment(tx.studentId, tx.courseId)) {
    throw new Error('Student already has an active enrollment for this course.')
  }

  const tutorAgreements = store.commissionAgreements
    .filter((a) => a.tutorId === course.tutorId && a.status === 'active')
    .sort((a, b) => b.version - a.version)
  const agreement = tutorAgreements[0]
  if (!agreement) {
    throw new Error('Tutor does not have an active accepted commission agreement.')
  }

  const split = calculateCommission(
    tx.amountMinor,
    {
      agreementId: agreement.id,
      version: agreement.version,
      platformPercent: agreement.platformPercent,
      tutorPercent: agreement.tutorPercent,
    },
    tx.feesMinor,
  )

  const now = new Date()
  const expiresAt = new Date(now.getTime() + plan.durationDays * 86_400_000)

  tx.status = 'succeeded'
  tx.verifiedAt = now.toISOString()
  if (params.providerReference) tx.providerReference = params.providerReference

  const enrollment: Enrollment = {
    id: uuid('enr'),
    studentId: tx.studentId,
    courseId: course.id,
    planId: plan.id,
    planLabel: plan.label,
    paymentId: tx.id,
    status: 'active',
    startsAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    completedLessonIds: [],
    expiryNotified: false,
    createdAt: now.toISOString(),
  }
  store.enrollments.unshift(enrollment)
  course.enrolledCount += 1

  store.tutorEarnings.unshift({
    id: uuid('earn'),
    paymentId: tx.id,
    courseId: course.id,
    tutorId: course.tutorId,
    agreementId: split.agreement.agreementId,
    agreementVersion: split.agreement.version,
    platformPercent: split.agreement.platformPercent,
    tutorPercent: split.agreement.tutorPercent,
    grossMinor: split.grossMinor,
    feesMinor: split.feesMinor,
    netMinor: split.netMinor,
    tutorShareMinor: split.tutorShareMinor,
    platformShareMinor: split.platformShareMinor,
    status: 'available',
    createdAt: now.toISOString(),
  })

  store.platformLedger.unshift({
    id: uuid('led'),
    paymentId: tx.id,
    entryType: 'commission_credit',
    amountMinor: split.platformShareMinor,
    currency: 'KES',
    description: `${split.agreement.platformPercent}% commission on ${course.title} (${plan.label})`,
    createdAt: now.toISOString(),
  })

  pushNotification({
    userId: tx.studentId,
    category: 'enrollment',
    title: `Enrolled in ${course.title}`,
    body: `Your ${plan.label} subscription is active until ${expiresAt.toISOString().slice(0, 10)}.`,
    link: `/student/courses/${course.id}`,
  })
  pushNotification({
    userId: course.tutorId,
    category: 'earnings',
    title: `New enrollment in ${course.title}`,
    body: `Net tutor share KES ${Math.round(split.tutorShareMinor / 100)} (${split.agreement.tutorPercent}%) added to available earnings.`,
    link: '/tutor/earnings',
  })

  addAuditLog({
    actorId: params.actorId,
    actorName: params.actorName,
    action: 'VERIFY_PAYMENT_AND_ENROLL',
    entityType: 'payment_transaction',
    entityId: tx.id,
    details: {
      courseId: course.id,
      amountMinor: tx.amountMinor,
      agreementId: agreement.id,
      agreementVersion: agreement.version,
      tutorShareMinor: split.tutorShareMinor,
      platformShareMinor: split.platformShareMinor,
    },
  })

  persistStore()
  return { transaction: tx, enrollment }
}

export function processRefund(params: {
  paymentId: string
  admin: User
  reason: string
}) {
  const store = getStore()
  const tx = store.paymentTransactions.find((p) => p.id === params.paymentId)
  if (!tx || tx.status !== 'succeeded') {
    throw new Error('Only succeeded payments can be refunded.')
  }
  tx.status = 'refunded'
  const enr = store.enrollments.find((e) => e.paymentId === tx.id)
  if (enr) enr.status = 'refunded'
  const earning = store.tutorEarnings.find((e) => e.paymentId === tx.id)
  if (earning) earning.status = 'reversed'

  store.refunds.unshift({
    id: uuid('ref'),
    paymentId: tx.id,
    studentId: tx.studentId,
    amountMinor: tx.amountMinor,
    reason: params.reason,
    status: 'completed',
    processedBy: params.admin.id,
    processedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  })

  store.platformLedger.unshift({
    id: uuid('led'),
    paymentId: tx.id,
    entryType: 'refund_debit',
    amountMinor: -(earning?.platformShareMinor || tx.amountMinor),
    currency: 'KES',
    description: `Refund processed for payment ${tx.providerReference}: ${params.reason}`,
    createdAt: new Date().toISOString(),
  })

  addAuditLog({
    actorId: params.admin.id,
    actorName: params.admin.fullName,
    action: 'PROCESS_REFUND',
    entityType: 'payment_transaction',
    entityId: tx.id,
    details: { reason: params.reason, amountMinor: tx.amountMinor },
  })
  persistStore()
  return tx
}

export function createWeeklyPayoutBatch(admin: User): PayoutBatch {
  const store = getStore()
  const available = store.tutorEarnings.filter((e) => e.status === 'available' && !e.payoutBatchId)
  if (!available.length) {
    throw new Error('No available tutor earnings ready for a payout batch.')
  }
  const byTutor = new Map<string, number>()
  for (const e of available) {
    byTutor.set(e.tutorId, (byTutor.get(e.tutorId) || 0) + e.tutorShareMinor)
  }

  const batchId = uuid('batch')
  const items: PayoutBatch['items'] = []
  let totalMinor = 0

  for (const [tutorId, amountMinor] of byTutor.entries()) {
    const tutor = store.tutorProfiles.find((t) => t.userId === tutorId)
    items.push({
      id: uuid('pitem'),
      batchId,
      tutorId,
      tutorName: tutor?.name || tutorId,
      amountMinor,
      status: 'pending',
    })
    totalMinor += amountMinor
  }

  for (const e of available) {
    e.payoutBatchId = batchId
  }

  const today = new Date().toISOString().slice(0, 10)
  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10)
  const batch: PayoutBatch = {
    id: batchId,
    periodStart: weekAgo,
    periodEnd: today,
    status: 'draft',
    totalMinor,
    items,
    createdAt: new Date().toISOString(),
  }
  store.payoutBatches.unshift(batch)
  addAuditLog({
    actorId: admin.id,
    actorName: admin.fullName,
    action: 'CREATE_PAYOUT_BATCH',
    entityType: 'payout_batch',
    entityId: batchId,
    details: { totalMinor, tutorCount: items.length },
  })
  persistStore()
  return batch
}

export function updatePayoutBatchStatus(params: {
  batchId: string
  admin: User
  action: 'approve' | 'reconcile' | 'suspend'
  providerReference?: string
}): PayoutBatch {
  const store = getStore()
  const batch = store.payoutBatches.find((b) => b.id === params.batchId)
  if (!batch) throw new Error('Payout batch not found.')

  if (params.action === 'approve') {
    batch.status = 'approved'
    batch.approvedBy = params.admin.id
    batch.approvedAt = new Date().toISOString()
    for (const item of batch.items) item.status = 'approved'
  } else if (params.action === 'suspend') {
    batch.status = 'suspended'
    for (const item of batch.items) item.status = 'suspended'
  } else if (params.action === 'reconcile') {
    if (!params.providerReference?.trim()) {
      throw new Error('Verified provider payout reference is required before marking a payout completed.')
    }
    batch.status = 'completed'
    batch.reconciledBy = params.admin.id
    batch.reconciledAt = new Date().toISOString()
    batch.providerReference = params.providerReference.trim()
    for (const item of batch.items) {
      item.status = 'completed'
      item.providerReference = `${params.providerReference.trim()}-${item.tutorId.slice(-4)}`
      item.paidAt = batch.reconciledAt
      pushNotification({
        userId: item.tutorId,
        category: 'payout',
        title: `Weekly payout completed (KES ${Math.round(item.amountMinor / 100)})`,
        body: `Reference ${item.providerReference} reconciled by finance admin.`,
        link: '/tutor/earnings',
      })
    }
    for (const e of store.tutorEarnings) {
      if (e.payoutBatchId === batch.id) e.status = 'paid'
    }
  }

  addAuditLog({
    actorId: params.admin.id,
    actorName: params.admin.fullName,
    action: `PAYOUT_BATCH_${params.action.toUpperCase()}`,
    entityType: 'payout_batch',
    entityId: batch.id,
    details: { providerReference: params.providerReference, totalMinor: batch.totalMinor },
  })
  persistStore()
  return batch
}

// Assessments, Server-Side Timing, Deterministic & AI Marking ------------------

export function createAssessment(
  tutorUser: User,
  input: Omit<Assessment, 'id' | 'tutorId' | 'createdAt' | 'questionIds'> & {
    questions: Omit<Question, 'id' | 'tutorId' | 'assessmentId' | 'createdAt'>[]
  },
): Assessment {
  const store = getStore()
  const course = store.courses.find((c) => c.id === input.courseId)
  if (!course) throw new Error('Course not found.')
  if (!matchesUserId(course.tutorId, tutorUser) && !tutorUser.roles.includes('admin')) {
    throw new Error('Forbidden.')
  }
  const hasUnapproved = input.questions.some((q) => !q.tutorApproved)
  if (input.isPublished && hasUnapproved) {
    throw new Error('All AI-generated questions must be reviewed and approved by the tutor before publication.')
  }

  const assessmentId = uuid('asm')
  const createdQuestions: Question[] = input.questions.map((q) => ({
    ...q,
    id: uuid('q'),
    tutorId: tutorUser.id,
    courseId: input.courseId,
    assessmentId,
    options: q.options.map((o) => ({ ...o, id: o.id || uuid('opt') })),
    createdAt: new Date().toISOString(),
  }))

  store.questions.push(...createdQuestions)
  const totalMarks = createdQuestions.reduce((sum, q) => sum + q.marks, 0) || input.totalMarks

  const assessment: Assessment = {
    id: assessmentId,
    courseId: input.courseId,
    tutorId: tutorUser.id,
    title: input.title,
    description: input.description,
    instructions: input.instructions,
    topic: input.topic,
    kind: input.kind,
    totalMarks,
    passMark: Math.min(input.passMark, totalMarks),
    isTimed: input.isTimed,
    timeLimitMinutes: input.timeLimitMinutes,
    opensAt: input.opensAt,
    closesAt: input.closesAt,
    maxAttempts: input.maxAttempts,
    randomizeQuestions: input.randomizeQuestions,
    randomizeOptions: input.randomizeOptions,
    allowLateSubmission: input.allowLateSubmission,
    showFeedbackAfterSubmit: input.showFeedbackAfterSubmit,
    isPublished: input.isPublished,
    resultsPublished: false,
    questionIds: createdQuestions.map((q) => q.id),
    createdAt: new Date().toISOString(),
  }
  store.assessments.unshift(assessment)
  persistStore()
  return assessment
}

export function startAssessmentAttempt(student: User, assessmentId: string): AssessmentAttempt {
  const store = getStore()
  const assessment = store.assessments.find((a) => a.id === assessmentId && a.isPublished)
  if (!assessment) throw new Error('Assessment not found or not published.')
  if (!hasActiveEnrollment(student.id, assessment.courseId)) {
    throw new Error('Active course enrollment is required to take this assessment.')
  }

  const now = Date.now()
  if (assessment.opensAt && now < new Date(assessment.opensAt).getTime()) {
    throw new Error('This assessment has not opened yet.')
  }
  if (assessment.closesAt && !assessment.allowLateSubmission && now > new Date(assessment.closesAt).getTime()) {
    throw new Error('The submission window for this assessment has closed.')
  }

  const existingAttempts = store.assessmentAttempts.filter(
    (att) => att.assessmentId === assessmentId && att.studentId === student.id,
  )
  const inProgress = existingAttempts.find((att) => att.status === 'in_progress')
  if (inProgress) return inProgress

  if (existingAttempts.length >= assessment.maxAttempts) {
    throw new Error(`Maximum attempts (${assessment.maxAttempts}) reached for this assessment.`)
  }

  const serverDeadlineAt =
    assessment.isTimed && assessment.timeLimitMinutes
      ? new Date(now + assessment.timeLimitMinutes * 60_000).toISOString()
      : undefined

  const attempt: AssessmentAttempt = {
    id: uuid('att'),
    assessmentId,
    studentId: student.id,
    attemptNumber: existingAttempts.length + 1,
    status: 'in_progress',
    startedAt: new Date(now).toISOString(),
    serverDeadlineAt,
    answers: [],
    suspiciousEvents: [],
    autoScore: 0,
    tutorApproved: false,
    markingHistory: [],
  }
  store.assessmentAttempts.unshift(attempt)
  persistStore()
  return attempt
}

export function saveAttemptAnswers(params: {
  student: User
  attemptId: string
  answers: { questionId: string; selectedOptionId?: string; textResponse?: string; fileName?: string }[]
  suspiciousEvent?: string
}): AssessmentAttempt {
  const store = getStore()
  const attempt = store.assessmentAttempts.find((a) => a.id === params.attemptId)
  if (!attempt || attempt.studentId !== params.student.id) throw new Error('Attempt not found.')
  if (attempt.status !== 'in_progress') throw new Error('Attempt is already submitted.')

  for (const incoming of params.answers) {
    const existing = attempt.answers.find((a) => a.questionId === incoming.questionId)
    if (existing) {
      existing.selectedOptionId = incoming.selectedOptionId
      existing.textResponse = incoming.textResponse
      existing.fileName = incoming.fileName
    } else {
      attempt.answers.push({ ...incoming })
    }
  }
  if (params.suspiciousEvent) {
    attempt.suspiciousEvents.push({
      event: params.suspiciousEvent,
      timestamp: new Date().toISOString(),
    })
  }
  persistStore()
  return attempt
}

export async function submitAssessmentAttempt(params: {
  student: User
  attemptId: string
  answers: { questionId: string; selectedOptionId?: string; textResponse?: string; fileName?: string }[]
}): Promise<AssessmentAttempt> {
  const store = getStore()
  const attempt = saveAttemptAnswers({
    student: params.student,
    attemptId: params.attemptId,
    answers: params.answers,
  })
  const assessment = store.assessments.find((a) => a.id === attempt.assessmentId)
  if (!assessment) throw new Error('Assessment not found.')

  // Server-side timer check (allow 30s network grace)
  if (attempt.serverDeadlineAt && Date.now() > new Date(attempt.serverDeadlineAt).getTime() + 30_000) {
    attempt.suspiciousEvents.push({
      event: 'Submitted after server deadline',
      timestamp: new Date().toISOString(),
    })
  }

  let autoScore = 0
  let aiSuggestedTotal = 0
  let hasSubjective = false

  for (const qId of assessment.questionIds) {
    const q = store.questions.find((item) => item.id === qId)
    if (!q) continue
    let ans = attempt.answers.find((a) => a.questionId === qId)
    if (!ans) {
      ans = { questionId: qId }
      attempt.answers.push(ans)
    }

    if (q.kind === 'mcq' || q.kind === 'true_false') {
      const correctOpt = q.options.find((o) => o.isCorrect)
      const isRight = Boolean(correctOpt && ans.selectedOptionId === correctOpt.id)
      const earned = isRight ? q.marks : 0
      ans.autoMarks = earned
      ans.finalMarks = earned
      ans.reviewSource = 'deterministic'
      ans.tutorFeedback = isRight ? 'Correct.' : q.explanation || `Correct answer: ${correctOpt?.label}`
      autoScore += earned
      aiSuggestedTotal += earned
    } else {
      hasSubjective = true
      if (isAiConfigured() && ans.textResponse?.trim()) {
        try {
          const aiRes = await markProseAnswerWithAI({
            questionPrompt: q.prompt,
            modelAnswer: q.modelAnswer || '',
            rubric: q.rubric || '',
            maxMarks: q.marks,
            studentResponse: ans.textResponse,
          })
          ans.aiSuggestedMarks = aiRes.suggestedMarks
          ans.aiConfidence = aiRes.confidence
          ans.aiExplanation = aiRes.explanation
          ans.flaggedUncertain = aiRes.flaggedUncertain
          ans.tutorFeedback = aiRes.feedback
          ans.reviewSource = 'ai_suggested'
          aiSuggestedTotal += aiRes.suggestedMarks
        } catch {
          ans.flaggedUncertain = true
          ans.aiConfidence = 0
          ans.aiExplanation = 'Awaiting manual tutor review.'
          ans.reviewSource = 'ai_suggested'
        }
      } else {
        ans.flaggedUncertain = true
        ans.aiExplanation = isAiConfigured()
          ? 'Blank response flagged for tutor review.'
          : 'GEMINI_API_KEY not configured; awaiting tutor manual marking.'
        ans.reviewSource = 'ai_suggested'
      }
    }
  }

  attempt.submittedAt = new Date().toISOString()
  attempt.autoScore = autoScore
  attempt.aiSuggestedScore = Math.round(aiSuggestedTotal * 10) / 10

  // Objective-only assessments can be marked immediately, while subjective assessments ALWAYS require tutor supervision!
  if (!hasSubjective) {
    attempt.status = 'marked'
    attempt.finalScore = autoScore
    attempt.percentage = Math.round((autoScore / assessment.totalMarks) * 1000) / 10
    attempt.grade = letterGrade(attempt.percentage)
  } else {
    attempt.status = 'submitted'
    pushNotification({
      userId: assessment.tutorId,
      category: 'marking',
      title: `Submission ready for review: ${assessment.title}`,
      body: `${params.student.fullName} submitted an assessment requiring tutor review.`,
      link: '/tutor/marking',
    })
  }

  persistStore()
  return attempt
}

export function reviewMarkingAndOptionallyPublish(params: {
  attemptId: string
  reviewer: User
  overrides: { questionId: string; finalMarks: number; tutorFeedback: string; mode: 'accept' | 'override' }[]
  tutorComments: string
  publishNow: boolean
}): AssessmentAttempt {
  const store = getStore()
  const attempt = store.assessmentAttempts.find((a) => a.id === params.attemptId)
  if (!attempt) throw new Error('Attempt not found.')
  const assessment = store.assessments.find((a) => a.id === attempt.assessmentId)
  if (!assessment) throw new Error('Assessment not found.')
  if (!matchesUserId(assessment.tutorId, params.reviewer) && !params.reviewer.roles.includes('admin')) {
    throw new Error('Forbidden.')
  }

  const prevFinal = attempt.finalScore
  let total = 0

  for (const qId of assessment.questionIds) {
    const q = store.questions.find((item) => item.id === qId)
    if (!q) continue
    let ans = attempt.answers.find((a) => a.questionId === qId)
    if (!ans) {
      ans = { questionId: qId }
      attempt.answers.push(ans)
    }
    const upd = params.overrides.find((o) => o.questionId === qId)
    if (upd) {
      const clamped = Math.max(0, Math.min(q.marks, upd.finalMarks))
      ans.finalMarks = clamped
      ans.tutorFeedback = upd.tutorFeedback
      ans.reviewSource = upd.mode === 'accept' ? 'tutor_accepted' : 'tutor_override'
      ans.flaggedUncertain = false
    } else if (ans.finalMarks === undefined) {
      ans.finalMarks = ans.autoMarks ?? ans.aiSuggestedMarks ?? 0
    }
    total += ans.finalMarks || 0
  }

  attempt.finalScore = Math.round(total * 10) / 10
  attempt.percentage = Math.round((attempt.finalScore / assessment.totalMarks) * 1000) / 10
  attempt.grade = letterGrade(attempt.percentage)
  attempt.tutorComments = params.tutorComments
  attempt.tutorApproved = true
  attempt.status = params.publishNow ? 'published' : 'marked'

  attempt.markingHistory.unshift({
    actorId: params.reviewer.id,
    actorName: params.reviewer.fullName,
    action: params.publishNow ? 'Reviewed marks & published result slip' : 'Reviewed & approved marks',
    previousScore: prevFinal,
    newScore: attempt.finalScore,
    notes: params.tutorComments,
    timestamp: new Date().toISOString(),
  })

  addAuditLog({
    actorId: params.reviewer.id,
    actorName: params.reviewer.fullName,
    action: prevFinal !== undefined && prevFinal !== attempt.finalScore ? 'GRADE_OVERRIDE' : 'APPROVE_MARKS',
    entityType: 'assessment_attempt',
    entityId: attempt.id,
    details: { previousScore: prevFinal, newScore: attempt.finalScore, publishNow: params.publishNow },
  })

  if (params.publishNow) {
    attempt.publishedAt = new Date().toISOString()
    if (!attempt.verificationReference) {
      attempt.verificationReference = `NXL-RES-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`
    }
    pushNotification({
      userId: attempt.studentId,
      category: 'assessment',
      title: `Result published: ${assessment.title}`,
      body: `Score: ${attempt.finalScore}/${assessment.totalMarks} (${attempt.percentage}% · Grade ${attempt.grade}).`,
      link: '/student/results',
    })

    // Auto-award Academic Excellence token if >= 80%
    if ((attempt.percentage || 0) >= 80) {
      const token = store.rewardTokens.find((t) => t.id === 'tok-excellence' && t.isActive)
      const countForStudent = store.studentAchievements.filter(
        (a) => a.studentId === attempt.studentId && a.tokenId === 'tok-excellence',
      ).length
      if (token && countForStudent < token.maxPerStudent) {
        store.studentAchievements.push({
          id: uuid('ach'),
          studentId: attempt.studentId,
          tokenId: token.id,
          courseId: assessment.courseId,
          awardedBy: params.reviewer.id,
          reason: `Scored ${attempt.percentage}% on ${assessment.title}.`,
          awardedAt: new Date().toISOString(),
        })
      }
    }

    // Auto-issue pass certificate if passed and none exists for this course
    if ((attempt.finalScore || 0) >= assessment.passMark) {
      const existingCert = store.certificates.find(
        (c) => c.studentId === attempt.studentId && c.courseId === assessment.courseId && !c.isRevoked,
      )
      if (!existingCert) {
        const student = store.users.find((u) => u.id === attempt.studentId)
        const course = store.courses.find((c) => c.id === assessment.courseId)
        const tutor = store.tutorProfiles.find((t) => t.userId === assessment.tutorId)
        if (student && course && tutor) {
          store.certificates.unshift({
            id: uuid('cert'),
            studentId: student.id,
            studentName: student.fullName,
            courseId: course.id,
            courseTitle: course.title,
            tutorId: tutor.userId,
            tutorName: tutor.name,
            certificateNumber: `NXL-CERT-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 89999)}`,
            verificationCode: `VRF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
            kind: 'assessment_pass',
            isRevoked: false,
            issuedAt: new Date().toISOString(),
          })
        }
      }
    }
  }

  persistStore()
  return attempt
}

export function verifyCertificatePublic(code: string): {
  valid: boolean
  certificate?: {
    certificateNumber: string
    verificationCode: string
    studentInitialsOrName: string
    courseTitle: string
    tutorName: string
    kind: Certificate['kind']
    issuedAt: string
    isRevoked: boolean
  }
} {
  const store = getStore()
  const clean = code.trim().toUpperCase()
  const cert = store.certificates.find(
    (c) => c.verificationCode.toUpperCase() === clean || c.certificateNumber.toUpperCase() === clean,
  )
  if (!cert) return { valid: false }
  return {
    valid: !cert.isRevoked,
    certificate: {
      certificateNumber: cert.certificateNumber,
      verificationCode: cert.verificationCode,
      studentInitialsOrName: cert.studentName,
      courseTitle: cert.courseTitle,
      tutorName: cert.tutorName,
      kind: cert.kind,
      issuedAt: cert.issuedAt,
      isRevoked: cert.isRevoked,
    },
  }
}

export function validateLiveClassSchedule(
  tutorUser: User,
  input: {
    courseId: string
    title: string
    description: string
    scheduledStart: string
    durationMinutes: number
    authorizedStudentIds?: string[]
  },
): {
  course: Course
  scheduledStartIso: string
  scheduledEndIso: string
  authorizedStudentIds?: string[]
} {
  const store = getStore()
  if (!isVerifiedTutorAccount(tutorUser, store) && !tutorUser.roles.includes('admin')) {
    throw new Error('Verified tutor access required to schedule live classes.')
  }
  const course = store.courses.find((c) => c.id === input.courseId)
  if (!course) throw new Error('Course not found.')
  if (!matchesUserId(course.tutorId, tutorUser) && !tutorUser.roles.includes('admin')) {
    throw new Error('Forbidden: you can only schedule live classes for your own courses.')
  }

  const startMs = new Date(input.scheduledStart).getTime()
  if (!Number.isFinite(startMs)) {
    throw new Error('Please provide a valid date and start time for the live class.')
  }
  const durationMinutes = Number(input.durationMinutes)
  if (!Number.isFinite(durationMinutes) || durationMinutes < 10 || durationMinutes > 300) {
    throw new Error('Class duration must be between 10 and 300 minutes.')
  }
  const endMs = startMs + durationMinutes * 60_000
  const scheduledStartIso = new Date(startMs).toISOString()
  const scheduledEndIso = new Date(endMs).toISOString()

  const tutorConflict = store.liveClasses.find((existing) => {
    if (existing.status === 'cancelled' || existing.status === 'completed') return false
    if (existing.tutorId !== course.tutorId) return false
    const exStart = new Date(existing.scheduledStart).getTime()
    const exEnd = existing.scheduledEnd
      ? new Date(existing.scheduledEnd).getTime()
      : exStart + Number(existing.durationMinutes || 60) * 60_000
    return startMs < exEnd && endMs > exStart
  })
  if (tutorConflict) {
    throw new Error(
      `Scheduling conflict with "${tutorConflict.title}" (${new Date(tutorConflict.scheduledStart).toLocaleString('en-KE')}). Choose a non-overlapping time slot.`,
    )
  }

  let normalizedAuthorizedIds: string[] | undefined
  if (Array.isArray(input.authorizedStudentIds) && input.authorizedStudentIds.length > 0) {
    const activeCourseEnrollments = store.enrollments.filter(
      (e) => e.courseId === course.id && e.status === 'active',
    )
    const allowedIds = new Set<string>()
    for (const candidateId of input.authorizedStudentIds) {
      const cleanId = candidateId.trim()
      if (!cleanId) continue
      const candidateUser = store.users.find((u) => u.id === cleanId || u.firebaseUid === cleanId)
      const isEnrolled = activeCourseEnrollments.some(
        (e) => e.studentId === cleanId || (candidateUser ? matchesUserId(e.studentId, candidateUser) : false),
      )
      if (!isEnrolled) {
        throw new Error('All selected attendees must have an active enrollment in this course.')
      }
      allowedIds.add(cleanId)
    }
    if (allowedIds.size > 0) {
      normalizedAuthorizedIds = Array.from(allowedIds)
    }
  }

  return {
    course,
    scheduledStartIso,
    scheduledEndIso,
    authorizedStudentIds: normalizedAuthorizedIds,
  }
}

export function canUserJoinLiveClass(
  user: User,
  cls: LiveClass,
  store = getStore(),
): { allowed: boolean; reason?: string; isOwner: boolean } {
  const isAdmin = isAdminUser(user)
  const isOwner = matchesUserId(cls.tutorId, user) || isAdmin
  if (cls.status === 'cancelled') {
    return { allowed: false, reason: 'This live class has been cancelled.', isOwner }
  }
  if (cls.status === 'completed') {
    return { allowed: false, reason: 'This live class has already been completed.', isOwner }
  }
  if (isOwner) {
    if (!isAdmin) {
      if (!isVerifiedTutorAccount(user, store)) {
        return {
          allowed: false,
          reason: 'Your tutor account must be approved and active before starting or hosting live classes.',
          isOwner: true,
        }
      }
      const course = store.courses.find((c) => c.id === cls.courseId)
      if (!course || !matchesUserId(course.tutorId, user)) {
        return {
          allowed: false,
          reason: 'Forbidden: you do not own the course assigned to this live class.',
          isOwner: true,
        }
      }
      const agreementState = getTutorPaymentAgreementState(user, store)
      if (!agreementState.hasAcceptedLatest) {
        return {
          allowed: false,
          reason: agreementState.pendingAgreement
            ? `Please accept the latest Platform Payment Agreement (v${agreementState.pendingAgreement.version}) before starting a live class.`
            : 'Please accept an active Platform Payment Agreement before starting a live class.',
          isOwner: true,
        }
      }
    }
    return { allowed: true, isOwner: true }
  }
  const enrolled =
    hasActiveEnrollment(user.id, cls.courseId) ||
    (user.firebaseUid ? hasActiveEnrollment(user.firebaseUid, cls.courseId) : false)
  if (!enrolled) {
    return {
      allowed: false,
      reason: 'Active course enrollment required to join this live class.',
      isOwner: false,
    }
  }
  if (Array.isArray(cls.authorizedStudentIds) && cls.authorizedStudentIds.length > 0) {
    const explicitlyAuthorized = cls.authorizedStudentIds.some((id) => matchesUserId(id, user))
    if (!explicitlyAuthorized) {
      return {
        allowed: false,
        reason: 'You are not listed as an invited participant for this session.',
        isOwner: false,
      }
    }
  }
  return { allowed: true, isOwner: false }
}

export function createLiveClass(
  tutorUser: User,
  input: {
    id?: string
    courseId: string
    title: string
    description: string
    scheduledStart: string
    durationMinutes: number
    roomName?: string
    roomUrl?: string
    provider?: 'daily'
    authorizedStudentIds?: string[]
  },
): LiveClass {
  const store = getStore()
  const validated = validateLiveClassSchedule(tutorUser, input)
  const clsId = input.id?.trim() || uuid('cls')
  const nowIso = new Date().toISOString()
  const liveClass: LiveClass = {
    id: clsId,
    courseId: validated.course.id,
    tutorId: validated.course.tutorId,
    title: input.title.trim(),
    description: input.description.trim(),
    scheduledStart: validated.scheduledStartIso,
    scheduledEnd: validated.scheduledEndIso,
    durationMinutes: input.durationMinutes,
    status: 'scheduled',
    roomName: input.roomName?.trim() || buildDailyRoomName(clsId),
    ...(input.roomUrl ? { roomUrl: input.roomUrl } : {}),
    ...(input.provider ? { provider: input.provider } : {}),
    ...(validated.authorizedStudentIds ? { authorizedStudentIds: validated.authorizedStudentIds } : {}),
    attendees: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  }
  store.liveClasses.unshift(liveClass)

  // Notify enrolled or invited students
  const enrolled = store.enrollments.filter(
    (e) => e.courseId === validated.course.id && e.status === 'active',
  )
  for (const enr of enrolled) {
    if (
      validated.authorizedStudentIds &&
      !validated.authorizedStudentIds.some((id) => id === enr.studentId)
    ) {
      continue
    }
    pushNotification({
      userId: enr.studentId,
      category: 'live_class',
      title: `Live class scheduled: ${liveClass.title}`,
      body: `${validated.course.title} · ${new Date(liveClass.scheduledStart).toLocaleString('en-KE')}`,
      link: '/student/classes',
    })
  }
  persistStore()
  return liveClass
}

export function submitTutorReview(params: {
  student: User
  tutorId: string
  courseId: string
  teachingQuality: number
  clarity: number
  responsiveness: number
  organization: number
  comment: string
}): TutorReview {
  const store = getStore()
  const course = store.courses.find((c) => c.id === params.courseId)
  if (!course) {
    throw new Error('Course not found.')
  }
  const targetTutorUser = store.users.find(
    (u) => u.id === params.tutorId || u.firebaseUid === params.tutorId,
  )
  const targetTutorMatchesCourse =
    course.tutorId === params.tutorId ||
    (targetTutorUser ? matchesUserId(course.tutorId, targetTutorUser) : false)
  if (!targetTutorMatchesCourse) {
    throw new Error('Selected tutor does not match this course.')
  }
  const enrolled = store.enrollments.some(
    (e) => matchesUserId(e.studentId, params.student) && e.courseId === params.courseId,
  )
  if (!enrolled) {
    throw new Error('Only students who have enrolled in this course can submit a verified review.')
  }
  const duplicate = store.tutorReviews.some(
    (r) => matchesUserId(r.studentId, params.student) && r.courseId === params.courseId,
  )
  if (duplicate) {
    throw new Error('You have already reviewed this course.')
  }

  const avg = Math.round(
    ((params.teachingQuality + params.clarity + params.responsiveness + params.organization) / 4) * 10,
  ) / 10
  const review: TutorReview = {
    id: uuid('rev'),
    tutorId: course.tutorId,
    studentId: params.student.id,
    studentName: params.student.fullName,
    courseId: params.courseId,
    teachingQuality: params.teachingQuality,
    clarity: params.clarity,
    responsiveness: params.responsiveness,
    organization: params.organization,
    rating: Math.round(avg),
    comment: params.comment.trim(),
    isHidden: false,
    date: new Date().toISOString().slice(0, 10),
  }
  store.tutorReviews.unshift(review)

  // Recalculate tutor rating
  const tutor = store.tutorProfiles.find((t) => t.userId === course.tutorId || t.userId === params.tutorId)
  if (tutor) {
    const visible = store.tutorReviews.filter(
      (r) => (r.tutorId === tutor.userId || r.tutorId === params.tutorId) && !r.isHidden,
    )
    const sum = visible.reduce((acc, r) => acc + r.rating, 0)
    tutor.reviewCount = visible.length
    tutor.rating = visible.length ? Math.round((sum / visible.length) * 10) / 10 : 5.0
  }

  persistStore()
  return review
}

export function getRecommendedCoursesForStudent(studentId: string, limit = 4): Course[] {
  const store = getStore()
  const profile = store.studentProfiles.find((s) => s.userId === studentId)
  const enrolledIds = new Set(
    store.enrollments.filter((e) => e.studentId === studentId).map((e) => e.courseId),
  )

  return store.courses
    .filter((c) => c.status === 'published' && !enrolledIds.has(c.id))
    .map((c) => {
      const tutor = store.tutorProfiles.find((t) => t.userId === c.tutorId)
      let score = 0
      if (profile?.learningInterests.includes(c.subject)) score += 3
      if (profile?.educationLevel === c.level) score += 2.5
      if (tutor) {
        score += (tutor.rating - 4.0) * 1.5
        // Fair visibility boost for newly verified tutors
        const joinedMs = Date.now() - new Date(tutor.joinedAt).getTime()
        if (joinedMs < 120 * 86_400_000) score += 1.5
      }
      score += Math.min(c.modules.length * 0.3, 1.5)
      return { course: c, score }
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.course)
}

export function createCourseQuestion(params: {
  student: User
  courseId: string
  lessonId?: string
  title: string
  body: string
  attachmentName?: string
}): CourseQuestion {
  const store = getStore()
  if (!hasActiveEnrollment(params.student.id, params.courseId)) {
    throw new Error('Active enrollment required to post questions.')
  }
  const course = store.courses.find((c) => c.id === params.courseId)
  const lesson = course?.modules.flatMap((m) => m.lessons).find((l) => l.id === params.lessonId)
  const question: CourseQuestion = {
    id: uuid('cq'),
    courseId: params.courseId,
    lessonId: params.lessonId,
    lessonTitle: lesson?.title,
    studentId: params.student.id,
    studentName: params.student.fullName,
    title: params.title.trim(),
    body: params.body.trim(),
    attachmentName: params.attachmentName,
    isResolved: false,
    isSharedWithClass: true,
    replies: [],
    createdAt: new Date().toISOString(),
  }
  store.courseQuestions.unshift(question)
  if (course) {
    pushNotification({
      userId: course.tutorId,
      category: 'qa',
      title: `New question in ${course.title}`,
      body: `${params.student.fullName}: ${question.title}`,
      link: '/tutor/messages',
    })
  }
  persistStore()
  return question
}

export function createQuestionReply(params: {
  user: User
  questionId: string
  body: string
  isPrivate?: boolean
  shareWithClass?: boolean
}) {
  const store = getStore()
  const q = store.courseQuestions.find((item) => item.id === params.questionId)
  if (!q) throw new Error('Question not found.')
  const course = store.courses.find((c) => c.id === q.courseId)
  const isCourseTutor = Boolean(course && matchesUserId(course.tutorId, params.user))
  const isQuestionAuthor = matchesUserId(q.studentId, params.user)
  const isEnrolledStudent = hasActiveEnrollment(params.user.id, q.courseId)
  if (!isQuestionAuthor && !isCourseTutor && !isEnrolledStudent && !isAdminUser(params.user)) {
    throw new Error('Forbidden.')
  }
  const role: AppRole = isCourseTutor && params.user.roles.includes('tutor')
    ? 'tutor'
    : isAdminUser(params.user)
      ? 'admin'
      : 'student'

  q.replies.push({
    id: uuid('rep'),
    authorId: params.user.id,
    authorName: params.user.fullName,
    authorRole: role,
    body: params.body.trim(),
    isPrivate: Boolean(params.isPrivate),
    createdAt: new Date().toISOString(),
  })
  if (params.shareWithClass !== undefined && (isCourseTutor || isAdminUser(params.user))) {
    q.isSharedWithClass = params.shareWithClass
  }
  if (!matchesUserId(q.studentId, params.user)) {
    pushNotification({
      userId: q.studentId,
      category: 'qa',
      title: `Reply to your question: ${q.title}`,
      body: params.body.slice(0, 120),
      link: '/student/questions',
    })
  }
  persistStore()
  return q
}

function mergeRecordsById<T extends { id: string }>(existing: T[], incoming: Partial<T>[] | undefined): void {
  if (!Array.isArray(incoming) || incoming.length === 0) return
  const byId = new Map(existing.map((item, idx) => [item.id, idx]))
  for (const raw of incoming) {
    if (!raw.id || typeof raw.id !== 'string' || LEGACY_DEMO_ID_SET.has(raw.id)) continue
    const idx = byId.get(raw.id)
    if (idx !== undefined) {
      existing[idx] = { ...existing[idx], ...raw }
    } else {
      existing.push(raw as T)
      byId.set(raw.id, existing.length - 1)
    }
  }
}

function mergeConversations(
  existing: Conversation[],
  incoming: Partial<Conversation>[] | undefined,
): void {
  if (!Array.isArray(incoming) || incoming.length === 0) return
  const byId = new Map(existing.map((c, idx) => [c.id, idx]))
  for (const raw of incoming) {
    if (!raw.id || typeof raw.id !== 'string' || LEGACY_DEMO_ID_SET.has(raw.id)) continue
    const incomingMsgs = Array.isArray(raw.messages) ? raw.messages : []
    const idx = byId.get(raw.id)
    if (idx === undefined) {
      const sortedMsgs = [...incomingMsgs].sort(
        (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime(),
      )
      const latestMsg = sortedMsgs[sortedMsgs.length - 1]
      existing.push({
        id: raw.id,
        kind: raw.kind || 'tutor_admin',
        subject: raw.subject || 'Conversation',
        participantIds: Array.isArray(raw.participantIds) ? raw.participantIds : [],
        tutorUid: raw.tutorUid,
        adminGroup: raw.adminGroup,
        status: raw.status || 'open',
        lastMessageAt: raw.lastMessageAt || latestMsg?.createdAt || raw.createdAt,
        lastMessagePreview: raw.lastMessagePreview || (latestMsg ? latestMsg.body.slice(0, 140) : undefined),
        messages: sortedMsgs,
        createdAt: raw.createdAt || latestMsg?.createdAt || new Date().toISOString(),
        updatedAt: raw.updatedAt,
      })
      byId.set(raw.id, existing.length - 1)
      continue
    }

    const cur = existing[idx]
    const msgMap = new Map(cur.messages.map((m) => [m.id, m]))
    for (const m of incomingMsgs) {
      if (!m || !m.id) continue
      const prevM = msgMap.get(m.id)
      if (prevM) {
        msgMap.set(m.id, {
          ...prevM,
          ...m,
          isRead: Boolean(prevM.isRead || m.isRead),
          readAt: m.readAt || prevM.readAt,
        })
      } else {
        msgMap.set(m.id, m)
      }
    }
    const mergedMessages = Array.from(msgMap.values()).sort(
      (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime(),
    )
    const latestMsg = mergedMessages[mergedMessages.length - 1]
    const participantIds = Array.from(
      new Set([
        ...(Array.isArray(cur.participantIds) ? cur.participantIds : []),
        ...(Array.isArray(raw.participantIds) ? raw.participantIds : []),
      ]),
    )
    existing[idx] = {
      ...cur,
      ...raw,
      participantIds,
      tutorUid: raw.tutorUid || cur.tutorUid,
      adminGroup: raw.adminGroup ?? cur.adminGroup,
      status: raw.status || cur.status || 'open',
      messages: mergedMessages,
      lastMessageAt:
        latestMsg?.createdAt || raw.lastMessageAt || cur.lastMessageAt || cur.createdAt,
      lastMessagePreview:
        (latestMsg ? latestMsg.body.slice(0, 140) : undefined) ||
        raw.lastMessagePreview ||
        cur.lastMessagePreview,
    }
  }
}

export function upsertFirebaseUser(params: {
  uid: string
  email: string
  fullName?: string
  phone?: string
  emailVerified?: boolean
  intendedRole?: 'student' | 'tutor'
  teachingType?: TutorApplication['teachingType']
  primarySubject?: string
  educationLevel?: EducationLevel
  isMinor?: boolean
  guardianName?: string
  guardianRelationship?: string
  guardianPhone?: string
  guardianEmail?: string
  guardianConsent?: boolean
  linkFromUserId?: string
}): User {
  const store = getStore()
  const email = params.email.trim().toLowerCase()
  const resolvedEmailVerified = params.emailVerified ?? true
  const isBootstrappedAdmin = isTrustedAdminIdentity({
    email,
    uid: params.uid,
    emailVerified: resolvedEmailVerified,
  })

  if (!isBootstrappedAdmin && params.intendedRole !== 'tutor' && params.isMinor && !params.guardianConsent) {
    throw new Error('Guardian consent is required for learners under 18.')
  }

  const matchedByAuthOrEmail = store.users.find(
    (u) => u.firebaseUid === params.uid || u.id === params.uid || u.email.toLowerCase() === email,
  )
  if (
    matchedByAuthOrEmail &&
    params.linkFromUserId &&
    matchedByAuthOrEmail.id !== params.linkFromUserId
  ) {
    throw new Error(
      'This Google account is already registered to another account. Please connect a different Google account.',
    )
  }

  let user = matchedByAuthOrEmail
  if (!user && !isBootstrappedAdmin && params.linkFromUserId) {
    user = store.users.find(
      (u) => u.id === params.linkFromUserId && u.id.startsWith('usr-') && !u.roles.includes('admin'),
    )
  }

  if (user) {
    if (user.isSuspended) {
      throw new Error('This account has been suspended. Please contact support.')
    }

    if (!isBootstrappedAdmin) {
      const hasTutorApp = store.tutorApplications.some((a) => matchesUserId(a.userId, user!))
      const hasTutorProfile = store.tutorProfiles.some((t) => matchesUserId(t.userId, user!))
      const isExistingTutor = user.roles.includes('tutor') || hasTutorApp || hasTutorProfile

      if (params.intendedRole === 'tutor' && !isExistingTutor) {
        throw new Error(
          'This email is already registered as a student account. Student and tutor accounts must use separate email addresses.',
        )
      }
      if (params.intendedRole === 'student' && isExistingTutor) {
        throw new Error(
          'This email is already registered as a tutor account. Student and tutor accounts must use separate email addresses.',
        )
      }
    }

    // If a local password-created account links Firebase for the first time, align userId to Firebase UID
    // so Firestore security rules (request.auth.uid == userId) work cleanly for all scoped records.
    if (user.id.startsWith('usr-') && user.id !== params.uid) {
      const oldId = user.id
      user.id = params.uid
      for (const sp of store.studentProfiles) {
        if (sp.userId === oldId) sp.userId = params.uid
      }
      for (const app of store.tutorApplications) {
        if (app.userId === oldId) app.userId = params.uid
      }
      for (const tp of store.tutorProfiles) {
        if (tp.userId === oldId) tp.userId = params.uid
      }
      for (const ag of store.commissionAgreements) {
        if (ag.tutorId === oldId) ag.tutorId = params.uid
      }
      for (const n of store.notifications) {
        if (n.userId === oldId) n.userId = params.uid
      }
      for (const enr of store.enrollments) {
        if (enr.studentId === oldId) enr.studentId = params.uid
      }
      for (const tx of store.paymentTransactions) {
        if (tx.studentId === oldId) tx.studentId = params.uid
      }
      for (const conv of store.conversations) {
        conv.participantIds = conv.participantIds.map((pid) => (pid === oldId ? params.uid : pid))
        for (const msg of conv.messages) {
          if (msg.senderId === oldId) msg.senderId = params.uid
        }
      }
      for (const cmp of store.complaints) {
        if (cmp.reporterId === oldId) cmp.reporterId = params.uid
      }
    }

    user.firebaseUid = params.uid
    if (params.emailVerified === false) {
      user.emailVerified = false
    } else if (resolvedEmailVerified) {
      user.emailVerified = true
    }
    user.accountStatus = user.isSuspended
      ? 'suspended'
      : user.emailVerified
        ? 'active'
        : 'pending_verification'
    user.updatedAt = new Date().toISOString()

    if (params.fullName && !user.fullName) {
      user.fullName = params.fullName.trim()
    }
    if (params.phone?.trim() && !user.phone) {
      user.phone = params.phone.trim()
    }
    if (isBootstrappedAdmin) {
      user.roles = Array.from(new Set<AppRole>([...user.roles.filter((r) => r !== 'student'), 'admin']))
      if (user.activeRole === 'student' || !user.roles.includes(user.activeRole)) {
        user.activeRole = 'admin'
      }
    } else if (!user.roles.includes('admin')) {
      const hasVerifiedProfile = store.tutorProfiles.some(
        (t) => matchesUserId(t.userId, user!) && t.verified && !t.suspended,
      )
      const userApp = getTutorApplicationForUser(user!.id, user!.firebaseUid)
      const hasApprovedApp = userApp?.status === 'approved'
      if (user.roles.includes('tutor') || hasVerifiedProfile || hasApprovedApp) {
        user.roles = ['tutor']
        user.activeRole = 'tutor'
      }
    }
    persistStore()
    return user
  }

  const isPrimarySeedAdmin = isBootstrappedAdmin && email === 'nexustech8601@gmail.com'
  const userId = isPrimarySeedAdmin ? 'user-admin-01' : params.uid
  const existingAdmin = isPrimarySeedAdmin ? store.users.find((u) => u.id === 'user-admin-01') : undefined
  if (existingAdmin) {
    existingAdmin.firebaseUid = params.uid
    existingAdmin.emailVerified = params.emailVerified === false ? false : resolvedEmailVerified
    existingAdmin.roles = Array.from(
      new Set<AppRole>([...existingAdmin.roles.filter((r) => r !== 'student'), 'admin']),
    )
    if (existingAdmin.activeRole === 'student' || !existingAdmin.roles.includes(existingAdmin.activeRole)) {
      existingAdmin.activeRole = 'admin'
    }
    existingAdmin.accountStatus = existingAdmin.isSuspended
      ? 'suspended'
      : existingAdmin.emailVerified
        ? 'active'
        : 'pending_verification'
    existingAdmin.updatedAt = new Date().toISOString()
    persistStore()
    return existingAdmin
  }

  const nowIso = new Date().toISOString()
  user = {
    id: userId,
    firebaseUid: params.uid,
    email,
    fullName: (params.fullName || email.split('@')[0] || 'Nexus Learner').trim(),
    ...(params.phone?.trim() ? { phone: params.phone.trim() } : {}),
    roles: isBootstrappedAdmin ? ['admin'] : ['student'],
    activeRole: isBootstrappedAdmin ? 'admin' : 'student',
    emailVerified: resolvedEmailVerified,
    accountStatus: resolvedEmailVerified ? 'active' : 'pending_verification',
    isSuspended: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  }
  store.users.push(user)

  if (!isBootstrappedAdmin) {
    if (params.intendedRole === 'tutor') {
      store.tutorApplications.push({
        id: uuid('app'),
        userId,
        fullLegalName: user.fullName,
        email: user.email,
        phone: params.phone?.trim() || '',
        residentialAddress: '',
        idNumber: '',
        teachingType: params.teachingType || 'Academic School',
        teachesMinors: false,
        experienceYears: 0,
        qualificationsSummary: '',
        referencesSummary: '',
        subjects: params.primarySubject?.trim() ? [params.primarySubject.trim()] : [],
        levels: [],
        status: 'draft',
        documents: [],
        identityVerified: false,
        qualificationsVerified: false,
        safeguardingVerified: false,
        createdAt: nowIso,
      })
    } else {
      store.studentProfiles.push({
        userId,
        educationLevel: params.educationLevel || 'Senior School',
        learningInterests: ['Mathematics'],
        isMinor: Boolean(params.isMinor),
        guardian: params.isMinor
          ? {
              fullName: params.guardianName || '',
              relationship: params.guardianRelationship || 'Parent / Guardian',
              phone: params.guardianPhone || '',
              email: params.guardianEmail || '',
              consentGranted: Boolean(params.guardianConsent),
              consentTimestamp: nowIso,
            }
          : undefined,
      })
    }
  }

  addAuditLog({
    actorId: user.id,
    actorName: user.fullName,
    action: 'FIREBASE_ACCOUNT_SYNC',
    entityType: 'user',
    entityId: user.id,
  })
  persistStore()
  return user
}

export function hydrateStoreFromFirestore(params: {
  payload: Record<string, unknown>
  user: User | null
  trustedServerSync?: boolean
}): void {
  const store = getStore()
  const p = params.payload
  const isTrusted = Boolean(params.trustedServerSync)
  const isVerifiedAdmin = Boolean(params.user && isAdminUser(params.user))

  // Public/global arrays are ONLY accepted from server-verified Firestore REST reads or verified admin
  if ((isTrusted || isVerifiedAdmin) && Array.isArray(p.courses)) {
    const incomingCourses = p.courses as Partial<Course>[]
    const safeCourses = isVerifiedAdmin
      ? incomingCourses
      : incomingCourses.filter(
          (c) => c.status === 'published' || (params.user && matchesUserId(c.tutorId, params.user)),
        )
    mergeRecordsById(store.courses, safeCourses)
  } else if (params.user && Array.isArray(p.courses)) {
    // Authenticated non-admin untrusted payload: only allow updating own non-published draft courses
    const ownDraftCourses = (p.courses as Partial<Course>[]).filter(
      (c) => matchesUserId(c.tutorId, params.user) && (c.status === 'draft' || c.status === 'pending_review'),
    )
    mergeRecordsById(store.courses, ownDraftCourses)
  }

  if ((isTrusted || isVerifiedAdmin) && Array.isArray(p.tutorProfiles)) {
    for (const raw of p.tutorProfiles as Partial<TutorProfile>[]) {
      if (!raw.userId || LEGACY_DEMO_ID_SET.has(raw.userId)) continue
      const isPublic = raw.verified === true && raw.suspended === false
      const isOwnerOrAdmin = params.user && (isVerifiedAdmin || matchesUserId(raw.userId, params.user))
      if (!isPublic && !isOwnerOrAdmin) continue
      const idx = store.tutorProfiles.findIndex((t) => t.userId === raw.userId)
      if (idx >= 0) {
        const current = store.tutorProfiles[idx]
        store.tutorProfiles[idx] = {
          ...current,
          ...raw,
          // Never allow client sync to override existing suspension unless verified admin
          suspended: isVerifiedAdmin ? Boolean(raw.suspended) : current.suspended || Boolean(raw.suspended),
        }
      } else {
        store.tutorProfiles.push({
          userId: raw.userId,
          slug: raw.slug || raw.userId,
          name: raw.name || 'Tutor',
          title: raw.title || 'Verified Tutor',
          verified: Boolean(raw.verified),
          suspended: Boolean(raw.suspended),
          subjects: raw.subjects || [],
          levels: raw.levels || [],
          bio: raw.bio || '',
          methodology: raw.methodology || '',
          qualifications: raw.qualifications || [],
          experienceYears: Number(raw.experienceYears || 0),
          rating: Number(raw.rating || 5),
          reviewCount: Number(raw.reviewCount || 0),
          availability: raw.availability || 'Flexible',
          joinedAt: raw.joinedAt || new Date().toISOString(),
        })
      }
    }
  }

  if ((isTrusted || isVerifiedAdmin) && Array.isArray(p.tutorReviews)) {
    const revs = (p.tutorReviews as Partial<TutorReview>[]).filter(
      (r) => r.isHidden === false || isVerifiedAdmin,
    )
    mergeRecordsById(store.tutorReviews, revs)
  }

  if ((isTrusted || isVerifiedAdmin) && Array.isArray(p.certificates)) {
    const certs = (p.certificates as Partial<Certificate>[]).filter(
      (c) => c.isRevoked === false || isVerifiedAdmin,
    )
    mergeRecordsById(store.certificates, certs)
  }

  if ((isTrusted || isVerifiedAdmin) && p.settings && typeof p.settings === 'object') {
    const s = p.settings as Record<string, unknown>
    if (typeof s.defaultPlatformCommissionPercent === 'number') {
      store.settings.defaultPlatformCommissionPercent = s.defaultPlatformCommissionPercent
    }
    if (typeof s.defaultTutorSharePercent === 'number') {
      store.settings.defaultTutorSharePercent = s.defaultTutorSharePercent
    }
    if (s.payoutSchedule === 'weekly' || s.payoutSchedule === 'biweekly') {
      store.settings.payoutSchedule = s.payoutSchedule
    }
    if (typeof s.minPayoutKes === 'number') store.settings.minPayoutKes = s.minPayoutKes
    if (typeof s.allowTutorSelfRegistration === 'boolean') {
      store.settings.allowTutorSelfRegistration = s.allowTutorSelfRegistration
    }
    if (typeof s.requireGuardianConsentForMinors === 'boolean') {
      store.settings.requireGuardianConsentForMinors = s.requireGuardianConsentForMinors
    }
    if (typeof s.maintenanceMode === 'boolean') store.settings.maintenanceMode = s.maintenanceMode
    if (typeof s.supportEmail === 'string') store.settings.supportEmail = s.supportEmail
  }

  if (params.user) {
    const isAdmin = isVerifiedAdmin
    const uid = params.user.id
    const uidSetForSync = getUserIdsSet(params.user)

    // Sync directory users for admin views without overwriting password hashes
    if (isAdmin && Array.isArray(p.users)) {
      for (const rawUser of p.users as Partial<User & { uid?: string }>[]) {
        const targetId = rawUser.id || rawUser.uid
        if (!targetId || LEGACY_DEMO_ID_SET.has(targetId) || targetId === 'user-admin-01') continue
        const existing = store.users.find((u) => u.id === targetId || u.firebaseUid === targetId)
        const allowAdminInDirectory = isConfiguredAdminEmail(rawUser.email || existing?.email)
        if (existing) {
          if (Array.isArray(rawUser.roles) && rawUser.roles.length > 0) {
            existing.roles = rawUser.roles.filter((r) => r !== 'admin' || allowAdminInDirectory) as AppRole[]
            if (existing.roles.length === 0) existing.roles = ['student']
          }
          if (rawUser.activeRole && existing.roles.includes(rawUser.activeRole)) {
            existing.activeRole = rawUser.activeRole
          }
          if (typeof rawUser.isSuspended === 'boolean') existing.isSuspended = rawUser.isSuspended
          if (rawUser.fullName) existing.fullName = rawUser.fullName
        } else if (rawUser.fullName) {
          const safeRoles = Array.isArray(rawUser.roles)
            ? (rawUser.roles.filter((r) => r !== 'admin' || allowAdminInDirectory) as AppRole[])
            : (['student'] as AppRole[])
          store.users.push({
            id: targetId,
            firebaseUid: rawUser.uid || targetId,
            email: rawUser.email || `${targetId}@nexus.user`,
            fullName: rawUser.fullName,
            roles: safeRoles.length > 0 ? safeRoles : ['student'],
            activeRole:
              rawUser.activeRole && safeRoles.includes(rawUser.activeRole)
                ? rawUser.activeRole
                : safeRoles[0] || 'student',
            emailVerified: rawUser.emailVerified !== false,
            isSuspended: Boolean(rawUser.isSuspended),
            createdAt: rawUser.createdAt || new Date().toISOString(),
          })
        }
      }
    }

    if (p.userPublic && typeof p.userPublic === 'object') {
      const pub = p.userPublic as Partial<User>
      if (isTrusted && Array.isArray(pub.roles) && pub.roles.length > 0) {
        const safeIncomingRoles = pub.roles.filter(
          (r) => r !== 'admin' || isAdmin || isConfiguredAdminEmail(params.user!.email),
        ) as AppRole[]
        if (safeIncomingRoles.length > 0) {
          params.user.roles = Array.from(new Set<AppRole>([...params.user.roles, ...safeIncomingRoles]))
        }
      } else if (Array.isArray(pub.roles) && pub.roles.length > 0) {
        // Untrusted client payload: NEVER add 'admin' or elevate pure student without existing tutor record
        const hasTutorEvidence =
          params.user.roles.includes('tutor') ||
          store.tutorApplications.some((a) => uidSetForSync.has(a.userId)) ||
          store.tutorProfiles.some((t) => uidSetForSync.has(t.userId))
        if (hasTutorEvidence && pub.roles.includes('tutor') && !params.user.roles.includes('admin')) {
          params.user.roles = Array.from(new Set<AppRole>([...params.user.roles, 'tutor']))
        }
      }
      if (pub.activeRole && params.user.roles.includes(pub.activeRole)) {
        if (!params.user.roles.includes('admin') || pub.activeRole !== 'student') {
          params.user.activeRole = pub.activeRole
        }
      }
      if (typeof pub.isSuspended === 'boolean') {
        // Suspended status can only move false -> true unless server-verified or admin
        if (pub.isSuspended || isTrusted || isAdmin) {
          params.user.isSuspended = pub.isSuspended
        }
      }
      if (typeof pub.fullName === 'string' && pub.fullName.trim()) {
        params.user.fullName = pub.fullName.trim()
      }
      if (isTrusted && typeof pub.emailVerified === 'boolean') {
        params.user.emailVerified = Boolean(params.user.emailVerified && pub.emailVerified !== false)
      }
      params.user.accountStatus = params.user.isSuspended
        ? 'suspended'
        : params.user.emailVerified
          ? 'active'
          : 'pending_verification'
    }

    if (p.userPrivate && typeof p.userPrivate === 'object') {
      const priv = p.userPrivate as {
        phone?: string
        educationLevel?: EducationLevel
        isMinor?: boolean
        intendedRole?: 'student' | 'tutor'
        teachingType?: TutorApplication['teachingType']
        primarySubject?: string
      }
      if (typeof priv.phone === 'string' && priv.phone.trim()) {
        params.user.phone = priv.phone.trim()
      }
      const sp = store.studentProfiles.find((s) => uidSetForSync.has(s.userId))
      if (priv.intendedRole === 'tutor' && !isAdmin && !params.user.roles.includes('admin')) {
        if (sp) {
          store.studentProfiles = store.studentProfiles.filter((s) => !uidSetForSync.has(s.userId))
        }
      } else if (sp) {
        if (priv.educationLevel) sp.educationLevel = priv.educationLevel
        if (typeof priv.isMinor === 'boolean') sp.isMinor = priv.isMinor
      } else if (!isAdmin && !params.user.roles.includes('tutor')) {
        store.studentProfiles.push({
          userId: uid,
          educationLevel: priv.educationLevel || 'Senior School',
          learningInterests: ['Mathematics'],
          isMinor: Boolean(priv.isMinor),
        })
      }
      if (
        priv.intendedRole === 'tutor' &&
        !isAdmin &&
        !params.user.roles.includes('tutor') &&
        !getTutorApplicationForUser(uid, params.user.firebaseUid)
      ) {
        store.tutorApplications.push({
          id: uuid('app'),
          userId: uid,
          fullLegalName: params.user.fullName,
          email: params.user.email,
          phone: params.user.phone || priv.phone?.trim() || '',
          residentialAddress: '',
          idNumber: '',
          teachingType: priv.teachingType || 'Academic School',
          teachesMinors: false,
          experienceYears: 0,
          qualificationsSummary: '',
          referencesSummary: '',
          subjects: priv.primarySubject?.trim() ? [priv.primarySubject.trim()] : [],
          levels: [],
          status: 'draft',
          documents: [],
          identityVerified: false,
          qualificationsVerified: false,
          safeguardingVerified: false,
          createdAt: new Date().toISOString(),
        })
      }
    }

    if (Array.isArray(p.tutorApplications)) {
      const apps = (p.tutorApplications as Partial<TutorApplication>[]).filter((a) => {
        if (isAdmin) return true
        if (!a.userId || !uidSetForSync.has(a.userId)) return false
        if (isTrusted) return true
        // Untrusted client cannot self-approve or forge verification checkboxes
        return a.status !== 'approved' && !a.identityVerified && !a.qualificationsVerified
      })
      for (const rawApp of apps) {
        if (!rawApp.id || typeof rawApp.id !== 'string' || LEGACY_DEMO_ID_SET.has(rawApp.id)) continue
        const existingIdx = store.tutorApplications.findIndex((a) => a.id === rawApp.id)
        if (existingIdx >= 0) {
          const current = store.tutorApplications[existingIdx]
          const incomingStatus = rawApp.status
          // Never let a stale Firestore 'draft' downgrade an already submitted or reviewed application
          const isStaleDraftOverAdvanced =
            incomingStatus === 'draft' && current.status !== 'draft'
          const sanitizedIncoming: Partial<TutorApplication> =
            isAdmin || isTrusted
              ? rawApp
              : {
                  ...rawApp,
                  status:
                    current.status === 'approved'
                      ? 'approved'
                      : rawApp.status === 'submitted' || rawApp.status === 'draft'
                        ? rawApp.status
                        : current.status,
                  identityVerified: current.identityVerified,
                  qualificationsVerified: current.qualificationsVerified,
                  safeguardingVerified: current.safeguardingVerified,
                  reviewerId: current.reviewerId,
                  reviewerNotes: current.reviewerNotes,
                  decisionHistory: current.decisionHistory,
                }
          store.tutorApplications[existingIdx] = isStaleDraftOverAdvanced
            ? current
            : { ...current, ...sanitizedIncoming }
        } else {
          store.tutorApplications.push({
            documents: [],
            identityVerified: false,
            qualificationsVerified: false,
            safeguardingVerified: false,
            subjects: [],
            levels: [],
            teachingType: 'Academic School',
            teachesMinors: false,
            experienceYears: 0,
            residentialAddress: '',
            idNumber: '',
            qualificationsSummary: '',
            referencesSummary: '',
            phone: '',
            fullLegalName: params.user.fullName,
            email: params.user.email,
            createdAt: new Date().toISOString(),
            ...rawApp,
            ...(!isAdmin && !isTrusted
              ? {
                  status: rawApp.status === 'submitted' ? 'submitted' : 'draft',
                  identityVerified: false,
                  qualificationsVerified: false,
                  safeguardingVerified: false,
                }
              : {}),
          } as TutorApplication)
        }
      }

      // Deduplicate per userId so a cold-start empty draft never shadows a submitted/reviewed Firestore record
      const bestByUser = new Map<string, TutorApplication>()
      const anonApps: TutorApplication[] = []
      for (const candidate of store.tutorApplications) {
        if (!candidate.userId) {
          anonApps.push(candidate)
          continue
        }
        const prev = bestByUser.get(candidate.userId)
        if (!prev) {
          bestByUser.set(candidate.userId, candidate)
          continue
        }
        const rankDiff =
          (TUTOR_APP_PRIORITY[candidate.status] ?? 0) - (TUTOR_APP_PRIORITY[prev.status] ?? 0)
        const prevWinner =
          rankDiff > 0 ||
          (rankDiff === 0 && appCompletenessScore(candidate) > appCompletenessScore(prev))
        const winner = prevWinner ? candidate : prev
        const loser = prevWinner ? prev : candidate
        bestByUser.set(candidate.userId, {
          ...winner,
          documents: winner.documents.length >= loser.documents.length ? winner.documents : loser.documents,
        })
      }
      store.tutorApplications = [...bestByUser.values(), ...anonApps]
    }

    // Keep tutor identity intact (never demote a tutor into a student portal user);
    // actual Tutor Portal unlock is strictly enforced by isVerifiedTutorAccount().
    const hasVerifiedTutorProfile = store.tutorProfiles.some(
      (t) => uidSetForSync.has(t.userId) && t.verified && !t.suspended,
    )
    const userApp = getTutorApplicationForUser(uid, params.user.firebaseUid)
    const hasApprovedApplication = userApp?.status === 'approved'
    if (
      !isAdmin &&
      !params.user.roles.includes('admin') &&
      (hasVerifiedTutorProfile ||
        hasApprovedApplication ||
        params.user.roles.includes('tutor') ||
        params.user.activeRole === 'tutor')
    ) {
      params.user.roles = ['tutor']
      params.user.activeRole = 'tutor'
      if (hasApprovedApplication && userApp && !store.tutorProfiles.some((t) => uidSetForSync.has(t.userId))) {
        const baseSlug =
          userApp.fullLegalName
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '') || 'tutor'
        store.tutorProfiles.push({
          userId: uid,
          slug: `${baseSlug}-${uid.slice(-4).replace(/[^a-zA-Z0-9_-]/g, 't')}`,
          name: userApp.fullLegalName || params.user.fullName || 'Verified Tutor',
          title: `${userApp.subjects[0] || 'Subject'} Educator`,
          verified: true,
          suspended: params.user.isSuspended,
          subjects: userApp.subjects.length ? userApp.subjects : ['Mathematics'],
          levels: userApp.levels.length ? userApp.levels : ['Senior School'],
          bio: userApp.qualificationsSummary || 'Verified educator on Nexus E-Learning.',
          methodology: 'Structured lessons, live Q&A and rubric-guided assessments.',
          qualifications: userApp.qualificationsSummary
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          experienceYears: userApp.experienceYears,
          rating: 5.0,
          reviewCount: 0,
          availability: 'Flexible',
          joinedAt: new Date().toISOString().slice(0, 10),
        })
      }
    }

    if (params.user.roles.includes('admin')) {
      params.user.roles = Array.from(
        new Set<AppRole>([...params.user.roles.filter((r) => r !== 'student'), 'admin']),
      )
      if (params.user.activeRole === 'student') {
        params.user.activeRole = 'admin'
      }
    }

    // Financial & authoritative records ONLY from trusted Firestore REST sync or verified admin
    if (isTrusted || isAdmin) {
      if (Array.isArray(p.enrollments)) {
        const enrs = (p.enrollments as Partial<Enrollment>[]).filter(
          (e) => isAdmin || (e.studentId && uidSetForSync.has(e.studentId)),
        )
        mergeRecordsById(store.enrollments, enrs)
      }
      if (Array.isArray(p.payments)) {
        const pays = (p.payments as Partial<PaymentTransaction>[]).filter(
          (tx) => isAdmin || (tx.studentId && uidSetForSync.has(tx.studentId)),
        )
        mergeRecordsById(store.paymentTransactions, pays)
      }
      if (Array.isArray(p.commissionAgreements)) {
        const ags = (p.commissionAgreements as Partial<CommissionAgreement>[]).filter(
          (a) => isAdmin || (a.tutorId && uidSetForSync.has(a.tutorId)),
        )
        mergeRecordsById(store.commissionAgreements, ags)
      }
      if (Array.isArray(p.paymentAgreementAcceptances)) {
        const accs = (p.paymentAgreementAcceptances as Partial<PaymentAgreementAcceptance>[]).filter(
          (a) => isAdmin || (a.tutorUid && uidSetForSync.has(a.tutorUid)),
        )
        mergeRecordsById(store.paymentAgreementAcceptances, accs)
      }
      if (Array.isArray(p.tutorEarnings)) {
        const earnings = (p.tutorEarnings as { id: string; tutorId?: string }[]).filter(
          (e) => isAdmin || (e.tutorId && uidSetForSync.has(e.tutorId)),
        )
        mergeRecordsById(store.tutorEarnings, earnings)
      }
      if (Array.isArray(p.liveClasses)) {
        const activeStudentCourseIds = new Set(
          store.enrollments
            .filter((e) => uidSetForSync.has(e.studentId) && e.status === 'active')
            .map((e) => e.courseId),
        )
        const classes = (p.liveClasses as Partial<LiveClass>[]).filter((lc) => {
          if (isAdmin) return true
          if (lc.tutorId && uidSetForSync.has(lc.tutorId)) return true
          if (!lc.courseId || !activeStudentCourseIds.has(lc.courseId)) return false
          if (Array.isArray(lc.authorizedStudentIds) && lc.authorizedStudentIds.length > 0) {
            return lc.authorizedStudentIds.some((id) => uidSetForSync.has(id))
          }
          return true
        })
        mergeRecordsById(store.liveClasses, classes)
      }
      if (Array.isArray(p.assessments)) {
        const assessments = (p.assessments as Partial<Assessment>[]).filter(
          (a) => isAdmin || (a.tutorId && uidSetForSync.has(a.tutorId)),
        )
        mergeRecordsById(store.assessments, assessments)
      }
      if (Array.isArray(p.assessmentAttempts)) {
        const atts = (p.assessmentAttempts as Partial<AssessmentAttempt>[]).filter(
          (a) => isAdmin || (a.studentId && uidSetForSync.has(a.studentId)),
        )
        mergeRecordsById(store.assessmentAttempts, atts)
      }
      if (Array.isArray(p.courseQuestions)) {
        const qs = (p.courseQuestions as Partial<CourseQuestion>[]).filter(
          (q) => isAdmin || (q.studentId && uidSetForSync.has(q.studentId)),
        )
        mergeRecordsById(store.courseQuestions, qs)
      }
      if (Array.isArray(p.conversations)) {
        mergeConversations(
          store.conversations,
          (p.conversations as Partial<Conversation>[]).filter(
            (c) =>
              isAdmin ||
              (c.tutorUid && uidSetForSync.has(c.tutorUid)) ||
              (Array.isArray(c.participantIds) && c.participantIds.some((pid) => uidSetForSync.has(pid))),
          ),
        )
      }
      if (Array.isArray(p.notifications)) {
        mergeRecordsById(
          store.notifications,
          (p.notifications as { id: string; userId?: string }[]).filter(
            (n) => isAdmin || (n.userId && uidSetForSync.has(n.userId)),
          ),
        )
      }
      if (Array.isArray(p.complaints)) {
        mergeRecordsById(
          store.complaints,
          (p.complaints as { id: string; reporterId?: string }[]).filter(
            (c) => isAdmin || (c.reporterId && uidSetForSync.has(c.reporterId)),
          ),
        )
      }
    }
  }

  persistStore()
}

export function exportSyncPayloadForUser(user: User) {
  const store = getStore()
  const isAdmin = user.roles.includes('admin')
  const uid = user.id
  const userIds = new Set([user.id, ...(user.firebaseUid ? [user.firebaseUid] : [])])
  const { passwordHash: _ignored, ...safeUser } = user

  return {
    currentUser: safeUser,
    users: isAdmin
      ? store.users
          .filter((u) => u.id !== 'user-admin-01')
          .map(({ passwordHash: _ph, ...safe }) => safe)
      : undefined,
    studentProfile: store.studentProfiles.find((s) => userIds.has(s.userId)),
    tutorProfiles: isAdmin
      ? store.tutorProfiles
      : store.tutorProfiles.filter((t) => userIds.has(t.userId)),
    tutorApplications: isAdmin
      ? store.tutorApplications
      : store.tutorApplications.filter((a) => userIds.has(a.userId)),
    courses: isAdmin ? store.courses : store.courses.filter((c) => userIds.has(c.tutorId)),
    courseResources: isAdmin
      ? store.courseResources
      : store.courseResources.filter((r) =>
          store.courses.some((c) => c.id === r.courseId && userIds.has(c.tutorId)),
        ),
    commissionAgreements: isAdmin
      ? store.commissionAgreements
      : store.commissionAgreements.filter((a) => userIds.has(a.tutorId)),
    paymentAgreementAcceptances: isAdmin
      ? store.paymentAgreementAcceptances
      : store.paymentAgreementAcceptances.filter((a) => userIds.has(a.tutorUid)),
    payments: isAdmin
      ? store.paymentTransactions
      : store.paymentTransactions.filter((p) => userIds.has(p.studentId)),
    enrollments: isAdmin
      ? store.enrollments
      : store.enrollments.filter((e) => userIds.has(e.studentId)),
    tutorEarnings: isAdmin
      ? store.tutorEarnings
      : store.tutorEarnings.filter((e) => userIds.has(e.tutorId)),
    liveClasses: isAdmin
      ? store.liveClasses
      : store.liveClasses.filter((lc) => {
          if (userIds.has(lc.tutorId)) return true
          const enrolledInCourse = store.enrollments.some(
            (e) => userIds.has(e.studentId) && e.courseId === lc.courseId && e.status === 'active',
          )
          if (!enrolledInCourse) return false
          if (Array.isArray(lc.authorizedStudentIds) && lc.authorizedStudentIds.length > 0) {
            return lc.authorizedStudentIds.some((id) => userIds.has(id))
          }
          return true
        }),
    assessments: isAdmin
      ? store.assessments
      : store.assessments.filter((a) => userIds.has(a.tutorId)),
    assessmentAttempts: isAdmin
      ? store.assessmentAttempts
      : store.assessmentAttempts.filter((att) => {
          const asmt = store.assessments.find((a) => a.id === att.assessmentId)
          return userIds.has(att.studentId) || (asmt ? userIds.has(asmt.tutorId) : false)
        }),
    certificates: isAdmin
      ? store.certificates
      : store.certificates.filter((c) => userIds.has(c.studentId) || userIds.has(c.tutorId)),
    conversations: isAdmin
      ? store.conversations
      : store.conversations.filter(
          (c) =>
            c.participantIds.some((pid) => userIds.has(pid)) ||
            Boolean(c.tutorUid && userIds.has(c.tutorUid)),
        ),
    courseQuestions: isAdmin
      ? store.courseQuestions
      : store.courseQuestions.filter((q) => {
          const c = store.courses.find((co) => co.id === q.courseId)
          return userIds.has(q.studentId) || (c ? userIds.has(c.tutorId) : false)
        }),
    notifications: isAdmin
      ? store.notifications
      : store.notifications.filter((n) => userIds.has(n.userId) || n.userId === uid),
    tutorReviews: isAdmin
      ? store.tutorReviews
      : store.tutorReviews.filter((r) => userIds.has(r.studentId) || userIds.has(r.tutorId)),
    complaints: isAdmin
      ? store.complaints
      : store.complaints.filter((c) => userIds.has(c.reporterId)),
    settings: store.settings,
    auditLogs: isAdmin ? store.auditLogs.slice(0, 20) : [],
  }
}

