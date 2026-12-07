export type AppRole = 'student' | 'tutor' | 'admin'

export type EducationLevel =
  | 'Primary'
  | 'Junior School'
  | 'Senior School'
  | 'University'
  | 'Professional'

export type ApplicationStatus =
  | 'draft'
  | 'submitted'
  | 'under_review'
  | 'info_required'
  | 'approved'
  | 'rejected'

export type CourseStatus = 'draft' | 'pending_review' | 'published' | 'suspended' | 'archived'
export type SubscriptionStatus = 'pending' | 'active' | 'expired' | 'cancelled' | 'suspended' | 'refunded'
export type PaymentStatus = 'initiated' | 'pending' | 'succeeded' | 'failed' | 'refunded'
export type AgreementStatus = 'draft' | 'pending_acceptance' | 'active' | 'superseded' | 'terminated'
export type PayoutBatchStatus = 'draft' | 'approved' | 'processing' | 'completed' | 'suspended'
export type LiveClassStatus = 'scheduled' | 'live' | 'completed' | 'postponed' | 'cancelled'
export type AssessmentKind =
  | 'mcq'
  | 'true_false'
  | 'short_answer'
  | 'essay'
  | 'mixed'
  | 'assignment'
  | 'file_submission'
export type QuestionKind = 'mcq' | 'true_false' | 'short_answer' | 'essay' | 'application' | 'file_submission'
export type DifficultyLevel = 'beginner' | 'intermediate' | 'advanced'
export type AttemptStatus = 'in_progress' | 'submitted' | 'marked' | 'published'
export type ResourceKind = 'pdf' | 'document' | 'presentation' | 'image' | 'worksheet' | 'revision' | 'video'
export type ComplaintStatus = 'open' | 'investigating' | 'resolved' | 'dismissed'

export interface User {
  id: string
  firebaseUid?: string
  email: string
  fullName: string
  phone?: string
  avatarUrl?: string
  roles: AppRole[]
  activeRole: AppRole
  emailVerified: boolean
  accountStatus?: 'active' | 'pending_verification' | 'suspended'
  isSuspended: boolean
  passwordHash?: string
  createdAt: string
  updatedAt?: string
}

export interface GuardianConsent {
  fullName: string
  relationship: string
  phone: string
  email: string
  consentGranted: boolean
  consentTimestamp?: string
}

export interface StudentProfile {
  userId: string
  educationLevel: EducationLevel
  learningInterests: string[]
  academicNotes?: string
  isMinor: boolean
  guardian?: GuardianConsent
}

export interface TutorProfile {
  userId: string
  slug: string
  name: string
  title: string
  verified: boolean
  suspended: boolean
  subjects: string[]
  levels: EducationLevel[]
  bio: string
  methodology: string
  qualifications: string[]
  experienceYears: number
  rating: number
  reviewCount: number
  availability: 'Weekdays' | 'Weekends' | 'Evenings' | 'Flexible'
  introVideoUrl?: string
  joinedAt: string
}

export interface TutorDocument {
  id: string
  applicationId: string
  kind: 'national_id' | 'passport' | 'certificate' | 'transcript' | 'cv' | 'tsc' | 'good_conduct' | 'other'
  fileName: string
  mimeType: string
  sizeBytes: number
  storagePath: string
  uploadedAt: string
}

export interface TutorApplicationDecisionEntry {
  id: string
  applicationId: string
  tutorUid: string
  adminUid: string
  adminName: string
  previousStatus: ApplicationStatus
  newStatus: ApplicationStatus
  timestamp: string
  notes: string
  identityVerified: boolean
  qualificationsVerified: boolean
  safeguardingVerified: boolean
}

export interface TutorApplication {
  id: string
  userId: string
  fullLegalName: string
  email: string
  phone: string
  residentialAddress: string
  idNumber: string
  teachingType: 'Academic School' | 'University / Tertiary' | 'Coding / Skills' | 'Languages'
  teachesMinors: boolean
  tscNumber?: string
  experienceYears: number
  qualificationsSummary: string
  referencesSummary: string
  subjects: string[]
  levels: EducationLevel[]
  status: ApplicationStatus
  documents: TutorDocument[]
  reviewerId?: string
  reviewerNotes?: string
  identityVerified: boolean
  qualificationsVerified: boolean
  safeguardingVerified: boolean
  submittedAt?: string
  decidedAt?: string
  decisionHistory?: TutorApplicationDecisionEntry[]
  createdAt: string
}

export interface CoursePlan {
  id: string
  label: string
  durationDays: number
  priceKes: number
}

export interface CourseLesson {
  id: string
  title: string
  position: number
  isPreview: boolean
  isPublished: boolean
  durationMinutes?: number
  summary?: string
}

export interface CourseModule {
  id: string
  title: string
  position: number
  lessons: CourseLesson[]
}

export interface Course {
  id: string
  tutorId: string
  title: string
  subject: string
  level: EducationLevel
  summary: string
  methodology: string
  objectives: string[]
  modules: CourseModule[]
  assessmentApproach: string
  plans: CoursePlan[]
  status: CourseStatus
  enrolledCount: number
  maxEnrollment?: number
  liveClassesPerWeek: number
  imageUrl?: string
  createdAt: string
}

export interface CourseResource {
  id: string
  courseId: string
  moduleId?: string
  lessonId?: string
  title: string
  description: string
  kind: ResourceKind
  fileName: string
  mimeType: string
  sizeBytes: number
  storagePath: string
  contentPreviewText?: string
  position: number
  isPublished: boolean
  isPreview: boolean
  createdAt: string
}

export interface CommissionAgreement {
  id: string
  tutorId: string
  tutorName: string
  title?: string
  version: number
  platformPercent: number
  tutorPercent: number
  applicableServices: string
  status: AgreementStatus
  effectiveFrom: string
  approvedBy?: string
  acceptedAt?: string
  createdAt: string
}

export interface PaymentAgreementAcceptance {
  id: string
  tutorUid: string
  agreementId: string
  agreementVersion: number
  commissionPercentage: number
  tutorSharePercentage: number
  acceptedAt: string
  status: 'active' | 'superseded' | 'revoked'
  createdAt?: string
  updatedAt?: string
}

export interface PaymentTransaction {
  id: string
  studentId: string
  courseId: string
  coursePlanId: string
  planLabel: string
  provider: 'intasend' | 'paystack' | 'dev_sandbox'
  providerReference: string
  idempotencyKey: string
  amountMinor: number
  feesMinor: number
  currency: 'KES'
  status: PaymentStatus
  verifiedAt?: string
  createdAt: string
}

export interface Enrollment {
  id: string
  studentId: string
  courseId: string
  planId: string
  planLabel: string
  paymentId: string
  status: SubscriptionStatus
  startsAt: string
  expiresAt: string
  completedLessonIds: string[]
  expiryNotified: boolean
  createdAt: string
}

export interface TutorEarning {
  id: string
  paymentId: string
  courseId: string
  tutorId: string
  agreementId: string
  agreementVersion: number
  platformPercent: number
  tutorPercent: number
  grossMinor: number
  feesMinor: number
  netMinor: number
  tutorShareMinor: number
  platformShareMinor: number
  status: 'pending' | 'available' | 'paid' | 'reversed'
  payoutBatchId?: string
  createdAt: string
}

export interface PlatformLedgerEntry {
  id: string
  paymentId?: string
  entryType: 'commission_credit' | 'fee_deduction' | 'refund_debit' | 'adjustment'
  amountMinor: number
  currency: 'KES'
  description: string
  createdAt: string
}

export interface PayoutItem {
  id: string
  batchId: string
  tutorId: string
  tutorName: string
  amountMinor: number
  status: 'pending' | 'approved' | 'completed' | 'suspended' | 'failed'
  providerReference?: string
  paidAt?: string
}

export interface PayoutBatch {
  id: string
  periodStart: string
  periodEnd: string
  status: PayoutBatchStatus
  totalMinor: number
  items: PayoutItem[]
  approvedBy?: string
  approvedAt?: string
  reconciledBy?: string
  reconciledAt?: string
  providerReference?: string
  createdAt: string
}

export interface RefundRecord {
  id: string
  paymentId: string
  studentId: string
  amountMinor: number
  reason: string
  status: 'requested' | 'approved' | 'completed' | 'rejected'
  processedBy?: string
  processedAt?: string
  createdAt: string
}

export interface LiveClass {
  id: string
  courseId: string
  tutorId: string
  title: string
  description: string
  scheduledStart: string
  scheduledEnd?: string
  durationMinutes: number
  status: LiveClassStatus
  roomName: string
  roomUrl?: string
  provider?: 'daily'
  authorizedStudentIds?: string[]
  recordingPath?: string
  attendees: {
    studentId: string
    studentName: string
    status: 'present' | 'late' | 'absent'
    joinedAt?: string
    durationMinutes: number
  }[]
  startedAt?: string
  startedBy?: string
  completedAt?: string
  cancelledAt?: string
  updatedAt?: string
  createdAt: string
}

export interface QuestionOption {
  id: string
  label: string
  isCorrect: boolean
}

export interface Question {
  id: string
  tutorId: string
  courseId?: string
  assessmentId?: string
  topic: string
  kind: QuestionKind
  difficulty: DifficultyLevel
  prompt: string
  options: QuestionOption[]
  modelAnswer?: string
  rubric?: string
  explanation?: string
  marks: number
  aiGenerated: boolean
  tutorApproved: boolean
  createdAt: string
}

export interface Assessment {
  id: string
  courseId: string
  tutorId: string
  title: string
  description: string
  instructions: string
  topic: string
  kind: AssessmentKind
  totalMarks: number
  passMark: number
  isTimed: boolean
  timeLimitMinutes?: number
  opensAt?: string
  closesAt?: string
  maxAttempts: number
  randomizeQuestions: boolean
  randomizeOptions: boolean
  allowLateSubmission: boolean
  showFeedbackAfterSubmit: boolean
  isPublished: boolean
  resultsPublished: boolean
  questionIds: string[]
  createdAt: string
}

export interface StudentAnswer {
  questionId: string
  selectedOptionId?: string
  textResponse?: string
  fileName?: string
  filePath?: string
  autoMarks?: number
  aiSuggestedMarks?: number
  aiConfidence?: number
  aiExplanation?: string
  flaggedUncertain?: boolean
  finalMarks?: number
  tutorFeedback?: string
  reviewSource?: 'deterministic' | 'ai_suggested' | 'tutor_accepted' | 'tutor_override'
}

export interface AssessmentAttempt {
  id: string
  assessmentId: string
  studentId: string
  attemptNumber: number
  status: AttemptStatus
  startedAt: string
  serverDeadlineAt?: string
  submittedAt?: string
  answers: StudentAnswer[]
  suspiciousEvents: { event: string; timestamp: string }[]
  autoScore: number
  aiSuggestedScore?: number
  finalScore?: number
  percentage?: number
  grade?: string
  tutorComments?: string
  tutorApproved: boolean
  publishedAt?: string
  verificationReference?: string
  markingHistory: {
    actorId: string
    actorName: string
    action: string
    previousScore?: number
    newScore?: number
    notes?: string
    timestamp: string
  }[]
}

export interface Certificate {
  id: string
  studentId: string
  studentName: string
  courseId: string
  courseTitle: string
  tutorId: string
  tutorName: string
  certificateNumber: string
  verificationCode: string
  kind: 'course_completion' | 'assessment_pass' | 'achievement' | 'milestone'
  isRevoked: boolean
  issuedAt: string
  revokedAt?: string
}

export interface RewardToken {
  id: string
  name: string
  icon: string
  category: 'Academic excellence' | 'Consistency' | 'Improvement' | 'Course completion' | 'Attendance' | 'Participation'
  criteria: string
  autoAward: boolean
  maxPerStudent: number
  isActive: boolean
}

export interface StudentAchievement {
  id: string
  studentId: string
  tokenId: string
  courseId?: string
  awardedBy?: string
  reason: string
  awardedAt: string
}

export interface CourseQuestion {
  id: string
  courseId: string
  lessonId?: string
  lessonTitle?: string
  studentId: string
  studentName: string
  title: string
  body: string
  attachmentName?: string
  isResolved: boolean
  isSharedWithClass: boolean
  replies: {
    id: string
    authorId: string
    authorName: string
    authorRole: AppRole
    body: string
    isPrivate: boolean
    createdAt: string
  }[]
  createdAt: string
}

export interface Announcement {
  id: string
  courseId: string
  courseTitle: string
  tutorId: string
  tutorName: string
  title: string
  body: string
  createdAt: string
}

export interface Conversation {
  id: string
  kind: 'tutor_admin' | 'student_tutor' | 'support'
  subject: string
  tutorUid?: string
  adminGroup?: boolean
  status?: 'open' | 'resolved' | 'archived'
  lastMessageAt?: string
  lastMessagePreview?: string
  participantIds: string[]
  messages: {
    id: string
    senderId: string
    senderName: string
    senderRole: AppRole
    body: string
    attachmentName?: string
    isRead?: boolean
    readAt?: string
    createdAt: string
  }[]
  createdAt: string
  updatedAt?: string
}

export interface NotificationItem {
  id: string
  userId: string
  category: string
  title: string
  body: string
  link?: string
  readAt?: string
  createdAt: string
}

export interface TutorReview {
  id: string
  tutorId: string
  studentId: string
  studentName: string
  courseId: string
  teachingQuality: number
  clarity: number
  responsiveness: number
  organization: number
  rating: number
  comment: string
  tutorReply?: string
  isHidden: boolean
  date: string
}

export interface Complaint {
  id: string
  reporterId: string
  reporterName: string
  category: 'Payment & Billing' | 'Tutor Conduct' | 'Academic Marking' | 'Safeguarding' | 'Technical'
  subject: string
  description: string
  status: ComplaintStatus
  resolutionNotes?: string
  createdAt: string
  resolvedAt?: string
}

export interface AuditLogEntry {
  id: string
  actorId: string
  actorName: string
  action: string
  entityType: string
  entityId?: string
  details?: Record<string, unknown>
  createdAt: string
}

export interface PlatformSettings {
  defaultPlatformCommissionPercent: number
  defaultTutorSharePercent: number
  payoutSchedule: 'weekly' | 'biweekly'
  minPayoutKes: number
  allowTutorSelfRegistration: boolean
  requireGuardianConsentForMinors: boolean
  maintenanceMode: boolean
  supportEmail: string
}
