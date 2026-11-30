import crypto from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { hasAnyRole } from '@/lib/server/auth'
import {
  addAuditLog,
  createCommissionAgreement,
  createWeeklyPayoutBatch,
  getAuthenticatedUser,
  processRefund,
  pushNotification,
  reviewCourseStatus,
  reviewTutorApplication,
  updatePayoutBatchStatus,
} from '@/lib/server/domain'
import { createSignedFileToken } from '@/lib/server/signed-url'
import { getStore, persistStore } from '@/lib/server/store'

const adminActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('review_application'),
    applicationId: z.string().min(1),
    status: z.enum(['under_review', 'info_required', 'approved', 'rejected']),
    reviewerNotes: z.string().max(1000).default(''),
    identityVerified: z.boolean(),
    qualificationsVerified: z.boolean(),
    safeguardingVerified: z.boolean(),
    initialPlatformPercent: z.number().min(0).max(100).optional(),
  }),
  z.object({
    action: z.literal('create_agreement'),
    tutorId: z.string().min(1),
    platformPercent: z.number().min(0).max(100),
    applicableServices: z.string().min(3),
    effectiveFrom: z.string().min(4),
  }),
  z.object({
    action: z.literal('review_course'),
    courseId: z.string().min(1),
    status: z.enum(['published', 'suspended', 'draft']),
    notes: z.string().optional(),
  }),
  z.object({
    action: z.literal('toggle_user_suspension'),
    userId: z.string().min(1),
    suspended: z.boolean(),
  }),
  z.object({
    action: z.literal('toggle_tutor_suspension'),
    tutorId: z.string().min(1),
    suspended: z.boolean(),
  }),
  z.object({
    action: z.literal('create_payout_batch'),
  }),
  z.object({
    action: z.literal('update_payout_batch'),
    batchId: z.string().min(1),
    operation: z.enum(['approve', 'reconcile', 'suspend']),
    providerReference: z.string().optional(),
  }),
  z.object({
    action: z.literal('process_refund'),
    paymentId: z.string().min(1),
    reason: z.string().min(3).max(500),
  }),
  z.object({
    action: z.literal('issue_certificate'),
    studentId: z.string().min(1),
    courseId: z.string().min(1),
    kind: z.enum(['course_completion', 'assessment_pass', 'achievement', 'milestone']),
  }),
  z.object({
    action: z.literal('revoke_certificate'),
    certificateId: z.string().min(1),
  }),
  z.object({
    action: z.literal('create_reward_token'),
    name: z.string().min(2).max(80),
    icon: z.string().min(2).max(40),
    category: z.enum([
      'Academic excellence',
      'Consistency',
      'Improvement',
      'Course completion',
      'Attendance',
      'Participation',
    ]),
    criteria: z.string().min(3).max(300),
    autoAward: z.boolean(),
    maxPerStudent: z.number().int().min(1).max(50),
  }),
  z.object({
    action: z.literal('award_token'),
    studentId: z.string().min(1),
    tokenId: z.string().min(1),
    courseId: z.string().optional(),
    reason: z.string().min(3).max(300),
  }),
  z.object({
    action: z.literal('moderate_review'),
    reviewId: z.string().min(1),
    hidden: z.boolean(),
  }),
  z.object({
    action: z.literal('resolve_complaint'),
    complaintId: z.string().min(1),
    status: z.enum(['open', 'investigating', 'resolved', 'dismissed']),
    resolutionNotes: z.string().max(1000).default(''),
  }),
  z.object({
    action: z.literal('update_settings'),
    defaultPlatformCommissionPercent: z.number().min(0).max(100),
    payoutSchedule: z.enum(['weekly', 'biweekly']),
    minPayoutKes: z.number().int().min(100),
    allowTutorSelfRegistration: z.boolean(),
    requireGuardianConsentForMinors: z.boolean(),
    maintenanceMode: z.boolean(),
  }),
  z.object({
    action: z.literal('sign_tutor_document'),
    documentId: z.string().min(1),
  }),
])

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!hasAnyRole(user, ['admin'])) {
    return NextResponse.json({ error: 'Administrator privileges required.' }, { status: 403 })
  }

  try {
    const raw = await req.json()
    const parsed = adminActionSchema.safeParse(raw)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid admin request.' },
        { status: 400 },
      )
    }

    const store = getStore()
    const admin = user!
    const data = parsed.data

    switch (data.action) {
      case 'review_application': {
        const application = reviewTutorApplication({
          applicationId: data.applicationId,
          admin,
          status: data.status,
          reviewerNotes: data.reviewerNotes,
          identityVerified: data.identityVerified,
          qualificationsVerified: data.qualificationsVerified,
          safeguardingVerified: data.safeguardingVerified,
          initialPlatformPercent: data.initialPlatformPercent,
        })
        return NextResponse.json({ application })
      }
      case 'create_agreement': {
        const agreement = createCommissionAgreement({
          tutorId: data.tutorId,
          admin,
          platformPercent: data.platformPercent,
          applicableServices: data.applicableServices,
          effectiveFrom: data.effectiveFrom,
        })
        return NextResponse.json({ agreement }, { status: 201 })
      }
      case 'review_course': {
        const course = reviewCourseStatus({
          courseId: data.courseId,
          admin,
          status: data.status,
          notes: data.notes,
        })
        return NextResponse.json({ course })
      }
      case 'toggle_user_suspension': {
        if (data.userId === admin.id) {
          return NextResponse.json({ error: 'Cannot suspend your own administrator account.' }, { status: 400 })
        }
        const target = store.users.find((u) => u.id === data.userId)
        if (!target) return NextResponse.json({ error: 'User not found.' }, { status: 404 })
        target.isSuspended = data.suspended
        addAuditLog({
          actorId: admin.id,
          actorName: admin.fullName,
          action: data.suspended ? 'SUSPEND_USER' : 'REINSTATE_USER',
          entityType: 'user',
          entityId: target.id,
        })
        persistStore()
        return NextResponse.json({ ok: true })
      }
      case 'toggle_tutor_suspension': {
        const tutor = store.tutorProfiles.find((t) => t.userId === data.tutorId)
        if (!tutor) return NextResponse.json({ error: 'Tutor not found.' }, { status: 404 })
        tutor.suspended = data.suspended
        addAuditLog({
          actorId: admin.id,
          actorName: admin.fullName,
          action: data.suspended ? 'SUSPEND_TUTOR' : 'REINSTATE_TUTOR',
          entityType: 'tutor_profile',
          entityId: tutor.userId,
        })
        persistStore()
        return NextResponse.json({ tutor })
      }
      case 'create_payout_batch': {
        const batch = createWeeklyPayoutBatch(admin)
        return NextResponse.json({ batch }, { status: 201 })
      }
      case 'update_payout_batch': {
        const batch = updatePayoutBatchStatus({
          batchId: data.batchId,
          admin,
          action: data.operation,
          providerReference: data.providerReference,
        })
        return NextResponse.json({ batch })
      }
      case 'process_refund': {
        const tx = processRefund({ paymentId: data.paymentId, admin, reason: data.reason })
        return NextResponse.json({ transaction: tx })
      }
      case 'issue_certificate': {
        const student = store.users.find((u) => u.id === data.studentId)
        const course = store.courses.find((c) => c.id === data.courseId)
        const tutor = course ? store.tutorProfiles.find((t) => t.userId === course.tutorId) : undefined
        if (!student || !course) return NextResponse.json({ error: 'Student or course not found.' }, { status: 404 })
        const cert = {
          id: `cert-${Date.now()}`,
          studentId: student.id,
          studentName: student.fullName,
          courseId: course.id,
          courseTitle: course.title,
          tutorId: course.tutorId,
          tutorName: tutor?.name || 'Nexus Faculty',
          certificateNumber: `NXL-CERT-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 89999)}`,
          verificationCode: `VRF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          kind: data.kind,
          isRevoked: false,
          issuedAt: new Date().toISOString(),
        }
        store.certificates.unshift(cert)
        pushNotification({
          userId: student.id,
          category: 'certificate',
          title: `Certificate issued for ${course.title}`,
          body: `Verification code: ${cert.verificationCode}`,
          link: '/student/certificates',
        })
        addAuditLog({
          actorId: admin.id,
          actorName: admin.fullName,
          action: 'ISSUE_CERTIFICATE',
          entityType: 'certificate',
          entityId: cert.id,
          details: { certificateNumber: cert.certificateNumber },
        })
        persistStore()
        return NextResponse.json({ certificate: cert }, { status: 201 })
      }
      case 'revoke_certificate': {
        const cert = store.certificates.find((c) => c.id === data.certificateId)
        if (!cert) return NextResponse.json({ error: 'Certificate not found.' }, { status: 404 })
        cert.isRevoked = true
        cert.revokedAt = new Date().toISOString()
        addAuditLog({
          actorId: admin.id,
          actorName: admin.fullName,
          action: 'REVOKE_CERTIFICATE',
          entityType: 'certificate',
          entityId: cert.id,
        })
        persistStore()
        return NextResponse.json({ certificate: cert })
      }
      case 'create_reward_token': {
        const token = {
          id: `tok-${Date.now()}`,
          name: data.name,
          icon: data.icon,
          category: data.category,
          criteria: data.criteria,
          autoAward: data.autoAward,
          maxPerStudent: data.maxPerStudent,
          isActive: true,
        }
        store.rewardTokens.push(token)
        persistStore()
        return NextResponse.json({ token }, { status: 201 })
      }
      case 'award_token': {
        const achievement = {
          id: `ach-${Date.now()}`,
          studentId: data.studentId,
          tokenId: data.tokenId,
          courseId: data.courseId,
          awardedBy: admin.id,
          reason: data.reason,
          awardedAt: new Date().toISOString(),
        }
        store.studentAchievements.unshift(achievement)
        pushNotification({
          userId: data.studentId,
          category: 'achievement',
          title: 'You earned a new appreciation token!',
          body: data.reason,
          link: '/student/achievements',
        })
        addAuditLog({
          actorId: admin.id,
          actorName: admin.fullName,
          action: 'AWARD_REWARD_TOKEN',
          entityType: 'student_achievement',
          entityId: achievement.id,
          details: { studentId: data.studentId, tokenId: data.tokenId },
        })
        persistStore()
        return NextResponse.json({ achievement }, { status: 201 })
      }
      case 'moderate_review': {
        const rev = store.tutorReviews.find((r) => r.id === data.reviewId)
        if (!rev) return NextResponse.json({ error: 'Review not found.' }, { status: 404 })
        rev.isHidden = data.hidden
        addAuditLog({
          actorId: admin.id,
          actorName: admin.fullName,
          action: data.hidden ? 'HIDE_REVIEW' : 'SHOW_REVIEW',
          entityType: 'tutor_review',
          entityId: rev.id,
        })
        persistStore()
        return NextResponse.json({ review: rev })
      }
      case 'resolve_complaint': {
        const cmp = store.complaints.find((c) => c.id === data.complaintId)
        if (!cmp) return NextResponse.json({ error: 'Complaint not found.' }, { status: 404 })
        cmp.status = data.status
        cmp.resolutionNotes = data.resolutionNotes
        if (data.status === 'resolved' || data.status === 'dismissed') {
          cmp.resolvedAt = new Date().toISOString()
        }
        addAuditLog({
          actorId: admin.id,
          actorName: admin.fullName,
          action: 'UPDATE_COMPLAINT',
          entityType: 'complaint',
          entityId: cmp.id,
          details: { status: data.status },
        })
        persistStore()
        return NextResponse.json({ complaint: cmp })
      }
      case 'update_settings': {
        store.settings = {
          ...store.settings,
          defaultPlatformCommissionPercent: data.defaultPlatformCommissionPercent,
          defaultTutorSharePercent: 100 - data.defaultPlatformCommissionPercent,
          payoutSchedule: data.payoutSchedule,
          minPayoutKes: data.minPayoutKes,
          allowTutorSelfRegistration: data.allowTutorSelfRegistration,
          requireGuardianConsentForMinors: data.requireGuardianConsentForMinors,
          maintenanceMode: data.maintenanceMode,
        }
        addAuditLog({
          actorId: admin.id,
          actorName: admin.fullName,
          action: 'UPDATE_PLATFORM_SETTINGS',
          entityType: 'platform_settings',
        })
        persistStore()
        return NextResponse.json({ settings: store.settings })
      }
      case 'sign_tutor_document': {
        const app = store.tutorApplications.find((a) =>
          a.documents.some((d) => d.id === data.documentId),
        )
        const docItem = app?.documents.find((d) => d.id === data.documentId)
        if (!docItem) {
          return NextResponse.json({ error: 'Verification document not found.' }, { status: 404 })
        }
        return NextResponse.json({
          token: createSignedFileToken('tutor_document', docItem.id, admin.id, 600),
          fileName: docItem.fileName,
        })
      }
    }
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Admin operation failed.' },
      { status: 400 },
    )
  }
}
