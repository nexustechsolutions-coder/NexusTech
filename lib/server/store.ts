import fs from 'node:fs'
import path from 'node:path'
import { isConfiguredAdminEmail } from '@/lib/auth/admin-config'
import type {
  Announcement,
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
  PayoutBatch,
  PlatformLedgerEntry,
  PlatformSettings,
  Question,
  RefundRecord,
  RewardToken,
  StudentAchievement,
  StudentProfile,
  TutorApplication,
  TutorEarning,
  TutorProfile,
  TutorReview,
  User,
} from '@/lib/types'
import { hashPassword } from './auth'

export interface PasswordResetToken {
  token: string
  userId: string
  expiresAt: string
  used: boolean
}

export interface PlatformStore {
  storeVersion?: number
  users: User[]
  studentProfiles: StudentProfile[]
  tutorProfiles: TutorProfile[]
  tutorApplications: TutorApplication[]
  courses: Course[]
  courseResources: CourseResource[]
  commissionAgreements: CommissionAgreement[]
  paymentAgreementAcceptances: PaymentAgreementAcceptance[]
  paymentTransactions: PaymentTransaction[]
  enrollments: Enrollment[]
  tutorEarnings: TutorEarning[]
  platformLedger: PlatformLedgerEntry[]
  payoutBatches: PayoutBatch[]
  refunds: RefundRecord[]
  liveClasses: LiveClass[]
  questions: Question[]
  assessments: Assessment[]
  assessmentAttempts: AssessmentAttempt[]
  certificates: Certificate[]
  rewardTokens: RewardToken[]
  studentAchievements: StudentAchievement[]
  courseQuestions: CourseQuestion[]
  announcements: Announcement[]
  conversations: Conversation[]
  notifications: NotificationItem[]
  tutorReviews: TutorReview[]
  complaints: Complaint[]
  auditLogs: AuditLogEntry[]
  passwordResetTokens: PasswordResetToken[]
  settings: PlatformSettings
}

const LIVE_STORE_VERSION = 2
const LIVE_STATE_FILE = path.join('/tmp', 'nexus-elearning-state.json')
const TEST_STATE_FILE = path.join('/tmp', 'nexus-elearning-test-state.json')

declare global {
  var __nexusStore: PlatformStore | undefined
  var __nexusTestStoreMode: boolean | undefined
}

function getStateFilePath(): string {
  if (
    globalThis.__nexusTestStoreMode ||
    process.env.NODE_ENV === 'test' ||
    process.execArgv.some((arg) => arg.includes('--test')) ||
    process.argv.some((arg) => arg.includes('.test.'))
  ) {
    return TEST_STATE_FILE
  }
  return LIVE_STATE_FILE
}

export function createSeedStore(): PlatformStore {
  const adminId = 'user-admin-01'

  const users: User[] = [
    {
      id: adminId,
      email: 'nexustech8601@gmail.com',
      fullName: 'Platform Admin',
      roles: ['admin'],
      activeRole: 'admin',
      emailVerified: true,
      isSuspended: false,
      // Admin password is NEVER hardcoded; authenticate via Google Sign-In or ADMIN_BOOTSTRAP_PASSWORD env var.
      passwordHash: process.env.ADMIN_BOOTSTRAP_PASSWORD?.trim()
        ? hashPassword(process.env.ADMIN_BOOTSTRAP_PASSWORD.trim())
        : undefined,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ]

  const rewardTokens: RewardToken[] = [
    {
      id: 'tok-excellence',
      name: 'Academic Excellence Star',
      icon: 'Award',
      category: 'Academic excellence',
      criteria: 'Achieve 80% or higher on a published examination.',
      autoAward: true,
      maxPerStudent: 5,
      isActive: true,
    },
    {
      id: 'tok-consistency',
      name: 'Consistent Learner',
      icon: 'Flame',
      category: 'Consistency',
      criteria: 'Complete 4 or more lessons within a single course.',
      autoAward: true,
      maxPerStudent: 3,
      isActive: true,
    },
    {
      id: 'tok-attendance',
      name: 'Live Session Scholar',
      icon: 'Video',
      category: 'Attendance',
      criteria: 'Attend a live interactive classroom session on time.',
      autoAward: false,
      maxPerStudent: 10,
      isActive: true,
    },
    {
      id: 'tok-participation',
      name: 'Curious Mind',
      icon: 'MessageSquare',
      category: 'Participation',
      criteria: 'Ask thoughtful questions in course Q&A discussions.',
      autoAward: false,
      maxPerStudent: 5,
      isActive: true,
    },
  ]

  return {
    storeVersion: LIVE_STORE_VERSION,
    users,
    studentProfiles: [],
    tutorProfiles: [],
    tutorApplications: [],
    courses: [],
    courseResources: [],
    commissionAgreements: [],
    paymentAgreementAcceptances: [],
    paymentTransactions: [],
    enrollments: [],
    tutorEarnings: [],
    platformLedger: [],
    payoutBatches: [],
    refunds: [],
    liveClasses: [],
    questions: [],
    assessments: [],
    assessmentAttempts: [],
    certificates: [],
    rewardTokens,
    studentAchievements: [],
    courseQuestions: [],
    announcements: [],
    conversations: [],
    notifications: [],
    tutorReviews: [],
    complaints: [],
    auditLogs: [],
    passwordResetTokens: [],
    settings: {
      defaultPlatformCommissionPercent: 25,
      defaultTutorSharePercent: 75,
      payoutSchedule: 'weekly',
      minPayoutKes: 500,
      allowTutorSelfRegistration: true,
      requireGuardianConsentForMinors: true,
      maintenanceMode: false,
      supportEmail: 'support@nexus-elearning.example',
    },
  }
}

function isLiveStoreValid(parsed: PlatformStore): boolean {
  if (!parsed || parsed.storeVersion !== LIVE_STORE_VERSION) return false
  if (!Array.isArray(parsed.users) || !Array.isArray(parsed.courses)) return false
  if (parsed.users.some((u) => u.email.endsWith('@nexus-elearning.example'))) return false
  return true
}

function reconcileConfiguredAdminAccounts(store: PlatformStore): boolean {
  let changed = false
  for (const user of store.users) {
    if (!user.isSuspended && user.emailVerified !== false && isConfiguredAdminEmail(user.email)) {
      const nextRoles = Array.from(
        new Set([...user.roles.filter((role) => role !== 'student'), 'admin']),
      ) as User['roles']
      if (
        nextRoles.length !== user.roles.length ||
        !user.roles.includes('admin') ||
        user.activeRole === 'student'
      ) {
        user.roles = nextRoles
        if (user.activeRole === 'student' || !nextRoles.includes(user.activeRole)) {
          user.activeRole = 'admin'
        }
        changed = true
      }
    }
  }
  return changed
}

export function getStore(): PlatformStore {
  if (globalThis.__nexusStore) {
    if (reconcileConfiguredAdminAccounts(globalThis.__nexusStore)) {
      persistStore()
    }
    return globalThis.__nexusStore
  }
  try {
    const stateFile = getStateFilePath()
    if (fs.existsSync(stateFile)) {
      const raw = fs.readFileSync(stateFile, 'utf8')
      const parsed = JSON.parse(raw) as PlatformStore
      if (isLiveStoreValid(parsed)) {
        if (!Array.isArray(parsed.paymentAgreementAcceptances)) {
          parsed.paymentAgreementAcceptances = []
        }
        globalThis.__nexusStore = parsed
        if (reconcileConfiguredAdminAccounts(globalThis.__nexusStore)) {
          persistStore()
        }
        return globalThis.__nexusStore
      }
    }
  } catch {
    // Fall back to fresh live store
  }
  globalThis.__nexusStore = createSeedStore()
  persistStore()
  return globalThis.__nexusStore
}

export function persistStore(): void {
  if (!globalThis.__nexusStore) return
  try {
    fs.writeFileSync(getStateFilePath(), JSON.stringify(globalThis.__nexusStore), 'utf8')
  } catch {
    // Ignore filesystem persistence failure in restricted environments
  }
}

export function resetStoreForTests(): PlatformStore {
  globalThis.__nexusTestStoreMode = true
  globalThis.__nexusStore = createSeedStore()
  persistStore()
  return globalThis.__nexusStore
}
