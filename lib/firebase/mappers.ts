import type { FieldValue } from 'firebase/firestore'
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

export function clampStr(value: unknown, maxLen: number, fallback = ''): string {
  const s = typeof value === 'string' ? value : fallback
  return s.length > maxLen ? s.slice(0, maxLen) : s
}

export function clampNonEmptyStr(value: unknown, maxLen: number, fallback: string): string {
  const s = typeof value === 'string' ? value.trim() : ''
  const chosen = s.length > 0 ? s : fallback
  return chosen.length > maxLen ? chosen.slice(0, maxLen) : chosen
}

export function clampId(value: unknown, fallback = 'id'): string {
  const raw = clampStr(value, 128, fallback).replace(/[^a-zA-Z0-9_-]/g, '-')
  return raw.length > 0 ? raw : fallback
}

export function clampStrList(value: unknown, maxItems: number, maxItemLen = 120): string[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((v): v is string => typeof v === 'string')
    .slice(0, maxItems)
    .map((v) => clampStr(v, maxItemLen))
}

export function toFirestoreUserPublic(user: User, ts: FieldValue, isCreate: boolean) {
  const roles = Array.isArray(user.roles) && user.roles.length > 0 ? user.roles.slice(0, 3) : ['student']
  const activeRole = roles.includes(user.activeRole) ? user.activeRole : roles[0]
  const emailVerified = Boolean(user.emailVerified)
  const accountStatus = user.isSuspended
    ? 'suspended'
    : emailVerified
      ? 'active'
      : 'pending_verification'
  return {
    uid: clampId(user.id),
    fullName: clampNonEmptyStr(user.fullName, 120, 'Learner'),
    roles,
    activeRole,
    isSuspended: Boolean(user.isSuspended),
    emailVerified,
    accountStatus,
    ...(isCreate ? { createdAt: ts } : {}),
    updatedAt: ts,
  }
}

export interface UserPrivateOnboardingHints {
  intendedRole?: 'student' | 'tutor'
  teachingType?: TutorApplication['teachingType']
  primarySubject?: string
}

export function toFirestoreUserPrivate(
  user: User,
  profile: StudentProfile | undefined,
  ts: FieldValue,
  isCreate: boolean,
  onboardingHints?: UserPrivateOnboardingHints,
) {
  return {
    userId: clampId(user.id),
    email: clampNonEmptyStr(user.email, 254, 'user@nexus.local'),
    phone: clampStr(user.phone || '', 32),
    educationLevel: profile?.educationLevel || 'Senior School',
    isMinor: Boolean(profile?.isMinor),
    ...(profile?.guardian ? { guardian: profile.guardian } : {}),
    ...(onboardingHints?.intendedRole ? { intendedRole: onboardingHints.intendedRole } : {}),
    ...(onboardingHints?.teachingType ? { teachingType: onboardingHints.teachingType } : {}),
    ...(onboardingHints?.primarySubject
      ? { primarySubject: clampStr(onboardingHints.primarySubject, 120) }
      : {}),
    ...(isCreate ? { createdAt: ts } : {}),
    updatedAt: ts,
  }
}

export function toFirestoreTutorProfile(profile: TutorProfile, ts: FieldValue, isCreate: boolean) {
  return {
    userId: clampId(profile.userId),
    slug: clampId(profile.slug || profile.userId),
    name: clampNonEmptyStr(profile.name, 120, 'Tutor'),
    title: clampNonEmptyStr(profile.title, 160, 'Verified Tutor'),
    verified: Boolean(profile.verified),
    suspended: Boolean(profile.suspended),
    subjects: clampStrList(profile.subjects, 20, 80),
    levels: clampStrList(profile.levels, 5, 40),
    bio: clampStr(profile.bio, 2000),
    methodology: clampStr(profile.methodology, 2000),
    qualifications: clampStrList(profile.qualifications, 20, 160),
    experienceYears: Math.max(0, Math.min(80, Number(profile.experienceYears || 0))),
    rating: Math.max(0, Math.min(5, Number(profile.rating || 5))),
    reviewCount: Math.max(0, Number(profile.reviewCount || 0)),
    availability: profile.availability || 'Flexible',
    ...(isCreate ? { createdAt: ts } : {}),
    updatedAt: ts,
  }
}

export function toFirestoreTutorApplication(app: TutorApplication, ts: FieldValue, isCreate: boolean) {
  const safeDocuments = Array.isArray(app.documents)
    ? app.documents.slice(0, 10).map((docItem) => ({
        id: clampId(docItem.id),
        applicationId: clampId(docItem.applicationId || app.id),
        kind: clampNonEmptyStr(docItem.kind, 40, 'certificate'),
        fileName: clampNonEmptyStr(docItem.fileName, 200, 'document.pdf'),
        mimeType: clampNonEmptyStr(docItem.mimeType, 100, 'application/pdf'),
        sizeBytes: Math.max(0, Number(docItem.sizeBytes || 0)),
        storagePath: clampNonEmptyStr(docItem.storagePath, 300, 'private/tutor-docs/document'),
        uploadedAt: clampNonEmptyStr(docItem.uploadedAt, 64, new Date().toISOString()),
      }))
    : []

  const safeDecisionHistory = Array.isArray(app.decisionHistory)
    ? app.decisionHistory.slice(-25).map((entry) => ({
        id: clampId(entry.id),
        applicationId: clampId(entry.applicationId || app.id),
        tutorUid: clampId(entry.tutorUid || app.userId),
        adminUid: clampId(entry.adminUid, 'admin'),
        adminName: clampNonEmptyStr(entry.adminName, 120, 'Admin'),
        previousStatus: clampNonEmptyStr(entry.previousStatus, 32, 'submitted'),
        newStatus: clampNonEmptyStr(entry.newStatus, 32, app.status),
        timestamp: clampNonEmptyStr(entry.timestamp, 64, new Date().toISOString()),
        notes: clampStr(entry.notes || '', 1000),
        identityVerified: Boolean(entry.identityVerified),
        qualificationsVerified: Boolean(entry.qualificationsVerified),
        safeguardingVerified: Boolean(entry.safeguardingVerified),
      }))
    : []

  return {
    id: clampId(app.id),
    userId: clampId(app.userId),
    fullLegalName: clampNonEmptyStr(app.fullLegalName, 140, 'Applicant'),
    email: clampNonEmptyStr(app.email, 254, 'applicant@nexus.local'),
    phone: clampStr(app.phone || '', 32),
    residentialAddress: clampStr(app.residentialAddress || '', 300),
    idNumber: clampStr(app.idNumber || '', 64),
    teachingType: app.teachingType || 'Academic School',
    teachesMinors: Boolean(app.teachesMinors),
    tscNumber: clampStr(app.tscNumber || '', 64),
    experienceYears: Math.max(0, Math.min(80, Number(app.experienceYears || 0))),
    qualificationsSummary: clampStr(app.qualificationsSummary || '', 2000),
    referencesSummary: clampStr(app.referencesSummary || '', 1000),
    subjects: clampStrList(app.subjects, 20, 80),
    levels: clampStrList(app.levels, 5, 40),
    documents: safeDocuments,
    ...(app.submittedAt ? { submittedAt: clampStr(app.submittedAt, 64) } : {}),
    status: app.status,
    ...(app.reviewerId ? { reviewerId: clampId(app.reviewerId) } : {}),
    ...(app.reviewerNotes ? { reviewerNotes: clampStr(app.reviewerNotes, 1000) } : {}),
    ...(app.decidedAt ? { decidedAt: clampStr(app.decidedAt, 64) } : {}),
    ...(safeDecisionHistory.length > 0 ? { decisionHistory: safeDecisionHistory } : {}),
    identityVerified: Boolean(app.identityVerified),
    qualificationsVerified: Boolean(app.qualificationsVerified),
    safeguardingVerified: Boolean(app.safeguardingVerified),
    ...(isCreate ? { createdAt: ts } : {}),
    updatedAt: ts,
  }
}

export function toFirestoreCourse(course: Course, ts: FieldValue, isCreate: boolean) {
  return {
    id: clampId(course.id),
    tutorId: clampId(course.tutorId),
    title: clampNonEmptyStr(course.title, 180, 'Untitled Course'),
    subject: clampNonEmptyStr(course.subject, 80, 'General'),
    level: course.level || 'Senior School',
    summary: clampStr(course.summary, 2000),
    methodology: clampStr(course.methodology, 2000),
    objectives: clampStrList(course.objectives, 20, 200),
    modules: (course.modules || []).slice(0, 40),
    assessmentApproach: clampStr(course.assessmentApproach, 1000),
    plans: (course.plans || []).slice(0, 10),
    status: course.status,
    enrolledCount: Math.max(0, Number(course.enrolledCount || 0)),
    liveClassesPerWeek: Math.max(0, Math.min(21, Number(course.liveClassesPerWeek || 0))),
    ...(isCreate ? { createdAt: ts } : {}),
    updatedAt: ts,
  }
}

export function toFirestoreCourseResource(res: CourseResource, tutorId: string, ts: FieldValue, isCreate: boolean) {
  return {
    id: clampId(res.id),
    courseId: clampId(res.courseId),
    tutorId: clampId(tutorId),
    title: clampNonEmptyStr(res.title, 180, 'Resource'),
    description: clampStr(res.description, 1000),
    kind: res.kind,
    fileName: clampNonEmptyStr(res.fileName, 200, 'file'),
    mimeType: clampNonEmptyStr(res.mimeType, 100, 'application/octet-stream'),
    sizeBytes: Math.max(0, Number(res.sizeBytes || 0)),
    storagePath: clampNonEmptyStr(res.storagePath, 300, 'private/course-materials/file'),
    position: Math.max(0, Number(res.position || 0)),
    isPublished: Boolean(res.isPublished),
    isPreview: Boolean(res.isPreview),
    ...(isCreate ? { createdAt: ts } : {}),
    updatedAt: ts,
  }
}

export function toFirestoreCommissionAgreement(ag: CommissionAgreement, ts: FieldValue, isCreate: boolean) {
  return {
    id: clampId(ag.id),
    tutorId: clampId(ag.tutorId),
    tutorName: clampNonEmptyStr(ag.tutorName, 120, 'Tutor'),
    version: Math.max(1, Number(ag.version || 1)),
    platformPercent: Number(ag.platformPercent),
    tutorPercent: Number(ag.tutorPercent),
    applicableServices: clampNonEmptyStr(ag.applicableServices, 300, 'Courses and live classes'),
    status: ag.status,
    effectiveFrom: clampNonEmptyStr(ag.effectiveFrom, 64, new Date().toISOString().slice(0, 10)),
    ...(ag.acceptedAt ? { acceptedAt: clampStr(ag.acceptedAt, 64) } : {}),
    ...(isCreate ? { createdAt: ts } : {}),
    updatedAt: ts,
  }
}

export function toFirestorePaymentAgreementAcceptance(
  acc: PaymentAgreementAcceptance,
  ts: FieldValue,
  isCreate: boolean,
) {
  return {
    id: clampId(acc.id),
    tutorUid: clampId(acc.tutorUid),
    agreementId: clampId(acc.agreementId),
    agreementVersion: Math.max(1, Number(acc.agreementVersion || 1)),
    commissionPercentage: Number(acc.commissionPercentage),
    tutorSharePercentage: Number(acc.tutorSharePercentage),
    acceptedAt: clampNonEmptyStr(acc.acceptedAt, 64, new Date().toISOString()),
    status: acc.status,
    ...(isCreate ? { createdAt: ts } : {}),
    updatedAt: ts,
  }
}

export function toFirestorePayment(tx: PaymentTransaction, ts: FieldValue, isCreate: boolean) {
  return {
    id: clampId(tx.id),
    studentId: clampId(tx.studentId),
    courseId: clampId(tx.courseId),
    coursePlanId: clampStr(tx.coursePlanId, 128, 'plan'),
    planLabel: clampStr(tx.planLabel, 120, 'Plan'),
    provider: tx.provider,
    providerReference: clampStr(tx.providerReference, 160, 'ref'),
    idempotencyKey: clampStr(tx.idempotencyKey, 160, tx.id),
    amountMinor: Math.max(0, Number(tx.amountMinor || 0)),
    feesMinor: Math.max(0, Number(tx.feesMinor || 0)),
    currency: 'KES',
    status: tx.status,
    ...(isCreate ? { createdAt: ts } : {}),
    updatedAt: ts,
  }
}

export function toFirestoreEnrollment(enr: Enrollment, tutorId: string, ts: FieldValue, isCreate: boolean) {
  return {
    id: clampId(enr.id),
    studentId: clampId(enr.studentId),
    tutorId: clampId(tutorId),
    courseId: clampId(enr.courseId),
    planId: clampStr(enr.planId, 128, 'plan'),
    planLabel: clampStr(enr.planLabel, 120, 'Plan'),
    paymentId: clampStr(enr.paymentId, 128, 'pay'),
    status: enr.status,
    startsAt: clampStr(enr.startsAt, 64),
    expiresAt: clampStr(enr.expiresAt, 64),
    completedLessonIds: clampStrList(enr.completedLessonIds, 200, 128),
    expiryNotified: Boolean(enr.expiryNotified),
    ...(isCreate ? { createdAt: ts } : {}),
    updatedAt: ts,
  }
}

export function toFirestoreTutorEarning(e: TutorEarning, ts: FieldValue, isCreate: boolean) {
  return {
    id: clampId(e.id),
    paymentId: clampId(e.paymentId),
    courseId: clampId(e.courseId),
    tutorId: clampId(e.tutorId),
    agreementId: clampId(e.agreementId),
    agreementVersion: Number(e.agreementVersion || 1),
    platformPercent: Number(e.platformPercent),
    tutorPercent: Number(e.tutorPercent),
    grossMinor: Math.max(0, Number(e.grossMinor || 0)),
    feesMinor: Math.max(0, Number(e.feesMinor || 0)),
    netMinor: Math.max(0, Number(e.netMinor || 0)),
    tutorShareMinor: Math.max(0, Number(e.tutorShareMinor || 0)),
    platformShareMinor: Math.max(0, Number(e.platformShareMinor || 0)),
    status: e.status,
    ...(isCreate ? { createdAt: ts } : {}),
    updatedAt: ts,
  }
}

export function toFirestoreLiveClass(cls: LiveClass, ts: FieldValue, isCreate: boolean) {
  return {
    id: clampId(cls.id),
    courseId: clampId(cls.courseId),
    tutorId: clampId(cls.tutorId),
    title: clampStr(cls.title, 180, 'Live Class'),
    description: clampStr(cls.description, 1000),
    scheduledStart: clampStr(cls.scheduledStart, 64),
    ...(cls.scheduledEnd ? { scheduledEnd: clampStr(cls.scheduledEnd, 64) } : {}),
    durationMinutes: Math.max(5, Math.min(480, Number(cls.durationMinutes || 60))),
    status: cls.status,
    roomName: clampStr(cls.roomName, 120, cls.id),
    ...(cls.roomUrl ? { roomUrl: clampStr(cls.roomUrl, 300) } : {}),
    ...(cls.provider ? { provider: cls.provider } : {}),
    ...(Array.isArray(cls.authorizedStudentIds)
      ? { authorizedStudentIds: clampStrList(cls.authorizedStudentIds, 200, 128).map((id) => clampId(id)) }
      : {}),
    ...(cls.recordingPath ? { recordingPath: clampStr(cls.recordingPath, 300) } : {}),
    attendees: (cls.attendees || []).slice(0, 200),
    ...(cls.startedAt ? { startedAt: clampStr(cls.startedAt, 64) } : {}),
    ...(cls.startedBy ? { startedBy: clampId(cls.startedBy) } : {}),
    ...(cls.completedAt ? { completedAt: clampStr(cls.completedAt, 64) } : {}),
    ...(cls.cancelledAt ? { cancelledAt: clampStr(cls.cancelledAt, 64) } : {}),
    ...(isCreate ? { createdAt: ts } : {}),
    updatedAt: ts,
  }
}

export function toFirestoreAssessment(asmt: Assessment, ts: FieldValue, isCreate: boolean) {
  return {
    id: clampId(asmt.id),
    courseId: clampId(asmt.courseId),
    tutorId: clampId(asmt.tutorId),
    title: clampStr(asmt.title, 180, 'Assessment'),
    description: clampStr(asmt.description, 1000),
    topic: clampStr(asmt.topic, 120),
    kind: asmt.kind,
    totalMarks: Math.max(1, Number(asmt.totalMarks || 10)),
    passMark: Math.max(0, Number(asmt.passMark || 5)),
    isPublished: Boolean(asmt.isPublished),
    resultsPublished: Boolean(asmt.resultsPublished),
    questionIds: clampStrList(asmt.questionIds, 100, 128),
    ...(isCreate ? { createdAt: ts } : {}),
    updatedAt: ts,
  }
}

export function toFirestoreAssessmentAttempt(
  att: AssessmentAttempt,
  tutorId: string,
  ts: FieldValue,
  isCreate: boolean,
) {
  return {
    id: clampId(att.id),
    assessmentId: clampId(att.assessmentId),
    tutorId: clampId(tutorId),
    studentId: clampId(att.studentId),
    attemptNumber: Math.max(1, Math.min(50, Number(att.attemptNumber || 1))),
    status: att.status,
    answers: (att.answers || []).slice(0, 100),
    autoScore: Math.max(0, Number(att.autoScore || 0)),
    tutorApproved: Boolean(att.tutorApproved),
    ...(isCreate ? { createdAt: ts } : {}),
    updatedAt: ts,
  }
}

export function toFirestoreCertificate(cert: Certificate, ts: FieldValue, isCreate: boolean) {
  return {
    id: clampId(cert.id),
    studentId: clampId(cert.studentId),
    studentName: clampStr(cert.studentName, 120),
    courseId: clampId(cert.courseId),
    courseTitle: clampStr(cert.courseTitle, 180),
    tutorId: clampId(cert.tutorId),
    tutorName: clampStr(cert.tutorName, 120),
    certificateNumber: clampStr(cert.certificateNumber, 64),
    verificationCode: clampStr(cert.verificationCode, 64),
    kind: cert.kind,
    isRevoked: Boolean(cert.isRevoked),
    issuedAt: clampStr(cert.issuedAt, 64),
    ...(isCreate ? { createdAt: ts } : {}),
    updatedAt: ts,
  }
}

export function toFirestoreConversation(conv: Conversation, creatorId: string, ts: FieldValue, isCreate: boolean) {
  const lastMsg = conv.messages?.[conv.messages.length - 1]
  const resolvedLastAt = conv.lastMessageAt || lastMsg?.createdAt
  const resolvedPreview = conv.lastMessagePreview || (lastMsg?.body ? clampStr(lastMsg.body, 300) : undefined)
  return {
    id: clampId(conv.id),
    kind: conv.kind,
    subject: clampNonEmptyStr(conv.subject, 200, 'Conversation'),
    creatorId: clampId(creatorId),
    ...(conv.tutorUid ? { tutorUid: clampId(conv.tutorUid) } : {}),
    ...(conv.adminGroup !== undefined ? { adminGroup: Boolean(conv.adminGroup) } : {}),
    ...(conv.status ? { status: conv.status } : {}),
    ...(resolvedLastAt ? { lastMessageAt: clampStr(resolvedLastAt, 64) } : {}),
    ...(resolvedPreview ? { lastMessagePreview: clampStr(resolvedPreview, 300) } : {}),
    participantIds: clampStrList(conv.participantIds, 10, 128).map((p) => clampId(p)),
    ...(isCreate ? { createdAt: ts } : {}),
    updatedAt: ts,
  }
}

export function toFirestoreConversationMessage(
  msg: Conversation['messages'][number],
  participantIds: string[],
  createdAtValue: unknown,
) {
  return {
    id: clampId(msg.id),
    senderId: clampId(msg.senderId),
    senderName: clampNonEmptyStr(msg.senderName, 120, 'User'),
    senderRole: msg.senderRole,
    participantIds: clampStrList(participantIds, 10, 128).map((p) => clampId(p)),
    body: clampNonEmptyStr(msg.body, 4000, 'Message'),
    ...(msg.isRead !== undefined ? { isRead: Boolean(msg.isRead) } : { isRead: false }),
    ...(msg.readAt ? { readAt: clampStr(msg.readAt, 64) } : {}),
    createdAt: createdAtValue,
  }
}

export function toFirestoreCourseQuestion(q: CourseQuestion, tutorId: string, ts: FieldValue, isCreate: boolean) {
  return {
    id: clampId(q.id),
    courseId: clampId(q.courseId),
    tutorId: clampId(tutorId),
    studentId: clampId(q.studentId),
    studentName: clampStr(q.studentName, 120),
    title: clampStr(q.title, 200, 'Question'),
    body: clampStr(q.body, 3000, 'Question details'),
    isResolved: Boolean(q.isResolved),
    isSharedWithClass: Boolean(q.isSharedWithClass),
    replies: (q.replies || []).slice(0, 50),
    ...(isCreate ? { createdAt: ts } : {}),
    updatedAt: ts,
  }
}

export function toFirestoreTutorReview(rev: TutorReview, ts: FieldValue, isCreate: boolean) {
  return {
    id: clampId(rev.id),
    tutorId: clampId(rev.tutorId),
    studentId: clampId(rev.studentId),
    studentName: clampStr(rev.studentName, 120),
    courseId: clampId(rev.courseId),
    rating: Math.max(1, Math.min(5, Number(rev.rating || 5))),
    comment: clampStr(rev.comment, 1500, 'Great tutor'),
    ...(rev.tutorReply ? { tutorReply: clampStr(rev.tutorReply, 1500) } : {}),
    isHidden: Boolean(rev.isHidden),
    ...(isCreate ? { createdAt: ts } : {}),
    updatedAt: ts,
  }
}

export function toFirestoreComplaint(c: Complaint, ts: FieldValue, isCreate: boolean) {
  return {
    id: clampId(c.id),
    reporterId: clampId(c.reporterId),
    reporterName: clampStr(c.reporterName, 120),
    category: c.category,
    subject: clampStr(c.subject, 180, 'Issue'),
    description: clampStr(c.description, 3000, 'Details'),
    status: c.status,
    ...(c.resolutionNotes ? { resolutionNotes: clampStr(c.resolutionNotes, 2000) } : {}),
    ...(isCreate ? { createdAt: ts } : {}),
    updatedAt: ts,
  }
}

export function toFirestorePlatformSettings(s: PlatformSettings, ts: FieldValue) {
  return {
    defaultPlatformCommissionPercent: Number(s.defaultPlatformCommissionPercent),
    defaultTutorSharePercent: Number(s.defaultTutorSharePercent),
    payoutSchedule: s.payoutSchedule,
    minPayoutKes: Math.max(0, Number(s.minPayoutKes || 0)),
    allowTutorSelfRegistration: Boolean(s.allowTutorSelfRegistration),
    requireGuardianConsentForMinors: Boolean(s.requireGuardianConsentForMinors),
    maintenanceMode: Boolean(s.maintenanceMode),
    supportEmail: clampStr(s.supportEmail, 254, 'support@nexus-elearning.example'),
    updatedAt: ts,
  }
}

export function toFirestoreAuditLog(log: AuditLogEntry, ts: FieldValue) {
  return {
    id: clampId(log.id),
    actorId: clampId(log.actorId),
    actorName: clampStr(log.actorName, 120),
    action: clampStr(log.action, 100),
    entityType: clampStr(log.entityType, 64),
    ...(log.entityId ? { entityId: clampStr(log.entityId, 128) } : {}),
    createdAt: ts,
  }
}

export function toFirestoreNotificationItem(n: NotificationItem, ts: FieldValue, isCreate: boolean) {
  return {
    id: clampId(n.id),
    userId: clampId(n.userId),
    category: clampStr(n.category, 64, 'system'),
    title: clampStr(n.title, 180, 'Notification'),
    body: clampStr(n.body, 1000, 'Notification update'),
    ...(n.readAt ? { readAt: clampStr(n.readAt, 64) } : {}),
    ...(isCreate ? { createdAt: ts } : {}),
    updatedAt: ts,
  }
}
