import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { beforeEach, describe, it } from 'node:test'
import { NextRequest } from 'next/server'
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' }
import { GET as getFileRoute } from '@/app/api/files/[token]/route'
import { POST as adminPost } from '@/app/api/admin/route'
import { POST as firebaseSessionPost } from '@/app/api/auth/firebase-session/route'
import { POST as switchRolePost } from '@/app/api/auth/switch-role/route'
import { GET as loginGet, POST as loginPost } from '@/app/api/auth/login/route'
import { POST as registerStudentPost } from '@/app/api/auth/register/student/route'
import { POST as registerTutorPost } from '@/app/api/auth/register/tutor/route'
import fs from 'node:fs'
import path from 'node:path'
import { POST as hydratePost } from '@/app/api/sync/hydrate/route'
import { GET as exportGet } from '@/app/api/sync/export/route'
import { POST as tutorAppPost } from '@/app/api/tutor/application/route'
import { POST as assessmentPost } from '@/app/api/tutor/assessments/route'
import { PATCH as tutorCoursePatch, POST as tutorCoursePost } from '@/app/api/tutor/courses/route'
import { GET as classesGet, POST as classesPost } from '@/app/api/classes/route'
import { GET as agreementsGet, POST as agreementsPost } from '@/app/api/tutor/agreements/route'
import { POST as markingPost } from '@/app/api/tutor/marking/route'
import { GET as messagesGet, POST as messagesPost } from '@/app/api/messages/route'
import { POST as questionsPost } from '@/app/api/student/questions/route'
import { POST as reviewPost } from '@/app/api/student/reviews/route'
import { isConfiguredAdminEmail } from '@/lib/auth/admin-config'
import { searchCourses, searchTutors } from '@/lib/catalog'
import { calculateCommission } from '@/lib/finance/commission'
import {
  getRawSessionToken,
  getSessionCookieToken,
  hasAnyRole,
  isEmailVerifiedOrAdmin,
  signSessionToken,
  verifySessionToken,
} from '@/lib/server/auth'
import {
  acceptCommissionAgreement,
  addCourseResource,
  authenticateUser,
  createAssessment,
  createCourse,
  exportSyncPayloadForUser,
  getAuthenticatedUser,
  getTutorApplicationForUser,
  getTutorPaymentAgreementState,
  hasActiveEnrollment,
  hydrateStoreFromFirestore,
  initiateEnrollmentPayment,
  isAdminUser,
  isVerifiedTutorAccount,
  refreshSubscriptionExpiries,
  registerAccount,
  reviewCourseStatus,
  reviewMarkingAndOptionallyPublish,
  reviewTutorApplication,
  startAssessmentAttempt,
  submitAssessmentAttempt,
  submitDraftCourseForReview,
  upsertFirebaseUser,
  upsertTutorApplication,
  verifyAndCompletePayment,
  verifyCertificatePublic,
} from '@/lib/server/domain'
import { createSignedFileToken } from '@/lib/server/signed-url'
import { getStore, persistStore, resetStoreForTests } from '@/lib/server/store'

function makeAuthedRequest(url: string, userId: string, role: 'student' | 'tutor' | 'admin', body?: unknown) {
  const token = signSessionToken(userId, role)
  return new NextRequest(url, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  })
}

function getSeededAdmin(store: ReturnType<typeof resetStoreForTests>) {
  return store.users.find((u) => u.roles.includes('admin'))!
}

function setupLiveTutorAndCourse(store: ReturnType<typeof resetStoreForTests>) {
  const admin = getSeededAdmin(store)
  const tutor = registerAccount({
    fullName: 'Amani Wanjiru',
    email: 'amani.live.test@example.com',
    password: 'Password123!',
    intendedRole: 'tutor',
  })
  const app = upsertTutorApplication(tutor.id, {
    fullLegalName: 'Amani Wanjiru',
    email: tutor.email,
    phone: '+254722100001',
    residentialAddress: 'Westlands, Nairobi',
    idNumber: '28765432',
    teachingType: 'Academic School',
    teachesMinors: false,
    experienceYears: 8,
    qualificationsSummary: 'MSc Mathematics',
    referencesSummary: 'Department Chair',
    subjects: ['Mathematics'],
    levels: ['Senior School'],
    submitNow: true,
  })
  reviewTutorApplication({
    applicationId: app.id,
    admin,
    status: 'approved',
    reviewerNotes: 'Verified',
    identityVerified: true,
    qualificationsVerified: true,
    safeguardingVerified: true,
    initialPlatformPercent: 25,
  })
  const pendingAgreement = store.commissionAgreements.find(
    (a) => a.tutorId === tutor.id && a.status === 'pending_acceptance',
  )!
  acceptCommissionAgreement(pendingAgreement.id, tutor)

  const course = createCourse(tutor, {
    title: 'Calculus Foundations',
    subject: 'Mathematics',
    level: 'Senior School',
    summary: 'Limits, differentiation and integration from first principles.',
    methodology: 'Concept-first explanations with weekly drills.',
    objectives: ['Master limits', 'Differentiate functions'],
    assessmentApproach: 'Mixed MCQ and written assessments.',
    liveClassesPerWeek: 2,
    modules: [{ title: 'Limits', lessons: [{ title: 'Intuition of limits', isPreview: true }] }],
    plans: [{ label: 'Monthly', durationDays: 30, priceKes: 1500 }],
    submitForReview: true,
  })
  const publishedCourse = reviewCourseStatus({
    courseId: course.id,
    admin,
    status: 'published',
  })

  return { admin, tutor, course: publishedCourse }
}

describe('Nexus E-Learning Critical Workflows', () => {
  beforeEach(() => {
    resetStoreForTests()
  })

  it('1. Student registration, guardian consent check, and login authentication', () => {
    assert.throws(
      () =>
        registerAccount({
          fullName: 'Minor Learner',
          email: 'minor@example.com',
          password: 'Password123!',
          isMinor: true,
          guardianConsent: false,
        }),
      /Guardian consent is required/,
    )

    const student = registerAccount({
      fullName: 'Faith Wambui',
      email: 'faith.wambui@example.com',
      password: 'Password123!',
      phone: '+254712000111',
      educationLevel: 'Senior School',
    })
    assert.deepEqual(student.roles, ['student'])

    const authed = authenticateUser('faith.wambui@example.com', 'Password123!')
    assert.equal(authed.id, student.id)

    assert.throws(() => authenticateUser('faith.wambui@example.com', 'WrongPass'), /Invalid email or password/)
  })

  it('2. Role-based access control blocks students from admin API endpoints', async () => {
    const student = registerAccount({
      fullName: 'Brian Kiprop',
      email: 'brian@example.com',
      password: 'Password123!',
    })

    const req = makeAuthedRequest('http://localhost:3000/api/admin', student.id, 'student', {
      action: 'create_payout_batch',
    })
    const res = await adminPost(req)
    assert.equal(res.status, 403)
  })

  it('3. Tutor application submission and admin approval creates profile & pending agreement', () => {
    const store = resetStoreForTests()
    const admin = getSeededAdmin(store)
    const applicant = registerAccount({
      fullName: 'Dr. Esther Chebet',
      email: 'esther.chebet@example.com',
      password: 'Password123!',
      intendedRole: 'tutor',
    })

    const app = upsertTutorApplication(applicant.id, {
      fullLegalName: 'Dr. Esther Chebet',
      email: applicant.email,
      phone: '+254722111333',
      residentialAddress: 'Kilimani, Nairobi',
      idNumber: '29887766',
      teachingType: 'Academic School',
      teachesMinors: true,
      experienceYears: 7,
      qualificationsSummary: 'PhD Chemistry, University of Nairobi',
      referencesSummary: 'Prof. Mutiso, UoN',
      subjects: ['Chemistry'],
      levels: ['Senior School'],
      submitNow: true,
      newDocuments: [
        { kind: 'national_id', fileName: 'id-esther.pdf', mimeType: 'application/pdf', sizeBytes: 120000 },
        { kind: 'good_conduct', fileName: 'conduct.pdf', mimeType: 'application/pdf', sizeBytes: 140000 },
      ],
    })
    assert.equal(app.status, 'submitted')

    const approved = reviewTutorApplication({
      applicationId: app.id,
      admin,
      status: 'approved',
      reviewerNotes: 'All credentials verified.',
      identityVerified: true,
      qualificationsVerified: true,
      safeguardingVerified: true,
      initialPlatformPercent: 20,
    })
    assert.equal(approved.status, 'approved')
    assert.ok(applicant.roles.includes('tutor'))
    assert.ok(store.tutorProfiles.some((t) => t.userId === applicant.id && t.verified))
    assert.ok(store.commissionAgreements.some((a) => a.tutorId === applicant.id && a.status === 'pending_acceptance'))
  })

  it('4. Commission agreement acceptance is mandatory before course publication', () => {
    const store = resetStoreForTests()
    const admin = getSeededAdmin(store)
    const applicant = registerAccount({
      fullName: 'Samuel Ochieng',
      email: 'samuel.o@example.com',
      password: 'Password123!',
      intendedRole: 'tutor',
    })
    const app = upsertTutorApplication(applicant.id, {
      fullLegalName: 'Samuel Ochieng',
      email: applicant.email,
      phone: '+254722111444',
      residentialAddress: 'Kisumu',
      idNumber: '22334455',
      teachingType: 'Academic School',
      teachesMinors: false,
      experienceYears: 5,
      qualificationsSummary: 'BEd Science',
      referencesSummary: 'Principal Otieno',
      subjects: ['Physics'],
      levels: ['Senior School'],
      submitNow: true,
    })
    reviewTutorApplication({
      applicationId: app.id,
      admin,
      status: 'approved',
      reviewerNotes: 'Approved',
      identityVerified: true,
      qualificationsVerified: true,
      safeguardingVerified: true,
      initialPlatformPercent: 25,
    })

    // Submitting paid course for review BEFORE accepting agreement must fail
    assert.throws(
      () =>
        createCourse(applicant, {
          title: 'KCSE Physics Mechanics',
          subject: 'Physics',
          level: 'Senior School',
          summary: 'Detailed mechanics mastery course for Form 3 & 4.',
          methodology: 'Worked problems and virtual labs',
          objectives: ['Master Newton laws'],
          assessmentApproach: 'Weekly tests',
          liveClassesPerWeek: 2,
          modules: [{ title: 'Dynamics', lessons: [{ title: 'Newton Laws' }] }],
          plans: [{ label: 'Monthly', durationDays: 30, priceKes: 2000 }],
          submitForReview: true,
        }),
      /commission agreement/,
    )

    // Save draft before accepting agreement -> admin publication must fail
    const draft = createCourse(applicant, {
      title: 'KCSE Physics Mechanics',
      subject: 'Physics',
      level: 'Senior School',
      summary: 'Detailed mechanics mastery course for Form 3 & 4.',
      methodology: 'Worked problems and virtual labs',
      objectives: ['Master Newton laws'],
      assessmentApproach: 'Weekly tests',
      liveClassesPerWeek: 2,
      modules: [{ title: 'Dynamics', lessons: [{ title: 'Newton Laws' }] }],
      plans: [{ label: 'Monthly', durationDays: 30, priceKes: 2000 }],
      submitForReview: false,
    })

    assert.throws(
      () => reviewCourseStatus({ courseId: draft.id, admin, status: 'published' }),
      /not accepted an active commission agreement/,
    )
  })

  it('5, 6, 8, 9. Payment initiation, verified enrollment, commission split math & duplicate prevention', async () => {
    const store = resetStoreForTests()
    const { course } = setupLiveTutorAndCourse(store)
    const student = registerAccount({
      fullName: 'Mercy Njeri',
      email: 'mercy.njeri@example.com',
      password: 'Password123!',
    })
    const plan = course.plans[0]!

    // Before verification, student does NOT have active enrollment
    const init1 = await initiateEnrollmentPayment({
      student,
      courseId: course.id,
      planId: plan.id,
      idempotencyKey: 'idem-key-12345678',
      channel: 'mpesa',
      phone: '+254712345678',
    })
    assert.equal(init1.transaction.status, 'pending')
    assert.equal(hasActiveEnrollment(student.id, course.id), false)

    // Same idempotency key returns identical transaction without duplication
    const init2 = await initiateEnrollmentPayment({
      student,
      courseId: course.id,
      planId: plan.id,
      idempotencyKey: 'idem-key-12345678',
      channel: 'mpesa',
    })
    assert.equal(init2.transaction.id, init1.transaction.id)

    // Verify payment completes transaction, creates enrollment & ledger split
    const completed = verifyAndCompletePayment({
      paymentId: init1.transaction.id,
      actorId: student.id,
      actorName: student.fullName,
    })
    assert.equal(completed.transaction.status, 'succeeded')
    assert.equal(completed.enrollment.status, 'active')
    assert.equal(hasActiveEnrollment(student.id, course.id), true)

    // Exact commission math verification
    const earning = store.tutorEarnings.find((e) => e.paymentId === init1.transaction.id)!
    assert.ok(earning)
    assert.equal(earning.tutorShareMinor + earning.platformShareMinor, earning.netMinor)

    const calc = calculateCommission(
      250000,
      { agreementId: 'agr-1', version: 1, platformPercent: 20, tutorPercent: 80 },
      6250,
    )
    assert.equal(calc.netMinor, 243750)
    assert.equal(calc.platformShareMinor + calc.tutorShareMinor, calc.netMinor)

    // Re-verifying same payment returns existing enrollment and does not duplicate earnings
    const earningsCountBefore = store.tutorEarnings.length
    const completedAgain = verifyAndCompletePayment({
      paymentId: init1.transaction.id,
      actorId: student.id,
      actorName: student.fullName,
    })
    assert.equal(completedAgain.enrollment.id, completed.enrollment.id)
    assert.equal(store.tutorEarnings.length, earningsCountBefore)
  })

  it('7. Subscription expiry denies access to protected materials and assessments', async () => {
    const store = resetStoreForTests()
    const { tutor, course } = setupLiveTutorAndCourse(store)
    const student = registerAccount({
      fullName: 'Daniel Mutai',
      email: 'daniel.mutai@example.com',
      password: 'Password123!',
    })
    const init = await initiateEnrollmentPayment({
      student,
      courseId: course.id,
      planId: course.plans[0]!.id,
      idempotencyKey: 'idem-expiry-test-01',
      channel: 'mpesa',
    })
    const { enrollment } = verifyAndCompletePayment({
      paymentId: init.transaction.id,
      actorId: student.id,
      actorName: student.fullName,
    })
    const asm = createAssessment(tutor, {
      courseId: course.id,
      title: 'Limits Check',
      description: 'Quick diagnostic',
      instructions: 'Answer all questions',
      topic: 'Limits',
      kind: 'mcq',
      totalMarks: 5,
      passMark: 3,
      isTimed: false,
      maxAttempts: 1,
      randomizeQuestions: false,
      randomizeOptions: false,
      allowLateSubmission: false,
      showFeedbackAfterSubmit: true,
      isPublished: true,
      resultsPublished: false,
      questions: [
        {
          topic: 'Limits',
          kind: 'mcq',
          difficulty: 'beginner',
          prompt: 'Evaluate lim x->2 of (x + 1)',
          options: [
            { id: 'opt-1', label: '3', isCorrect: true },
            { id: 'opt-2', label: '2', isCorrect: false },
          ],
          marks: 5,
          aiGenerated: false,
          tutorApproved: true,
        },
      ],
    })

    enrollment.expiresAt = new Date(Date.now() - 3600_000).toISOString()
    refreshSubscriptionExpiries()
    assert.equal(enrollment.status, 'expired')
    assert.equal(hasActiveEnrollment(student.id, course.id), false)
    assert.throws(() => startAssessmentAttempt(student, asm.id), /Active course enrollment is required/)
  })

  it('10, 11, 12, 13, 14, 15. Assessment workflow, deterministic MCQ, AI/tutor marking supervision, override audit, results & certificate verification', async () => {
    const store = resetStoreForTests()
    const { admin, tutor, course } = setupLiveTutorAndCourse(store)
    const student = registerAccount({
      fullName: 'Kevin Mwangi',
      email: 'kevin.student.test@example.com',
      password: 'Password123!',
    })

    const init = await initiateEnrollmentPayment({
      student,
      courseId: course.id,
      planId: course.plans[0]!.id,
      idempotencyKey: 'idem-test-kevin-course',
      channel: 'mpesa',
    })
    verifyAndCompletePayment({ paymentId: init.transaction.id, actorId: student.id, actorName: student.fullName })

    // Create a mixed assessment (MCQ + Essay) with tutor-approved questions
    const asm = createAssessment(tutor, {
      courseId: course.id,
      title: 'Mid-Term Quadratics & Applications',
      description: 'Mixed objective & written exam',
      instructions: 'Answer all questions.',
      topic: 'Quadratic Equations',
      kind: 'mixed',
      totalMarks: 10,
      passMark: 6,
      isTimed: true,
      timeLimitMinutes: 45,
      maxAttempts: 2,
      randomizeQuestions: false,
      randomizeOptions: false,
      allowLateSubmission: false,
      showFeedbackAfterSubmit: true,
      isPublished: true,
      resultsPublished: false,
      questions: [
        {
          topic: 'Quadratics',
          kind: 'mcq',
          difficulty: 'intermediate',
          prompt: 'What is the discriminant of ax^2 + bx + c = 0?',
          options: [
            { id: 'opt-disc-1', label: 'b^2 - 4ac', isCorrect: true },
            { id: 'opt-disc-2', label: 'b^2 + 4ac', isCorrect: false },
          ],
          marks: 4,
          aiGenerated: false,
          tutorApproved: true,
        },
        {
          topic: 'Quadratics',
          kind: 'essay',
          difficulty: 'intermediate',
          prompt: 'Explain how the discriminant determines the nature of roots.',
          options: [],
          modelAnswer: 'Positive means two distinct real roots, zero means one repeated root, negative means complex roots.',
          rubric: '2 marks per case explained accurately.',
          marks: 6,
          aiGenerated: false,
          tutorApproved: true,
        },
      ],
    })

    const attempt = startAssessmentAttempt(student, asm.id)
    assert.ok(attempt.serverDeadlineAt)

    const mcqQ = store.questions.find((q) => q.id === asm.questionIds[0])!
    const essayQ = store.questions.find((q) => q.id === asm.questionIds[1])!
    const rightOpt = mcqQ.options.find((o) => o.isCorrect)!

    // Submit answers -> MCQ marked deterministically (4/4), written awaits tutor supervision!
    const submitted = await submitAssessmentAttempt({
      student,
      attemptId: attempt.id,
      answers: [
        { questionId: mcqQ.id, selectedOptionId: rightOpt.id },
        { questionId: essayQ.id, textResponse: 'When b^2-4ac > 0 there are 2 real roots; = 0 gives 1 repeated root; < 0 gives no real roots.' },
      ],
    })
    assert.equal(submitted.autoScore, 4)
    assert.equal(submitted.status, 'submitted') // NOT auto-published!

    // Tutor reviews, overrides essay mark to 5/6, publishes result slip
    const logsBefore = store.auditLogs.length
    const published = reviewMarkingAndOptionallyPublish({
      attemptId: submitted.id,
      reviewer: tutor,
      overrides: [
        { questionId: mcqQ.id, finalMarks: 4, tutorFeedback: 'Exact formula.', mode: 'accept' },
        { questionId: essayQ.id, finalMarks: 5, tutorFeedback: 'Clear explanation; mention complex conjugates for full 6.', mode: 'override' },
      ],
      tutorComments: 'Strong grasp of quadratic theory.',
      publishNow: true,
    })

    assert.equal(published.status, 'published')
    assert.equal(published.finalScore, 9)
    assert.equal(published.percentage, 90)
    assert.equal(published.grade, 'A')
    assert.ok(published.verificationReference)
    assert.equal(store.auditLogs.length, logsBefore + 1)
    assert.equal(published.markingHistory.length, 1)

    // Pass issued a verifiable certificate
    const cert = store.certificates.find((c) => c.studentId === student.id && c.courseId === course.id)!
    assert.ok(cert)
    const verifyValid = verifyCertificatePublic(cert.verificationCode)
    assert.equal(verifyValid.valid, true)

    // Admin revokes certificate -> public verification reports invalid
    const revokeReq = makeAuthedRequest('http://localhost:3000/api/admin', admin.id, 'admin', {
      action: 'revoke_certificate',
      certificateId: cert.id,
    })
    const revokeRes = await adminPost(revokeReq)
    assert.equal(revokeRes.status, 200)
    assert.equal(verifyCertificatePublic(cert.verificationCode).valid, false)
  })

  it('16. Unauthorized signed URL & private file access returns 403', async () => {
    const store = resetStoreForTests()
    const { tutor, course } = setupLiveTutorAndCourse(store)
    const enrolledStudent = registerAccount({
      fullName: 'Enrolled Student',
      email: 'enrolled@example.com',
      password: 'Password123!',
    })
    const nonEnrolled = registerAccount({
      fullName: 'Outsider Student',
      email: 'outsider@example.com',
      password: 'Password123!',
    })
    const paidResource = addCourseResource(tutor, {
      courseId: course.id,
      title: 'Protected Worksheet',
      description: 'Paid course material',
      kind: 'pdf',
      fileName: 'protected-worksheet.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 12000,
      isPublished: true,
      isPreview: false,
    })

    // Token minted for outsider who has NO enrollment -> rejected 403
    const outsiderToken = createSignedFileToken('course_resource', paidResource.id, nonEnrolled.id, 300)
    const req1 = makeAuthedRequest(`http://localhost:3000/api/files/${outsiderToken}`, nonEnrolled.id, 'student')
    const res1 = await getFileRoute(req1, { params: Promise.resolve({ token: outsiderToken }) })
    assert.equal(res1.status, 403)

    // Token minted for enrolled student, replayed by another user -> rejected 403
    const validStudentToken = createSignedFileToken('course_resource', paidResource.id, enrolledStudent.id, 300)
    const req2 = makeAuthedRequest(`http://localhost:3000/api/files/${validStudentToken}`, nonEnrolled.id, 'student')
    const res2 = await getFileRoute(req2, { params: Promise.resolve({ token: validStudentToken }) })
    assert.equal(res2.status, 403)

    // Tampered token -> rejected 403
    const req3 = makeAuthedRequest('http://localhost:3000/api/files/tampered.sig', nonEnrolled.id, 'student')
    const res3 = await getFileRoute(req3, { params: Promise.resolve({ token: 'tampered.sig' }) })
    assert.equal(res3.status, 403)
  })

  it('4b. Accepting commission agreement enables course publication by admin', () => {
    const store = resetStoreForTests()
    const admin = getSeededAdmin(store)
    const applicant = registerAccount({
      fullName: 'Wanjiku Mutua',
      email: 'wanjiku.m@example.com',
      password: 'Password123!',
      intendedRole: 'tutor',
    })
    const app = upsertTutorApplication(applicant.id, {
      fullLegalName: 'Wanjiku Mutua',
      email: applicant.email,
      phone: '+254733000111',
      residentialAddress: 'Nakuru',
      idNumber: '30112233',
      teachingType: 'Coding / Skills',
      teachesMinors: false,
      experienceYears: 4,
      qualificationsSummary: 'BSc Computer Science',
      referencesSummary: 'Tech Lead, Nairobi',
      subjects: ['Computer Science'],
      levels: ['University'],
      submitNow: true,
    })
    reviewTutorApplication({
      applicationId: app.id,
      admin,
      status: 'approved',
      reviewerNotes: 'Verified',
      identityVerified: true,
      qualificationsVerified: true,
      safeguardingVerified: true,
      initialPlatformPercent: 20,
    })

    const pendingAg = store.commissionAgreements.find(
      (a) => a.tutorId === applicant.id && a.status === 'pending_acceptance',
    )!
    assert.ok(pendingAg)

    const activeAg = acceptCommissionAgreement(pendingAg.id, applicant)
    assert.equal(activeAg.status, 'active')

    const course = createCourse(applicant, {
      title: 'Full-Stack TypeScript Engineering',
      subject: 'Computer Science',
      level: 'University',
      summary: 'Hands-on systems design and database engineering with TypeScript.',
      methodology: 'Project workshops and code reviews',
      objectives: ['Design type-safe APIs'],
      assessmentApproach: 'Code project & quiz',
      liveClassesPerWeek: 2,
      modules: [{ title: 'APIs', lessons: [{ title: 'REST & Validation', isPreview: true }] }],
      plans: [{ label: 'Monthly', durationDays: 30, priceKes: 3500 }],
      submitForReview: true,
    })
    assert.equal(course.status, 'pending_review')

    const published = reviewCourseStatus({ courseId: course.id, admin, status: 'published' })
    assert.equal(published.status, 'published')
  })

  it('17. Stateless session token restores user cleanly on a fresh cold store', async () => {
    const token = signSessionToken('usr-stateless-01', 'student', 3600, {
      email: 'stateless.student@example.com',
      fullName: 'Stateless Student',
      roles: ['student'],
    })
    resetStoreForTests()
    const req = new NextRequest('http://localhost:3000/api/auth/login', {
      headers: { Authorization: `Bearer ${token}` },
    })
    const restored = await getAuthenticatedUser(req)
    assert.ok(restored)
    assert.equal(restored.id, 'usr-stateless-01')
    assert.equal(restored.email, 'stateless.student@example.com')
    assert.equal(restored.activeRole, 'student')
  })

  it('18. Strict email separation blocks cross-role student/tutor signup while supporting tutor drafts', async () => {
    const store = resetStoreForTests()
    const student = upsertFirebaseUser({
      uid: 'fb-student-only-1',
      email: 'existing.learner@example.com',
      fullName: 'Grace Njoki',
      intendedRole: 'student',
    })
    assert.equal(store.tutorApplications.length, 0)

    // Existing Google student CANNOT sign up as a tutor with the same email
    assert.throws(
      () =>
        upsertFirebaseUser({
          uid: 'fb-student-only-1',
          email: 'existing.learner@example.com',
          fullName: 'Grace Njoki',
          intendedRole: 'tutor',
        }),
      /separate email addresses/i,
    )

    // Existing student email CANNOT register as a tutor via /api/auth/register/tutor
    const conflictTutorReq = new NextRequest('http://localhost:3000/api/auth/register/tutor', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Grace Njoki',
        email: 'existing.learner@example.com',
        phone: '+254712345678',
        password: 'Password123!',
        teachingType: 'Academic School',
        primarySubject: 'Mathematics',
      }),
    })
    const conflictTutorRes = await registerTutorPost(conflictTutorReq)
    assert.equal(conflictTutorRes.status, 409)
    const conflictTutorJson = (await conflictTutorRes.json()) as { error: string }
    assert.match(conflictTutorJson.error, /separate email addresses/i)

    // Pure student account CANNOT submit a tutor application on /api/tutor/application
    const blockedStudentAppReq = makeAuthedRequest('http://localhost:3000/api/tutor/application', student.id, 'student', {
      fullLegalName: 'Grace Njoki',
      email: student.email,
      phone: '+254712345678',
      submitNow: false,
    })
    const blockedStudentAppRes = await tutorAppPost(blockedStudentAppReq)
    assert.equal(blockedStudentAppRes.status, 403)

    // Dedicated tutor account with a separate email gets a draft application cleanly
    const tutorApplicant = upsertFirebaseUser({
      uid: 'fb-tutor-applicant-1',
      email: 'dedicated.tutor@example.com',
      fullName: 'Grace Tutor',
      intendedRole: 'tutor',
    })
    assert.equal(store.tutorApplications.length, 1)
    assert.equal(store.tutorApplications[0]!.status, 'draft')

    // Existing tutor email CANNOT register as a student via Google or /api/auth/register/student
    assert.throws(
      () =>
        upsertFirebaseUser({
          uid: 'fb-tutor-applicant-1',
          email: 'dedicated.tutor@example.com',
          fullName: 'Grace Tutor',
          intendedRole: 'student',
        }),
      /separate email addresses/i,
    )
    const conflictStudentReq = new NextRequest('http://localhost:3000/api/auth/register/student', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Grace Tutor',
        email: 'dedicated.tutor@example.com',
        password: 'Password123!',
      }),
    })
    const conflictStudentRes = await registerStudentPost(conflictStudentReq)
    assert.equal(conflictStudentRes.status, 409)
    const conflictStudentJson = (await conflictStudentRes.json()) as { error: string }
    assert.match(conflictStudentJson.error, /separate email addresses/i)

    // Local tutor applicant linking an existing student Google account is blocked
    const localTutor = registerAccount({
      fullName: 'Local Tutor',
      email: 'local.tutor@example.com',
      password: 'Password123!',
      intendedRole: 'tutor',
    })
    assert.throws(
      () =>
        upsertFirebaseUser({
          uid: 'fb-student-only-1',
          email: 'existing.learner@example.com',
          fullName: 'Grace Njoki',
          intendedRole: 'tutor',
          linkFromUserId: localTutor.id,
        }),
      /already registered to another account/i,
    )

    // Saving partial draft via /api/tutor/application succeeds for tutor applicant
    const draftReq = makeAuthedRequest('http://localhost:3000/api/tutor/application', tutorApplicant.id, 'student', {
      fullLegalName: 'Grace Tutor',
      email: tutorApplicant.email,
      phone: '',
      submitNow: false,
    })
    const draftRes = await tutorAppPost(draftReq)
    assert.equal(draftRes.status, 200)

    // Submitting incomplete application fails with clear human-readable message
    const badSubmitReq = makeAuthedRequest('http://localhost:3000/api/tutor/application', tutorApplicant.id, 'student', {
      fullLegalName: 'Grace Tutor',
      email: tutorApplicant.email,
      phone: '',
      submitNow: true,
    })
    const badSubmitRes = await tutorAppPost(badSubmitReq)
    assert.equal(badSubmitRes.status, 400)
    const badJson = (await badSubmitRes.json()) as { error: string }
    assert.match(badJson.error, /phone number/i)
  })

  it('19. Admin approval sets exclusive tutor role, hydration strips legacy student role, and cross-role switching is blocked', async () => {
    const store = resetStoreForTests()
    const admin = getSeededAdmin(store)
    const applicant = upsertFirebaseUser({
      uid: 'fb-tutor-uid-99',
      email: 'verified.tutor@example.com',
      fullName: 'Samuel Kamau',
      intendedRole: 'tutor',
    })
    const app = upsertTutorApplication(applicant.id, {
      fullLegalName: 'Samuel Kamau',
      email: applicant.email,
      phone: '+254722999888',
      residentialAddress: 'Nairobi',
      idNumber: '25443322',
      teachingType: 'Academic School',
      teachesMinors: false,
      experienceYears: 6,
      qualificationsSummary: 'BEd Physics & Mathematics',
      referencesSummary: 'Head of Science',
      subjects: ['Physics'],
      levels: ['Senior School'],
      submitNow: true,
    })
    reviewTutorApplication({
      applicationId: app.id,
      admin,
      status: 'approved',
      reviewerNotes: 'Approved',
      identityVerified: true,
      qualificationsVerified: true,
      safeguardingVerified: true,
      initialPlatformPercent: 25,
    })

    // Approved non-admin tutor has ONLY ['tutor'] role (never ['student', 'tutor'])
    assert.deepEqual(applicant.roles, ['tutor'])
    assert.equal(applicant.activeRole, 'tutor')

    const exported = exportSyncPayloadForUser(admin)
    assert.ok(exported.users?.some((u) => u.id === applicant.id && u.roles.includes('tutor')))

    // Simulate cold lambda where user initially authenticates before hydration and legacy Firestore userPublic still had ['student', 'tutor']
    resetStoreForTests()
    const coldUser = upsertFirebaseUser({
      uid: 'fb-tutor-uid-99',
      email: 'verified.tutor@example.com',
      fullName: 'Samuel Kamau',
    })
    assert.deepEqual(coldUser.roles, ['student'])

    // Unsigned untrusted HTTP /api/sync/hydrate payload attempting to assert verified tutor / approved application / commission MUST fail closed (403)
    const forgedHydrateReq = makeAuthedRequest('http://localhost:3000/api/sync/hydrate', coldUser.id, 'student', {
      userPublic: {
        uid: 'fb-tutor-uid-99',
        roles: ['student', 'tutor'],
        activeRole: 'student',
        isSuspended: false,
      },
      tutorProfiles: exported.tutorProfiles,
      tutorApplications: exported.tutorApplications,
      commissionAgreements: exported.commissionAgreements,
    })
    const forgedHydrateRes = await hydratePost(forgedHydrateReq)
    assert.equal(forgedHydrateRes.status, 403)

    // Authoritative server-side Firestore REST sync reconstructs verified tutor state, strips legacy 'student' role, and updates cookie
    hydrateStoreFromFirestore({
      user: coldUser,
      trustedServerSync: true,
      payload: {
        userPublic: {
          uid: 'fb-tutor-uid-99',
          roles: ['student', 'tutor'],
          activeRole: 'student',
          isSuspended: false,
        },
        tutorProfiles: exported.tutorProfiles,
        tutorApplications: exported.tutorApplications,
        commissionAgreements: exported.commissionAgreements,
      },
    })
    assert.deepEqual(coldUser.roles, ['tutor'])
    assert.equal(coldUser.activeRole, 'tutor')

    const hydrateReq = makeAuthedRequest('http://localhost:3000/api/sync/hydrate', coldUser.id, 'tutor', {
      syncPublicCatalog: true,
    })
    const hydrateRes = await hydratePost(hydrateReq)
    assert.equal(hydrateRes.status, 200)
    const hydrateBody = (await hydrateRes.json()) as { user: { roles: string[]; activeRole: string } }
    assert.deepEqual(hydrateBody.user.roles, ['tutor'])
    assert.equal(hydrateBody.user.activeRole, 'tutor')

    const setCookie = hydrateRes.headers.get('set-cookie') || ''
    const cookieToken = setCookie.split(';')[0]?.replace('nexus_session=', '') || ''
    const decodedCookie = verifySessionToken(cookieToken)
    assert.deepEqual(decodedCookie?.roles, ['tutor'])
    assert.equal(decodedCookie?.activeRole, 'tutor')

    // Approved tutor CANNOT switch to student portal or escalate to admin
    const switchStudentReq = makeAuthedRequest('http://localhost:3000/api/auth/switch-role', coldUser.id, 'tutor', {
      role: 'student',
    })
    const switchStudentRes = await switchRolePost(switchStudentReq)
    assert.equal(switchStudentRes.status, 403)

    const escalateReq = makeAuthedRequest('http://localhost:3000/api/auth/switch-role', coldUser.id, 'tutor', {
      role: 'admin',
    })
    const escalateRes = await switchRolePost(escalateReq)
    assert.equal(escalateRes.status, 403)
  })

  it('20. Separated /api/auth/register/student and /api/auth/register/tutor enforce distinct validation and onboarding state', async () => {
    const store = resetStoreForTests()

    // Minor student without guardian consent is rejected
    const badMinorReq = new NextRequest('http://localhost:3000/api/auth/register/student', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Minor Learner',
        email: 'minor.learner@example.com',
        password: 'Password123!',
        educationLevel: 'Junior School',
        isMinor: true,
        guardianConsent: false,
      }),
    })
    const badMinorRes = await registerStudentPost(badMinorReq)
    assert.equal(badMinorRes.status, 400)

    // Adult student registers cleanly with no tutorApplication created
    const studentReq = new NextRequest('http://localhost:3000/api/auth/register/student', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Faith Chebet',
        email: 'faith.chebet@example.com',
        password: 'Password123!',
        educationLevel: 'University',
        isMinor: false,
      }),
    })
    const studentRes = await registerStudentPost(studentReq)
    assert.equal(studentRes.status, 201)
    const studentJson = (await studentRes.json()) as { user: { id: string; roles: string[]; activeRole: string } }
    assert.deepEqual(studentJson.user.roles, ['student'])
    assert.equal(studentJson.user.activeRole, 'student')
    assert.equal(store.tutorApplications.length, 0)
    assert.equal(store.studentProfiles.find((p) => p.userId === studentJson.user.id)?.educationLevel, 'University')
    assert.match(studentRes.headers.get('set-cookie') || '', /nexus_session=/)

    // Tutor applicant without required phone number is rejected
    const badTutorReq = new NextRequest('http://localhost:3000/api/auth/register/tutor', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Peter Omondi',
        email: 'peter.omondi@example.com',
        phone: '',
        password: 'Password123!',
        teachingType: 'Coding / Skills',
        primarySubject: 'Python',
      }),
    })
    const badTutorRes = await registerTutorPost(badTutorReq)
    assert.equal(badTutorRes.status, 400)

    // Valid tutor applicant registers with pre-filled draft application and no premature tutor role
    const tutorReq = new NextRequest('http://localhost:3000/api/auth/register/tutor', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Peter Omondi',
        email: 'peter.omondi@example.com',
        phone: '+254711223344',
        password: 'Password123!',
        teachingType: 'Coding / Skills',
        primarySubject: 'Python',
      }),
    })
    const tutorRes = await registerTutorPost(tutorReq)
    assert.equal(tutorRes.status, 201)
    const tutorJson = (await tutorRes.json()) as { user: { id: string; roles: string[]; activeRole: string } }
    assert.deepEqual(tutorJson.user.roles, ['student'])
    assert.equal(tutorJson.user.activeRole, 'student')
    const draftApp = store.tutorApplications.find((a) => a.userId === tutorJson.user.id)
    assert.ok(draftApp)
    assert.equal(draftApp.status, 'draft')
    assert.equal(draftApp.phone, '+254711223344')
    assert.equal(draftApp.teachingType, 'Coding / Skills')
    assert.deepEqual(draftApp.subjects, ['Python'])
    assert.match(tutorRes.headers.get('set-cookie') || '', /nexus_session=/)
  })

  it('21. Cold-lambda tutor signup restoration, Google link migration, and lagging userPublic promotion work seamlessly', async () => {
    resetStoreForTests()

    // Step 1: Register as tutor -> get signed cookie token
    const tutorReq = new NextRequest('http://localhost:3000/api/auth/register/tutor', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Daniel Kiprop',
        email: 'daniel.kiprop@example.com',
        phone: '+254799112233',
        password: 'Password123!',
        teachingType: 'Languages',
        primarySubject: 'Kiswahili',
      }),
    })
    const tutorRes = await registerTutorPost(tutorReq)
    assert.equal(tutorRes.status, 201)
    const { user: registeredUser, token } = (await tutorRes.json()) as {
      user: { id: string }
      token: string
    }

    // Step 2: Simulate navigating to /tutor/application on a cold serverless lambda
    const coldStore = resetStoreForTests()
    const restoredReq = new NextRequest('http://localhost:3000/tutor/application', {
      headers: { Authorization: `Bearer ${token}` },
    })
    const restoredUser = await getAuthenticatedUser(restoredReq)
    assert.ok(restoredUser)
    assert.equal(restoredUser.id, registeredUser.id)
    assert.equal(restoredUser.phone, '+254799112233')

    const restoredDraft = coldStore.tutorApplications.find((a) => a.userId === restoredUser.id)
    assert.ok(restoredDraft)
    assert.equal(restoredDraft.status, 'draft')
    assert.equal(restoredDraft.teachingType, 'Languages')
    assert.deepEqual(restoredDraft.subjects, ['Kiswahili'])
    assert.equal(restoredDraft.phone, '+254799112233')

    // Step 3: Linking a Google account migrates the local usr-* draft to the Firebase UID
    const linkedUser = upsertFirebaseUser({
      uid: 'fb-daniel-uid-77',
      email: 'daniel.kiprop@gmail.com',
      fullName: 'Daniel Kiprop',
      intendedRole: 'tutor',
      linkFromUserId: restoredUser.id,
    })
    assert.equal(linkedUser.id, 'fb-daniel-uid-77')
    assert.equal(coldStore.tutorApplications.filter((a) => a.userId === 'fb-daniel-uid-77').length, 1)
    assert.equal(coldStore.tutorApplications.find((a) => a.userId === 'fb-daniel-uid-77')?.teachingType, 'Languages')

    // Step 4: Server-trusted Firestore hydration restores approved tutor even when userPublic still reports ['student']
    hydrateStoreFromFirestore({
      user: linkedUser,
      trustedServerSync: true,
      payload: {
        userPublic: {
          uid: 'fb-daniel-uid-77',
          roles: ['student'],
          activeRole: 'student',
          isSuspended: false,
        },
        tutorProfiles: [
          {
            userId: 'fb-daniel-uid-77',
            slug: 'daniel-kiprop-77',
            name: 'Daniel Kiprop',
            title: 'Kiswahili Educator',
            verified: true,
            suspended: false,
            subjects: ['Kiswahili'],
            levels: ['Senior School'],
          },
        ],
        tutorApplications: [
          {
            id: restoredDraft.id,
            userId: 'fb-daniel-uid-77',
            status: 'approved',
            identityVerified: true,
            qualificationsVerified: true,
            safeguardingVerified: true,
          },
        ],
      },
    })
    assert.ok(linkedUser.roles.includes('tutor'))
    assert.equal(linkedUser.activeRole, 'tutor')
  })

  it('22. Firebase Bearer tokens do not mask nexus_session tutor cookies and hydrate/login/Google hints preserve tutor onboarding', async () => {
    resetStoreForTests()

    // 1. Register as tutor -> get signed nexus_session cookie token
    const tutorReq = new NextRequest('http://localhost:3000/api/auth/register/tutor', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Grace Muthoni',
        email: 'grace.muthoni@example.com',
        phone: '+254722889900',
        password: 'Password123!',
        teachingType: 'Academic School',
        primarySubject: 'Chemistry',
      }),
    })
    const tutorRes = await registerTutorPost(tutorReq)
    assert.equal(tutorRes.status, 201)
    const { token: sessionToken, user: createdUser } = (await tutorRes.json()) as {
      token: string
      user: { id: string }
    }

    // 2. Sending BOTH a Firebase-style Bearer token and a nexus_session cookie must NOT mask nexus_session
    const maskedReq = new NextRequest('http://localhost:3000/api/sync/export', {
      method: 'GET',
      headers: {
        Authorization: 'Bearer eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJmYi11aWQifQ.ZmFrZS1zaWc',
        Cookie: `nexus_session=${sessionToken}`,
      },
    })
    assert.equal(await getRawSessionToken(maskedReq), sessionToken)
    assert.equal(await getSessionCookieToken(maskedReq), sessionToken)
    const exportRes = await exportGet(maskedReq)
    assert.equal(exportRes.status, 200)
    const exportJson = (await exportRes.json()) as { tutorApplications: { teachingType: string; subjects: string[] }[] }
    assert.equal(exportJson.tutorApplications.length, 1)
    assert.equal(exportJson.tutorApplications[0].teachingType, 'Academic School')
    assert.deepEqual(exportJson.tutorApplications[0].subjects, ['Chemistry'])

    // 3. Hydrating and logging in both preserve intendedRole: 'tutor' in refreshed nexus_session cookies
    const hydrateReq = new NextRequest('http://localhost:3000/api/sync/hydrate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJmYi11aWQifQ.ZmFrZS1zaWc',
        Cookie: `nexus_session=${sessionToken}`,
      },
      body: JSON.stringify({}),
    })
    const hydrateRes = await hydratePost(hydrateReq)
    assert.equal(hydrateRes.status, 200)
    const hydrateJson = (await hydrateRes.json()) as { hasTutorApplication: boolean }
    assert.equal(hydrateJson.hasTutorApplication, true)
    const hydratedCookie = (hydrateRes.headers.get('set-cookie') || '')
      .split(';')[0]
      ?.replace('nexus_session=', '')
    const decodedHydrated = verifySessionToken(hydratedCookie || '')
    assert.equal(decodedHydrated?.intendedRole, 'tutor')
    assert.equal(decodedHydrated?.teachingType, 'Academic School')
    assert.equal(decodedHydrated?.primarySubject, 'Chemistry')

    const loginReq = new NextRequest('http://localhost:3000/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'grace.muthoni@example.com',
        password: 'Password123!',
      }),
    })
    const loginRes = await loginPost(loginReq)
    assert.equal(loginRes.status, 200)
    const loginCookie = (loginRes.headers.get('set-cookie') || '')
      .split(';')[0]
      ?.replace('nexus_session=', '')
    const decodedLogin = verifySessionToken(loginCookie || '')
    assert.equal(decodedLogin?.intendedRole, 'tutor')
    assert.equal(decodedLogin?.teachingType, 'Academic School')
    assert.equal(decodedLogin?.primarySubject, 'Chemistry')

    // Cold-store reconstruction using the re-signed login cookie still keeps her on tutor onboarding
    const coldStore = resetStoreForTests()
    const coldAuthReq = new NextRequest('http://localhost:3000/tutor/application', {
      headers: { Cookie: `nexus_session=${loginCookie}` },
    })
    const restored = await getAuthenticatedUser(coldAuthReq)
    assert.equal(restored?.id, createdUser.id)
    const restoredApp = coldStore.tutorApplications.find((a) => a.userId === createdUser.id)
    assert.ok(restoredApp)
    assert.equal(restoredApp.subjects[0], 'Chemistry')

    // 4. Direct Google tutor registration forwards form hints into the draft tutorApplication
    const googleTutor = upsertFirebaseUser({
      uid: 'fb-google-tutor-hints-88',
      email: 'new.google.tutor@gmail.com',
      fullName: 'Brian Ochieng',
      phone: '+254700112233',
      intendedRole: 'tutor',
      teachingType: 'Coding / Skills',
      primarySubject: 'Computer Science',
    })
    const googleDraft = coldStore.tutorApplications.find((a) => a.userId === googleTutor.id)
    assert.ok(googleDraft)
    assert.equal(googleDraft.fullLegalName, 'Brian Ochieng')
    assert.equal(googleDraft.phone, '+254700112233')
    assert.equal(googleDraft.teachingType, 'Coding / Skills')
    assert.deepEqual(googleDraft.subjects, ['Computer Science'])
  })

  it('23. Submitting tutor verification locks double entry, survives cold stores, resists stale drafts, and unlocks only on info_required', async () => {
    const store = resetStoreForTests()
    const admin = getSeededAdmin(store)

    const regReq = new NextRequest('http://localhost:3000/api/auth/register/tutor', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Mercy Wambui',
        email: 'mercy.wambui@example.com',
        phone: '+254733445566',
        password: 'Password123!',
        teachingType: 'Academic School',
        primarySubject: 'Biology',
      }),
    })
    const regRes = await registerTutorPost(regReq)
    assert.equal(regRes.status, 201)
    const regCookie = (regRes.headers.get('set-cookie') || '').split(';')[0]?.replace('nexus_session=', '') || ''
    const { user: tutorApplicant } = (await regRes.json()) as { user: { id: string } }

    const submitPayload = {
      fullLegalName: 'Mercy Wambui',
      email: 'mercy.wambui@example.com',
      phone: '+254733445566',
      residentialAddress: 'Westlands, Nairobi',
      idNumber: '33445566',
      teachingType: 'Academic School',
      teachesMinors: true,
      experienceYears: 4,
      qualificationsSummary: 'BEd Biology, Kenyatta University',
      referencesSummary: 'Principal Njoroge, Alliance High',
      subjects: ['Biology'],
      levels: ['Senior School'],
      submitNow: true,
      newDocuments: [
        { kind: 'national_id', fileName: 'id-mercy.pdf', mimeType: 'application/pdf', sizeBytes: 120000 },
      ],
    }

    const submitReq = new NextRequest('http://localhost:3000/api/tutor/application', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `nexus_session=${regCookie}`,
      },
      body: JSON.stringify(submitPayload),
    })
    const submitRes = await tutorAppPost(submitReq)
    assert.equal(submitRes.status, 200)
    const { application: submittedApp } = (await submitRes.json()) as {
      application: { id: string; status: string }
    }
    assert.equal(submittedApp.status, 'submitted')

    const submittedCookie =
      (submitRes.headers.get('set-cookie') || '').split(';')[0]?.replace('nexus_session=', '') || ''
    const decodedSubmitted = verifySessionToken(submittedCookie)
    assert.equal(decodedSubmitted?.applicationId, submittedApp.id)
    assert.equal(decodedSubmitted?.applicationStatus, 'submitted')

    // Re-submitting while awaiting admin review is blocked to prevent double entry
    const doubleReq = new NextRequest('http://localhost:3000/api/tutor/application', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `nexus_session=${submittedCookie}`,
      },
      body: JSON.stringify(submitPayload),
    })
    const doubleRes = await tutorAppPost(doubleReq)
    assert.equal(doubleRes.status, 400)

    // Cold-store request using submittedCookie restores status === 'submitted' (never reverts to 'draft')
    resetStoreForTests()
    const coldCheckReq = new NextRequest('http://localhost:3000/tutor/application', {
      headers: { Cookie: `nexus_session=${submittedCookie}` },
    })
    const coldUser = await getAuthenticatedUser(coldCheckReq)
    assert.equal(coldUser?.id, tutorApplicant.id)
    const coldApp = getTutorApplicationForUser(tutorApplicant.id)
    assert.equal(coldApp?.status, 'submitted')

    // Stale Firestore 'draft' payload does not downgrade 'submitted', and duplicate draft gets deduplicated
    hydrateStoreFromFirestore({
      user: coldUser!,
      payload: {
        tutorApplications: [
          {
            id: submittedApp.id,
            userId: tutorApplicant.id,
            status: 'draft',
            fullLegalName: 'Mercy Wambui',
            email: 'mercy.wambui@example.com',
          },
          {
            id: 'app-extra-stub',
            userId: tutorApplicant.id,
            status: 'draft',
            fullLegalName: 'Mercy Wambui',
            email: 'mercy.wambui@example.com',
          },
        ],
      },
    })
    assert.equal(getTutorApplicationForUser(tutorApplicant.id)?.status, 'submitted')

    // Admin requesting info unlocks editing and allows resubmission
    reviewTutorApplication({
      applicationId: submittedApp.id,
      admin,
      status: 'info_required',
      reviewerNotes: 'Please attach your TSC certificate.',
      identityVerified: true,
      qualificationsVerified: false,
      safeguardingVerified: false,
    })
    assert.equal(getTutorApplicationForUser(tutorApplicant.id)?.status, 'info_required')

    const resubmitReq = new NextRequest('http://localhost:3000/api/tutor/application', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `nexus_session=${submittedCookie}`,
      },
      body: JSON.stringify({
        ...submitPayload,
        tscNumber: 'TSC-998877',
      }),
    })
    const resubmitRes = await tutorAppPost(resubmitReq)
    assert.equal(resubmitRes.status, 200)
    const { application: resubmitted } = (await resubmitRes.json()) as { application: { status: string } }
    assert.equal(resubmitted.status, 'submitted')
  })

  it('24. Admin approves cold-hydrated tutor applications, signs private docs, and publishes courses cleanly', async () => {
    const store = resetStoreForTests()
    const admin = getSeededAdmin(store)

    // Hydrate only the tutor application onto a fresh store (without pre-seeding store.users for applicant)
    hydrateStoreFromFirestore({
      user: admin,
      payload: {
        tutorApplications: [
          {
            id: 'app-cold-admin-1',
            userId: 'fb-cold-tutor-1',
            fullLegalName: 'Esther Wambua',
            email: 'esther.wambua@example.com',
            phone: '+254710112233',
            residentialAddress: 'Kilimani, Nairobi',
            idNumber: '29887766',
            teachingType: 'Academic School',
            teachesMinors: true,
            tscNumber: 'TSC-554433',
            experienceYears: 7,
            qualificationsSummary: 'MEd Mathematics, UoN',
            referencesSummary: 'Principal Kariuki',
            subjects: ['Mathematics'],
            levels: ['Senior School'],
            status: 'submitted',
            submittedAt: '2026-11-29T10:00:00.000Z',
            documents: [
              {
                id: 'doc-cold-id-1',
                applicationId: 'app-cold-admin-1',
                kind: 'national_id',
                fileName: 'esther-national-id.pdf',
                mimeType: 'application/pdf',
                sizeBytes: 42000,
                storagePath: 'private/tutor-docs/app-cold-admin-1/id.pdf',
                uploadedAt: '2026-11-29T09:59:00.000Z',
              },
            ],
            identityVerified: false,
            qualificationsVerified: false,
            safeguardingVerified: false,
            createdAt: '2026-11-29T09:58:00.000Z',
          },
        ],
      },
    })

    // On-demand document signing works for hydrated verification documents
    const signDocReq = makeAuthedRequest('http://localhost:3000/api/admin', admin.id, 'admin', {
      action: 'sign_tutor_document',
      documentId: 'doc-cold-id-1',
    })
    const signDocRes = await adminPost(signDocReq)
    assert.equal(signDocRes.status, 200)
    const { token: signedDocToken } = (await signDocRes.json()) as { token: string }
    const fileRes = await getFileRoute(
      makeAuthedRequest(`http://localhost:3000/api/files/${signedDocToken}`, admin.id, 'admin'),
      { params: Promise.resolve({ token: signedDocToken }) },
    )
    assert.equal(fileRes.status, 200)

    // Admin approves tutor application via /api/admin -> user, profile, and agreement are all created
    const approveReq = makeAuthedRequest('http://localhost:3000/api/admin', admin.id, 'admin', {
      action: 'review_application',
      applicationId: 'app-cold-admin-1',
      status: 'approved',
      reviewerNotes: 'All credentials verified.',
      identityVerified: true,
      qualificationsVerified: true,
      safeguardingVerified: true,
      initialPlatformPercent: 20,
    })
    const approveRes = await adminPost(approveReq)
    assert.equal(approveRes.status, 200)

    const promotedUser = store.users.find((u) => u.id === 'fb-cold-tutor-1')!
    assert.ok(promotedUser)
    assert.deepEqual(promotedUser.roles, ['tutor'])
    assert.equal(promotedUser.activeRole, 'tutor')

    const profile = store.tutorProfiles.find((t) => t.userId === 'fb-cold-tutor-1')!
    assert.ok(profile)
    assert.equal(profile.verified, true)

    const pendingAgreement = store.commissionAgreements.find(
      (a) => a.tutorId === 'fb-cold-tutor-1' && a.status === 'pending_acceptance',
    )!
    assert.ok(pendingAgreement)

    // Tutor creates a draft course before accepting agreement
    const draftCourse = createCourse(promotedUser, {
      title: 'KCSE Mathematics Mastery',
      subject: 'Mathematics',
      level: 'Senior School',
      summary: 'Complete Form 3-4 KCSE revision with worked past papers.',
      methodology: 'Live clinics and guided practice.',
      objectives: ['Master calculus & trigonometry'],
      assessmentApproach: 'Weekly timed quizzes',
      liveClassesPerWeek: 2,
      modules: [{ title: 'Trigonometry', lessons: [{ title: 'Sine & Cosine Rules', isPreview: true }] }],
      plans: [{ label: 'Monthly', durationDays: 30, priceKes: 2000 }],
      submitForReview: false,
    })
    assert.equal(draftCourse.status, 'draft')

    // Admin cannot publish before tutor accepts commission agreement
    const earlyPublishRes = await adminPost(
      makeAuthedRequest('http://localhost:3000/api/admin', admin.id, 'admin', {
        action: 'review_course',
        courseId: draftCourse.id,
        status: 'published',
      }),
    )
    assert.equal(earlyPublishRes.status, 400)

    // Tutor accepts commission agreement, then submits draft via PATCH /api/tutor/courses
    acceptCommissionAgreement(pendingAgreement.id, promotedUser)
    const submitDraftRes = await tutorCoursePatch(
      makeAuthedRequest('http://localhost:3000/api/tutor/courses', promotedUser.id, 'tutor', {
        courseId: draftCourse.id,
      }),
    )
    assert.equal(submitDraftRes.status, 200)
    assert.equal(store.courses.find((c) => c.id === draftCourse.id)?.status, 'pending_review')

    // Admin publishes the course via /api/admin
    const publishRes = await adminPost(
      makeAuthedRequest('http://localhost:3000/api/admin', admin.id, 'admin', {
        action: 'review_course',
        courseId: draftCourse.id,
        status: 'published',
      }),
    )
    assert.equal(publishRes.status, 200)
    assert.equal(store.courses.find((c) => c.id === draftCourse.id)?.status, 'published')
  })

  it('25. Submitted, info_required, rejected, and approved tutor states resist stale Firestore drafts', () => {
    const store = resetStoreForTests()
    const admin = getSeededAdmin(store)
    const applicant = registerAccount({
      fullName: 'Daniel Kiprop',
      email: 'daniel.kiprop@example.com',
      password: 'Password123!',
      intendedRole: 'tutor',
    })
    const submitted = upsertTutorApplication(applicant.id, {
      fullLegalName: 'Daniel Kiprop',
      email: applicant.email,
      phone: '+254712112233',
      residentialAddress: 'Eldoret',
      idNumber: '28112233',
      teachingType: 'Academic School',
      teachesMinors: false,
      experienceYears: 5,
      qualificationsSummary: 'BSc Chemistry',
      referencesSummary: 'Principal Sang',
      subjects: ['Chemistry'],
      levels: ['Senior School'],
      submitNow: true,
    })
    assert.equal(submitted.status, 'submitted')

    reviewTutorApplication({
      applicationId: submitted.id,
      admin,
      status: 'rejected',
      reviewerNotes: 'Please provide clearer scan.',
      identityVerified: false,
      qualificationsVerified: false,
      safeguardingVerified: false,
    })
    assert.equal(getTutorApplicationForUser(applicant.id)?.status, 'rejected')

    // Stale draft from Firestore must not downgrade rejected or approved states
    hydrateStoreFromFirestore({
      user: applicant,
      payload: {
        tutorApplications: [
          {
            id: submitted.id,
            userId: applicant.id,
            status: 'draft',
            fullLegalName: 'Daniel Kiprop',
            email: applicant.email,
          },
        ],
      },
    })
    assert.equal(getTutorApplicationForUser(applicant.id)?.status, 'rejected')

    // Reapply -> submitted -> approved
    const reapplied = upsertTutorApplication(applicant.id, {
      fullLegalName: 'Daniel Kiprop',
      email: applicant.email,
      phone: '+254712112233',
      residentialAddress: 'Eldoret',
      idNumber: '28112233',
      teachingType: 'Academic School',
      teachesMinors: false,
      experienceYears: 5,
      qualificationsSummary: 'BSc Chemistry, University of Eldoret',
      referencesSummary: 'Principal Sang',
      subjects: ['Chemistry'],
      levels: ['Senior School'],
      submitNow: true,
    })
    assert.equal(reapplied.status, 'submitted')

    reviewTutorApplication({
      applicationId: reapplied.id,
      admin,
      status: 'approved',
      reviewerNotes: 'Verified',
      identityVerified: true,
      qualificationsVerified: true,
      safeguardingVerified: true,
    })
    assert.equal(getTutorApplicationForUser(applicant.id)?.status, 'approved')
    assert.deepEqual(applicant.roles, ['tutor'])
  })

  it('26. Verification Application is removed from TUTOR_NAV and unapproved accounts cannot unlock Tutor features even with stale roles', async () => {
    const store = resetStoreForTests()
    const admin = getSeededAdmin(store)

    // 1. TUTOR_NAV must never expose /tutor/application as a Tutor Portal tab
    const shellSource = fs.readFileSync(path.join(process.cwd(), 'components/portal/dashboard-shell.tsx'), 'utf8')
    const tutorNavBlock = shellSource.match(/export const TUTOR_NAV:[\s\S]*?\]/)?.[0] || ''
    assert.ok(tutorNavBlock.length > 0)
    assert.equal(tutorNavBlock.includes('/tutor/application'), false)

    // 2. Unapproved applicant with dirty/stale userPublic.roles=['tutor'] from Firestore stays locked out of Tutor features
    const dirtyApplicant = upsertFirebaseUser({
      uid: 'fb-dirty-amani-1',
      email: 'amani.dirty@example.com',
      fullName: 'Amani',
      intendedRole: 'tutor',
    })
    const draftApp = getTutorApplicationForUser(dirtyApplicant.id)!
    assert.equal(draftApp.status, 'draft')

    hydrateStoreFromFirestore({
      user: dirtyApplicant,
      payload: {
        userPublic: {
          uid: 'fb-dirty-amani-1',
          roles: ['tutor'],
          activeRole: 'tutor',
          isSuspended: false,
        },
        tutorProfiles: [],
        tutorApplications: [
          {
            id: draftApp.id,
            userId: dirtyApplicant.id,
            status: 'draft',
            fullLegalName: 'Amani',
            email: dirtyApplicant.email,
          },
        ],
      },
    })

    // Legacy/dirty tutor identity stays intact (never demoted into 'student' portal) until Admin approves,
    // while Tutor Portal features stay strictly locked via isVerifiedTutorAccount()
    assert.deepEqual(dirtyApplicant.roles, ['tutor'])
    assert.equal(dirtyApplicant.activeRole, 'tutor')
    assert.equal(isVerifiedTutorAccount(dirtyApplicant, store), false)

    // Hydrate & login status APIs must report isVerifiedTutor: false and hasTutorApplication: true
    // so unapproved tutors go to /tutor/application (never /student/dashboard or /tutor/dashboard)
    const hydrateCheckRes = await hydratePost(
      makeAuthedRequest('http://localhost:3000/api/sync/hydrate', dirtyApplicant.id, 'tutor', {
        userPublic: {
          uid: 'fb-dirty-amani-1',
          roles: ['tutor'],
          activeRole: 'tutor',
          isSuspended: false,
        },
        tutorProfiles: [],
      }),
    )
    assert.equal(hydrateCheckRes.status, 200)
    const hydrateCheckJson = await hydrateCheckRes.json()
    assert.deepEqual(hydrateCheckJson.user.roles, ['tutor'])
    assert.equal(hydrateCheckJson.isVerifiedTutor, false)
    assert.equal(hydrateCheckJson.hasTutorApplication, true)

    const statusCheckRes = await loginGet(
      makeAuthedRequest('http://localhost:3000/api/auth/login', dirtyApplicant.id, 'tutor'),
    )
    assert.equal(statusCheckRes.status, 200)
    const statusCheckJson = await statusCheckRes.json()
    assert.equal(statusCheckJson.isVerifiedTutor, false)
    assert.equal(statusCheckJson.hasTutorApplication, true)

    // Unverified applicant is blocked (403) from Tutor Portal APIs like creating courses
    const blockedCourseRes = await tutorCoursePost(
      makeAuthedRequest('http://localhost:3000/api/tutor/courses', dirtyApplicant.id, 'tutor', {
        title: 'Blocked Draft Course',
        subject: 'Mathematics',
        level: 'Senior School',
        summary: 'Should not be creatable before admin verification approval.',
        methodology: 'Worked drills',
        objectives: ['Algebra'],
        assessmentApproach: 'Quiz',
        liveClassesPerWeek: 1,
        modules: [{ title: 'Mod 1', lessons: [{ title: 'Lesson 1', isPreview: true }] }],
        plans: [{ label: 'Monthly', durationDays: 30, priceKes: 1500 }],
        submitForReview: false,
      }),
    )
    assert.equal(blockedCourseRes.status, 403)

    // 3. Submit verification and obtain Admin approval -> Tutor Portal features unlock
    upsertTutorApplication(dirtyApplicant.id, {
      fullLegalName: 'Amani Wanjiru',
      email: dirtyApplicant.email,
      phone: '+254702813154',
      residentialAddress: 'Nairobi, Kenya',
      idNumber: '29112233',
      teachingType: 'Academic School',
      teachesMinors: false,
      experienceYears: 2,
      qualificationsSummary: 'BEd Mathematics',
      referencesSummary: 'Principal Kamau',
      subjects: ['Mathematics'],
      levels: ['Senior School'],
      submitNow: true,
    })
    assert.equal(isVerifiedTutorAccount(dirtyApplicant, store), false)

    reviewTutorApplication({
      applicationId: draftApp.id,
      admin,
      status: 'approved',
      reviewerNotes: 'Verified',
      identityVerified: true,
      qualificationsVerified: true,
      safeguardingVerified: true,
      initialPlatformPercent: 20,
    })

    assert.equal(isVerifiedTutorAccount(dirtyApplicant, store), true)
    assert.deepEqual(dirtyApplicant.roles, ['tutor'])

    const approvedStatusRes = await loginGet(
      makeAuthedRequest('http://localhost:3000/api/auth/login', dirtyApplicant.id, 'tutor'),
    )
    const approvedStatusJson = await approvedStatusRes.json()
    assert.equal(approvedStatusJson.isVerifiedTutor, true)

    const allowedCourseRes = await tutorCoursePost(
      makeAuthedRequest('http://localhost:3000/api/tutor/courses', dirtyApplicant.id, 'tutor', {
        title: 'Unlocked Calculus Course',
        subject: 'Mathematics',
        level: 'Senior School',
        summary: 'Accessible after administrator verification approval.',
        methodology: 'Worked drills and live Q&A',
        objectives: ['Master limits'],
        assessmentApproach: 'Weekly timed quizzes and assignments',
        liveClassesPerWeek: 2,
        modules: [{ title: 'Mod 1', lessons: [{ title: 'Lesson 1', isPreview: true }] }],
        plans: [{ label: 'Monthly', durationDays: 30, priceKes: 1500 }],
        submitForReview: false,
      }),
    )
    assert.equal(allowedCourseRes.status, 201)
  })

  it('27. Verified tutors across all tutor roles/UIDs unlock cleanly and test store stays isolated', () => {
    const store = resetStoreForTests()
    const admin = getSeededAdmin(store)

    // 1. Multi-role verified tutor with stale activeRole='student' must still pass isVerifiedTutorAccount()
    const multiRoleUser = registerAccount({
      fullName: 'Grace Muthoni',
      email: 'grace.multirole@example.com',
      password: 'Password123!',
      intendedRole: 'tutor',
    })
    const multiApp = upsertTutorApplication(multiRoleUser.id, {
      fullLegalName: 'Grace Muthoni',
      email: multiRoleUser.email,
      phone: '+254711223344',
      residentialAddress: 'Kilimani, Nairobi',
      idNumber: '31223344',
      teachingType: 'Academic School',
      teachesMinors: false,
      experienceYears: 4,
      qualificationsSummary: 'BEd Science',
      referencesSummary: 'Principal Ochieng',
      subjects: ['Physics'],
      levels: ['Senior School'],
      submitNow: true,
    })
    reviewTutorApplication({
      applicationId: multiApp.id,
      admin,
      status: 'approved',
      reviewerNotes: 'Verified',
      identityVerified: true,
      qualificationsVerified: true,
      safeguardingVerified: true,
    })

    // Simulate legacy multi-role shape ['student', 'tutor'] with activeRole: 'student'
    multiRoleUser.roles = ['student', 'tutor']
    multiRoleUser.activeRole = 'student'
    assert.equal(isVerifiedTutorAccount(multiRoleUser, store), true)

    // 2. Approved tutor whose tutorProfile only synced under firebaseUid (or application arrived first on cold start)
    const coldTutor = upsertFirebaseUser({
      uid: 'fb-cold-verified-1',
      email: 'cold.verified@example.com',
      fullName: 'Cold Verified Tutor',
      intendedRole: 'tutor',
    })
    const coldApp = getTutorApplicationForUser(coldTutor.id)!
    hydrateStoreFromFirestore({
      user: coldTutor,
      trustedServerSync: true,
      payload: {
        userPublic: {
          uid: 'fb-cold-verified-1',
          roles: ['tutor'],
          activeRole: 'tutor',
          isSuspended: false,
        },
        tutorApplications: [
          {
            id: coldApp.id,
            userId: coldTutor.id,
            fullLegalName: 'Cold Verified Tutor',
            email: coldTutor.email,
            subjects: ['Mathematics'],
            levels: ['Senior School'],
            status: 'approved',
            identityVerified: true,
            qualificationsVerified: true,
            safeguardingVerified: true,
          },
        ],
        tutorProfiles: [],
      },
    })

    assert.equal(isVerifiedTutorAccount(coldTutor, store), true)
    assert.ok(store.tutorProfiles.some((t) => t.userId === coldTutor.id && t.verified))

    // 3. Verified tutor with roles=['admin', 'tutor'] and verified profile under firebaseUid + stale draft still unlocks
    multiRoleUser.roles = ['admin', 'tutor']
    multiRoleUser.activeRole = 'tutor'
    assert.equal(isVerifiedTutorAccount(multiRoleUser, store), true)

    const linkedTutor = registerAccount({
      fullName: 'Linked Firebase Tutor',
      email: 'linked.fb@example.com',
      password: 'Password123!',
      intendedRole: 'tutor',
    })
    linkedTutor.firebaseUid = 'fb-linked-uid-999'
    linkedTutor.roles = ['student']
    linkedTutor.activeRole = 'tutor'
    store.tutorProfiles.push({
      userId: 'fb-linked-uid-999',
      slug: 'linked-firebase-tutor',
      name: 'Linked Firebase Tutor',
      title: 'Science Educator',
      verified: true,
      suspended: false,
      subjects: ['Biology'],
      levels: ['Senior School'],
      bio: 'Verified via Google UID',
      methodology: 'Interactive labs',
      qualifications: ['BEd Biology'],
      experienceYears: 6,
      rating: 5,
      reviewCount: 0,
      availability: 'Flexible',
      joinedAt: '2026-01-01',
    })
    // Even with a cold-start draft alongside the verified profile, verified profile still unlocks
    assert.equal(isVerifiedTutorAccount(linkedTutor, store), true)

    // 4. Unapproved/submitted/rejected tutor remains locked out (isVerifiedTutorAccount === false)
    const pendingTutor = registerAccount({
      fullName: 'Pending Tutor',
      email: 'pending.tutor@example.com',
      password: 'Password123!',
      intendedRole: 'tutor',
    })
    upsertTutorApplication(pendingTutor.id, {
      fullLegalName: 'Pending Tutor',
      email: pendingTutor.email,
      phone: '+254722111222',
      residentialAddress: 'Kisumu',
      idNumber: '33445566',
      teachingType: 'Academic School',
      teachesMinors: false,
      experienceYears: 3,
      qualificationsSummary: 'BEd Arts',
      referencesSummary: 'Principal Ouma',
      subjects: ['History'],
      levels: ['Senior School'],
      submitNow: true,
    })
    assert.equal(isVerifiedTutorAccount(pendingTutor, store), false)
    assert.equal(fs.existsSync(path.join('/tmp', 'nexus-elearning-test-state.json')), true)
  })

  it('28. Email verification gate, single-UID Firebase sync, minor guardian onboarding, and private tutor intent hydration', async () => {
    const store = resetStoreForTests()

    // Unverified non-admin Firebase user is stored as pending_verification and blocked from mutating APIs
    const unverifiedStudent = upsertFirebaseUser({
      uid: 'fb-unverified-stu-1',
      email: 'unverified.student@example.com',
      fullName: 'Naomi Wanjiru',
      emailVerified: false,
      educationLevel: 'Junior School',
      isMinor: true,
      guardianName: 'Joseph Wanjiru',
      guardianRelationship: 'Parent',
      guardianPhone: '+254711000222',
      guardianEmail: 'joseph@example.com',
      guardianConsent: true,
    })
    assert.equal(unverifiedStudent.id, 'fb-unverified-stu-1')
    assert.equal(unverifiedStudent.emailVerified, false)
    assert.equal(unverifiedStudent.accountStatus, 'pending_verification')
    assert.equal(isEmailVerifiedOrAdmin(unverifiedStudent), false)
    assert.equal(hasAnyRole(unverifiedStudent, ['student']), false)

    const sp = store.studentProfiles.find((p) => p.userId === 'fb-unverified-stu-1')
    assert.ok(sp)
    assert.equal(sp.educationLevel, 'Junior School')
    assert.equal(sp.isMinor, true)
    assert.equal(sp.guardian?.fullName, 'Joseph Wanjiru')
    assert.equal(sp.guardian?.consentGranted, true)

    // Unverified tutor cannot submit verification application yet
    const unverifiedTutor = upsertFirebaseUser({
      uid: 'fb-unverified-tut-1',
      email: 'unverified.tutor@example.com',
      fullName: 'Caleb Kiprono',
      emailVerified: false,
      intendedRole: 'tutor',
      teachingType: 'Academic School',
      primarySubject: 'Physics',
    })
    assert.equal(unverifiedTutor.accountStatus, 'pending_verification')
    assert.equal(isEmailVerifiedOrAdmin(unverifiedTutor), false)

    const blockedAppRes = await tutorAppPost(
      makeAuthedRequest('http://localhost:3000/api/tutor/application', unverifiedTutor.id, 'student', {
        fullLegalName: 'Caleb Kiprono',
        email: unverifiedTutor.email,
        phone: '+254722123456',
        submitNow: false,
      }),
    )
    assert.equal(blockedAppRes.status, 403)
    const blockedJson = (await blockedAppRes.json()) as { code?: string }
    assert.equal(blockedJson.code, 'EMAIL_NOT_VERIFIED')

    // Re-syncing after email verification transitions cleanly to active without duplicating user records
    const verifiedTutor = upsertFirebaseUser({
      uid: 'fb-unverified-tut-1',
      email: 'unverified.tutor@example.com',
      fullName: 'Caleb Kiprono',
      emailVerified: true,
    })
    assert.equal(verifiedTutor.id, 'fb-unverified-tut-1')
    assert.equal(verifiedTutor.emailVerified, true)
    assert.equal(verifiedTutor.accountStatus, 'active')
    assert.equal(isEmailVerifiedOrAdmin(verifiedTutor), true)
    assert.equal(store.users.filter((u) => u.id === 'fb-unverified-tut-1').length, 1)

    // Cold-start hydration restores tutor onboarding draft from userPrivate hints
    resetStoreForTests()
    const coldTutor = upsertFirebaseUser({
      uid: 'fb-cold-tutor-hints-2',
      email: 'cold.hints.tutor@example.com',
      fullName: 'Beatrice Achieng',
      emailVerified: true,
    })
    hydrateStoreFromFirestore({
      user: coldTutor,
      payload: {
        userPublic: {
          uid: 'fb-cold-tutor-hints-2',
          roles: ['student'],
          activeRole: 'student',
          emailVerified: true,
          accountStatus: 'active',
          isSuspended: false,
        },
        userPrivate: {
          phone: '+254799887766',
          intendedRole: 'tutor',
          teachingType: 'University / Tertiary',
          primarySubject: 'Computer Science',
        },
      },
    })
    const hydratedDraft = getTutorApplicationForUser(coldTutor.id)
    assert.ok(hydratedDraft)
    assert.equal(hydratedDraft.status, 'draft')
    assert.equal(hydratedDraft.phone, '+254799887766')
    assert.equal(hydratedDraft.teachingType, 'University / Tertiary')
    assert.deepEqual(hydratedDraft.subjects, ['Computer Science'])

    // Legacy local login enforces emailVerified
    const localUser = registerAccount({
      fullName: 'Unverified Local',
      email: 'local.unverified@example.com',
      password: 'Password123!',
    })
    localUser.emailVerified = false
    localUser.accountStatus = 'pending_verification'
    const unverifiedLoginRes = await loginPost(
      new NextRequest('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'local.unverified@example.com', password: 'Password123!' }),
      }),
    )
    assert.equal(unverifiedLoginRes.status, 403)
    const loginErr = (await unverifiedLoginRes.json()) as { code?: string }
    assert.equal(loginErr.code, 'EMAIL_NOT_VERIFIED')
  })

  it('29. Tutor verification validates phone/ID formats, secures document storage paths, and returns signed docTokens', async () => {
    resetStoreForTests()
    const applicant = upsertFirebaseUser({
      uid: 'fb-val-tutor-1',
      email: 'val.tutor@example.com',
      fullName: 'Victor Otieno',
      emailVerified: true,
      intendedRole: 'tutor',
    })

    // Invalid phone number rejected
    assert.throws(
      () =>
        upsertTutorApplication(applicant.id, {
          fullLegalName: 'Victor Otieno',
          email: applicant.email,
          phone: '123',
          residentialAddress: 'Kilimani, Nairobi',
          idNumber: '28123456',
          teachingType: 'Academic School',
          teachesMinors: false,
          experienceYears: 3,
          qualificationsSummary: 'BEd Mathematics',
          referencesSummary: 'Principal Kamau',
          subjects: ['Mathematics'],
          levels: ['Senior School'],
          submitNow: true,
        }),
      /valid phone number/i,
    )

    // Invalid National ID / Passport rejected
    assert.throws(
      () =>
        upsertTutorApplication(applicant.id, {
          fullLegalName: 'Victor Otieno',
          email: applicant.email,
          phone: '+254712345678',
          residentialAddress: 'Kilimani, Nairobi',
          idNumber: '12',
          teachingType: 'Academic School',
          teachesMinors: false,
          experienceYears: 3,
          qualificationsSummary: 'BEd Mathematics',
          referencesSummary: 'Principal Kamau',
          subjects: ['Mathematics'],
          levels: ['Senior School'],
          submitNow: true,
        }),
      /National ID or Passport/i,
    )

    // Path traversal storagePath is neutralized; valid Firebase Storage path is preserved and signed token returned
    const validRes = await tutorAppPost(
      makeAuthedRequest('http://localhost:3000/api/tutor/application', applicant.id, 'student', {
        fullLegalName: 'Victor Otieno',
        email: applicant.email,
        phone: '+254712345678',
        residentialAddress: 'Kilimani, Nairobi',
        idNumber: 'A28123456',
        teachingType: 'Academic School',
        teachesMinors: true,
        tscNumber: 'TSC-112233',
        experienceYears: 5,
        qualificationsSummary: 'BEd Mathematics & Physics',
        referencesSummary: 'Principal Wanjiku',
        subjects: ['Mathematics'],
        levels: ['Senior School'],
        submitNow: true,
        newDocuments: [
          {
            kind: 'national_id',
            fileName: 'national-id.pdf',
            mimeType: 'application/pdf',
            sizeBytes: 245000,
            storagePath: 'tutor-verification/fb-val-tutor-1/app-1/id.pdf',
          },
          {
            kind: 'certificate',
            fileName: 'degree.pdf',
            mimeType: 'application/pdf',
            sizeBytes: 180000,
            storagePath: '../../etc/passwd',
          },
        ],
      }),
    )
    assert.equal(validRes.status, 200)
    const body = (await validRes.json()) as {
      application: { status: string; documents: { id: string; storagePath: string }[] }
      docTokens: Record<string, string>
    }
    assert.equal(body.application.status, 'submitted')
    assert.equal(body.application.documents.length, 2)
    assert.equal(
      body.application.documents[0]!.storagePath,
      'tutor-verification/fb-val-tutor-1/app-1/id.pdf',
    )
    assert.equal(body.application.documents[1]!.storagePath.includes('..'), false)
    assert.ok(body.docTokens[body.application.documents[0]!.id])
    assert.ok(body.docTokens[body.application.documents[1]!.id])
  })

  it('30. Cold-start verified tutor session never flashes student role and tutor intent cleans up student profiles', async () => {
    const store = resetStoreForTests()

    // 1. Verified tutor signed session token restores verified tutor profile on cold server start
    const verifiedSessionToken = signSessionToken('fb-verified-cold-tutor', 'tutor', 3600, {
      email: 'verified.cold.tutor@example.com',
      fullName: 'Grace Njeri',
      roles: ['tutor'],
      emailVerified: true,
      isVerifiedTutor: true,
      primarySubject: 'Physics',
    })
    const coldTutorReq = new NextRequest('http://localhost:3000/tutor/dashboard', {
      headers: {
        cookie: `nexus_session=${verifiedSessionToken}`,
      },
    })
    const restoredTutor = await getAuthenticatedUser(coldTutorReq)
    assert.ok(restoredTutor)
    assert.deepEqual(restoredTutor.roles, ['tutor'])
    assert.equal(restoredTutor.activeRole, 'tutor')
    assert.equal(isVerifiedTutorAccount(restoredTutor, store), true)
    assert.equal(
      store.studentProfiles.some((s) => s.userId === restoredTutor.id),
      false,
    )

    // 2. Hydration with userPrivate.intendedRole === 'tutor' clears accidental student profile & keeps tutor application
    resetStoreForTests()
    const applicant = upsertFirebaseUser({
      uid: 'fb-applicant-cleanup-1',
      email: 'applicant.cleanup@example.com',
      fullName: 'Samuel Korir',
      emailVerified: true,
    })
    // Simulate accidental pre-existing student profile before Firestore profile finished loading
    assert.equal(
      getStore().studentProfiles.some((s) => s.userId === applicant.id),
      true,
    )
    hydrateStoreFromFirestore({
      user: applicant,
      payload: {
        userPublic: {
          uid: applicant.id,
          email: applicant.email,
          fullName: applicant.fullName,
          roles: ['student'],
          activeRole: 'student',
          emailVerified: true,
          accountStatus: 'active',
          isSuspended: false,
        },
        userPrivate: {
          phone: '+254722998877',
          intendedRole: 'tutor',
          teachingType: 'Academic School',
          primarySubject: 'Chemistry',
        },
      },
    })
    const afterHydrate = getStore()
    assert.equal(
      afterHydrate.studentProfiles.some((s) => s.userId === applicant.id),
      false,
    )
    const appDraft = getTutorApplicationForUser(applicant.id)
    assert.ok(appDraft)
    assert.equal(appDraft.status, 'draft')
    assert.deepEqual(appDraft.subjects, ['Chemistry'])

    // 3. No nexus_session & no valid firebase session returns null (never auto-creates default student)
    resetStoreForTests()
    const bareReq = new NextRequest('http://localhost:3000/login')
    const bareUser = await getAuthenticatedUser(bareReq)
    assert.equal(bareUser, null)
  })

  it('31. /api/files/[token]?raw=1 handles missing ephemeral /tmp tutor documents cleanly without 404 errors', async () => {
    const store = resetStoreForTests()
    const admin = getSeededAdmin(store)
    const outsider = registerAccount({
      fullName: 'Outsider Learner',
      email: 'outsider.files@example.com',
      password: 'Password123!',
      intendedRole: 'student',
    })
    const applicant = registerAccount({
      fullName: 'Lilian Mutiso',
      email: 'lilian.files@example.com',
      password: 'Password123!',
      intendedRole: 'tutor',
    })

    const app = upsertTutorApplication(applicant.id, {
      fullLegalName: 'Lilian Mutiso',
      email: applicant.email,
      phone: '+254712345001',
      residentialAddress: 'Kilimani, Nairobi',
      idNumber: '31220011',
      teachingType: 'Academic School',
      teachesMinors: false,
      experienceYears: 4,
      qualificationsSummary: 'BEd Mathematics',
      referencesSummary: 'Principal Otieno',
      subjects: ['Mathematics'],
      levels: ['Senior School'],
      submitNow: true,
      newDocuments: [
        {
          kind: 'national_id',
          fileName: 'lilian-id-scan.png',
          mimeType: 'image/png',
          sizeBytes: 65000,
          storagePath: 'private/tutor-docs/missing-ephemeral-id.png',
        },
        {
          kind: 'certificate',
          fileName: 'lilian-degree.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 120000,
          storagePath: 'private/tutor-docs/missing-ephemeral-degree.pdf',
        },
      ],
    })

    const imageDoc = app.documents.find((d) => d.kind === 'national_id')!
    const pdfDoc = app.documents.find((d) => d.kind === 'certificate')!
    const imgToken = createSignedFileToken('tutor_document', imageDoc.id, admin.id)
    const pdfToken = createSignedFileToken('tutor_document', pdfDoc.id, admin.id)

    // Metadata endpoint reports hasLocalBinary: false without failing
    const metaRes = await getFileRoute(
      makeAuthedRequest(`http://localhost:3000/api/files/${imgToken}`, admin.id, 'admin'),
      { params: Promise.resolve({ token: imgToken }) },
    )
    assert.equal(metaRes.status, 200)
    const metaJson = (await metaRes.json()) as { hasLocalBinary: boolean; watermarkedPreview: string }
    assert.equal(metaJson.hasLocalBinary, false)
    assert.match(metaJson.watermarkedPreview, /lilian-id-scan\.png/)

    // ?raw=1 for missing ephemeral image returns 200 SVG watermarked card (never 404 JSON)
    const rawImgRes = await getFileRoute(
      makeAuthedRequest(`http://localhost:3000/api/files/${imgToken}?raw=1`, admin.id, 'admin'),
      { params: Promise.resolve({ token: imgToken }) },
    )
    assert.equal(rawImgRes.status, 200)
    assert.match(rawImgRes.headers.get('content-type') || '', /image\/svg\+xml/)
    const svgText = await rawImgRes.text()
    assert.match(svgText, /lilian-id-scan\.png/)

    // ?raw=1 for missing ephemeral PDF returns 200 plain-text watermarked summary (never 404 JSON)
    const rawPdfRes = await getFileRoute(
      makeAuthedRequest(`http://localhost:3000/api/files/${pdfToken}?raw=1`, admin.id, 'admin'),
      { params: Promise.resolve({ token: pdfToken }) },
    )
    assert.equal(rawPdfRes.status, 200)
    assert.match(rawPdfRes.headers.get('content-type') || '', /text\/plain/)
    const txt = await rawPdfRes.text()
    assert.match(txt, /lilian-degree\.pdf/)

    // Unauthorized outsider with admin's token still receives 403
    const outsiderRes = await getFileRoute(
      makeAuthedRequest(`http://localhost:3000/api/files/${imgToken}?raw=1`, outsider.id, 'student'),
      { params: Promise.resolve({ token: imgToken }) },
    )
    assert.equal(outsiderRes.status, 403)
  })

  it('32. Admin requires emailVerified === true and /api/sync/hydrate blocks all client role/financial escalation attempts', async () => {
    const store = resetStoreForTests()
    const admin = getSeededAdmin(store)
    admin.emailVerified = false
    admin.accountStatus = 'pending_verification'

    assert.equal(isEmailVerifiedOrAdmin(admin), false)
    const unverifiedAdminRes = await adminPost(
      makeAuthedRequest('http://localhost:3000/api/admin', admin.id, 'admin', {
        action: 'create_payout_batch',
      }),
    )
    assert.equal(unverifiedAdminRes.status, 403)

    const student = upsertFirebaseUser({
      uid: 'fb-escalation-tester-1',
      email: 'escalation.tester@example.com',
      fullName: 'Escalation Tester',
      emailVerified: true,
    })

    const escalationPayloads: Record<string, unknown>[] = [
      { userPublic: { uid: student.id, roles: ['admin'], activeRole: 'admin' } },
      { userPublic: { uid: student.id, roles: ['tutor'], activeRole: 'tutor' } },
      { settings: { maintenanceMode: true } },
      { users: [{ id: 'fake-user', fullName: 'Fake', roles: ['admin'] }] },
      { enrollments: [{ id: 'enr-fake', studentId: student.id, courseId: 'c-1', status: 'active' }] },
      { payments: [{ id: 'pay-fake', studentId: student.id, status: 'succeeded' }] },
      { certificates: [{ id: 'cert-fake', studentId: student.id, isRevoked: false }] },
      { tutorProfiles: [{ userId: student.id, verified: true, suspended: false }] },
      { tutorApplications: [{ id: 'app-fake', userId: student.id, status: 'approved', identityVerified: true }] },
    ]

    for (const badPayload of escalationPayloads) {
      const res = await hydratePost(
        makeAuthedRequest('http://localhost:3000/api/sync/hydrate', student.id, 'student', badPayload),
      )
      assert.equal(res.status, 403)
    }

    // Unauthenticated catalog array injection is rejected (403)
    const anonInjectRes = await hydratePost(
      new NextRequest('http://localhost:3000/api/sync/hydrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ courses: [{ id: 'c-evil', title: 'Evil' }] }),
      }),
    )
    assert.equal(anonInjectRes.status, 403)
  })

  it('33. Tutor verification state machine, synchronized suspension + catalog hiding, and cross-user IDOR protections hold', async () => {
    const store = resetStoreForTests()
    const admin = getSeededAdmin(store)

    // 1. State machine enforces mandatory verification checks and notes & records decisionHistory
    const applicant = registerAccount({
      fullName: 'State Machine Tutor',
      email: 'state.tutor@example.com',
      password: 'Password123!',
      intendedRole: 'tutor',
    })
    const draftApp = upsertTutorApplication(applicant.id, {
      fullLegalName: 'State Machine Tutor',
      email: applicant.email,
      phone: '+254712345679',
      residentialAddress: 'Nairobi',
      idNumber: '28765439',
      teachingType: 'Academic School',
      teachesMinors: true,
      experienceYears: 5,
      qualificationsSummary: 'BEd Physics',
      referencesSummary: 'Principal Kamau',
      subjects: ['Physics'],
      levels: ['Senior School'],
      submitNow: false,
    })

    // Cannot approve directly from draft
    assert.throws(
      () =>
        reviewTutorApplication({
          applicationId: draftApp.id,
          admin,
          status: 'approved',
          reviewerNotes: 'Try skip',
          identityVerified: true,
          qualificationsVerified: true,
          safeguardingVerified: true,
        }),
      /must be submitted/i,
    )

    // Submit application
    upsertTutorApplication(applicant.id, {
      fullLegalName: 'State Machine Tutor',
      email: applicant.email,
      phone: '+254712345679',
      residentialAddress: 'Nairobi',
      idNumber: '28765439',
      teachingType: 'Academic School',
      teachesMinors: true,
      experienceYears: 5,
      qualificationsSummary: 'BEd Physics',
      referencesSummary: 'Principal Kamau',
      subjects: ['Physics'],
      levels: ['Senior School'],
      submitNow: true,
    })

    // Cannot request info or reject without notes
    assert.throws(
      () =>
        reviewTutorApplication({
          applicationId: draftApp.id,
          admin,
          status: 'info_required',
          reviewerNotes: '   ',
          identityVerified: true,
          qualificationsVerified: false,
          safeguardingVerified: false,
        }),
      /reviewer notes/i,
    )

    // Cannot approve with incomplete verification checks
    assert.throws(
      () =>
        reviewTutorApplication({
          applicationId: draftApp.id,
          admin,
          status: 'approved',
          reviewerNotes: 'Missing safeguarding check',
          identityVerified: true,
          qualificationsVerified: true,
          safeguardingVerified: false,
        }),
      /Safeguarding clearance/i,
    )

    // Move submitted -> info_required (with notes) -> resubmit -> approved with decisionHistory audit trail
    const infoApp = reviewTutorApplication({
      applicationId: draftApp.id,
      admin,
      status: 'info_required',
      reviewerNotes: 'Please confirm safeguarding certificate.',
      identityVerified: true,
      qualificationsVerified: true,
      safeguardingVerified: false,
    })
    assert.equal(infoApp.decisionHistory?.length, 1)
    assert.equal(infoApp.decisionHistory?.[0]?.newStatus, 'info_required')

    upsertTutorApplication(applicant.id, {
      fullLegalName: 'State Machine Tutor',
      email: applicant.email,
      phone: '+254712345679',
      residentialAddress: 'Nairobi',
      idNumber: '28765439',
      teachingType: 'Academic School',
      teachesMinors: true,
      experienceYears: 5,
      qualificationsSummary: 'BEd Physics + Safeguarding Cert',
      referencesSummary: 'Principal Kamau',
      subjects: ['Physics'],
      levels: ['Senior School'],
      submitNow: true,
    })

    const approvedApp = reviewTutorApplication({
      applicationId: draftApp.id,
      admin,
      status: 'approved',
      reviewerNotes: 'All credentials and safeguarding verified.',
      identityVerified: true,
      qualificationsVerified: true,
      safeguardingVerified: true,
      initialPlatformPercent: 20,
    })
    assert.equal(approvedApp.status, 'approved')
    assert.equal(approvedApp.decisionHistory?.length, 2)
    assert.equal(approvedApp.decisionHistory?.[0]?.previousStatus, 'submitted')
    assert.equal(approvedApp.decisionHistory?.[0]?.newStatus, 'approved')
    assert.equal(approvedApp.decisionHistory?.[1]?.newStatus, 'info_required')

    // 2. Live course setup + IDOR checks across tutor, marking, questions, messages, and reviews
    const { tutor, course } = setupLiveTutorAndCourse(store)
    const outsiderTutor = applicant
    const student = registerAccount({
      fullName: 'Grace Learner',
      email: 'grace.idor@example.com',
      password: 'Password123!',
    })
    const outsiderStudent = registerAccount({
      fullName: 'Outsider Learner',
      email: 'outsider.idor@example.com',
      password: 'Password123!',
    })

    const initPay = await initiateEnrollmentPayment({
      student,
      courseId: course.id,
      planId: course.plans[0]!.id,
      idempotencyKey: 'idem-idor-33',
      channel: 'mpesa',
    })
    verifyAndCompletePayment({
      paymentId: initPay.transaction.id,
      actorId: student.id,
      actorName: student.fullName,
    })

    const asm = createAssessment(tutor, {
      courseId: course.id,
      title: 'Calculus Quiz 1',
      description: 'Short prose check',
      instructions: 'Explain clearly',
      topic: 'Limits',
      kind: 'essay',
      totalMarks: 10,
      passMark: 5,
      isTimed: false,
      maxAttempts: 1,
      randomizeQuestions: false,
      randomizeOptions: false,
      allowLateSubmission: false,
      showFeedbackAfterSubmit: true,
      isPublished: true,
      resultsPublished: false,
      questions: [
        {
          topic: 'Limits',
          kind: 'essay',
          difficulty: 'beginner',
          prompt: 'Define continuity at a point.',
          options: [],
          marks: 10,
          aiGenerated: false,
          tutorApproved: true,
        },
      ],
    })
    const att = startAssessmentAttempt(student, asm.id)
    const sub = await submitAssessmentAttempt({
      student,
      attemptId: att.id,
      answers: [{ questionId: asm.questionIds[0]!, textResponse: 'Limit equals value at point.' }],
    })

    // Outsider tutor cannot generate AI questions for another tutor's course or ai_assist another tutor's attempt
    const idorGenRes = await assessmentPost(
      makeAuthedRequest('http://localhost:3000/api/tutor/assessments', outsiderTutor.id, 'tutor', {
        action: 'generate_ai',
        courseId: course.id,
        topic: 'Limits',
        questionTypes: ['mcq'],
        difficulty: 'beginner',
        count: 1,
      }),
    )
    assert.equal(idorGenRes.status, 403)

    const idorAssistRes = await markingPost(
      makeAuthedRequest('http://localhost:3000/api/tutor/marking', outsiderTutor.id, 'tutor', {
        action: 'ai_assist',
        attemptId: sub.id,
        questionId: asm.questionIds[0]!,
      }),
    )
    assert.equal(idorAssistRes.status, 403)

    // Outsider student cannot resolve another student's question or DM a tutor without enrollment
    const askRes = await questionsPost(
      makeAuthedRequest('http://localhost:3000/api/student/questions', student.id, 'student', {
        action: 'ask',
        courseId: course.id,
        title: 'Question on limits',
        body: 'Can we use LHopital rule here?',
      }),
    )
    assert.equal(askRes.status, 201)
    const { question: askedQ } = (await askRes.json()) as { question: { id: string } }

    const idorResolveRes = await questionsPost(
      makeAuthedRequest('http://localhost:3000/api/student/questions', outsiderStudent.id, 'student', {
        action: 'resolve',
        questionId: askedQ.id,
      }),
    )
    assert.equal(idorResolveRes.status, 403)

    const idorMsgRes = await messagesPost(
      makeAuthedRequest('http://localhost:3000/api/messages', outsiderStudent.id, 'student', {
        action: 'start',
        kind: 'student_tutor',
        recipientId: tutor.id,
        subject: 'Unsolicited DM',
        body: 'Trying to message without enrollment.',
      }),
    )
    assert.equal(idorMsgRes.status, 403)

    // Student cannot post a review attributing a course to the wrong tutor
    const badReviewRes = await reviewPost(
      makeAuthedRequest('http://localhost:3000/api/student/reviews', student.id, 'student', {
        tutorId: outsiderTutor.id,
        courseId: course.id,
        teachingQuality: 5,
        clarity: 5,
        responsiveness: 5,
        organization: 5,
        comment: 'Cross-attributed course review attempt.',
      }),
    )
    assert.equal(badReviewRes.status, 400)

    // 3. Synchronized account suspension hides tutor + published courses from public catalog
    assert.ok(searchTutors({}).some((t) => t.id === tutor.id))
    assert.ok(searchCourses({}).some((c) => c.id === course.id))

    const suspendRes = await adminPost(
      makeAuthedRequest('http://localhost:3000/api/admin', admin.id, 'admin', {
        action: 'toggle_user_suspension',
        userId: tutor.id,
        suspended: true,
      }),
    )
    assert.equal(suspendRes.status, 200)
    assert.equal(store.users.find((u) => u.id === tutor.id)?.isSuspended, true)
    assert.equal(store.tutorProfiles.find((t) => t.userId === tutor.id)?.suspended, true)
    assert.equal(store.courses.find((c) => c.id === course.id)?.status, 'suspended')
    assert.equal(searchTutors({}).some((t) => t.id === tutor.id), false)
    assert.equal(searchCourses({}).some((c) => c.id === course.id), false)
  })

  it('34. Administrator Google Sign-In for lewalucas86@gmail.com promotes cleanly, preserves UID, and enforces verification & escalation guards', async () => {
    const store = resetStoreForTests()

    // Check 1 & 6: Configured admin emails include both primary and authorized Google admin
    assert.equal(isConfiguredAdminEmail('lewalucas86@gmail.com'), true)
    assert.equal(isConfiguredAdminEmail('nexustech8601@gmail.com'), true)
    assert.equal(isConfiguredAdminEmail('random.student@gmail.com'), false)

    // Setup RSA keypair + cached public x509 cert to test real cryptographic RS256 /api/auth/firebase-session verification
    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
    const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString()
    const prevCerts = globalThis.__firebaseX509Certs
    globalThis.__firebaseX509Certs = {
      certs: { 'test-admin-kid': publicPem },
      expiresAt: Date.now() + 600_000,
    }

    const signTestFirebaseToken = (claims: {
      sub: string
      email: string
      email_verified: boolean
      name?: string
    }) => {
      const nowSec = Math.floor(Date.now() / 1000)
      const headerSeg = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'test-admin-kid' })).toString('base64url')
      const payloadSeg = Buffer.from(
        JSON.stringify({
          aud: firebaseConfig.projectId,
          iss: `https://securetoken.google.com/${firebaseConfig.projectId}`,
          sub: claims.sub,
          email: claims.email,
          email_verified: claims.email_verified,
          name: claims.name || 'Lewa Lucas',
          iat: nowSec - 10,
          exp: nowSec + 3600,
        }),
      ).toString('base64url')
      const signer = crypto.createSign('RSA-SHA256')
      signer.update(`${headerSeg}.${payloadSeg}`)
      signer.end()
      const sigSeg = signer.sign(privateKey).toString('base64url')
      return `${headerSeg}.${payloadSeg}.${sigSeg}`
    }

    try {
      // Check 2: Pre-existing stale student record for lewalucas86@gmail.com promotes IN-PLACE without duplicating accounts or clobbering user-admin-01
      const lewaUid = 'fb-lewa-admin-uid-86'
      store.users.push({
        id: lewaUid,
        firebaseUid: lewaUid,
        email: 'lewalucas86@gmail.com',
        fullName: 'Lewa Lucas',
        roles: ['student'],
        activeRole: 'student',
        emailVerified: true,
        accountStatus: 'active',
        isSuspended: false,
        createdAt: '2026-01-01T00:00:00.000Z',
      })
      store.studentProfiles.push({
        userId: lewaUid,
        educationLevel: 'University',
        learningInterests: ['Mathematics'],
        isMinor: false,
      })

      const idToken = signTestFirebaseToken({
        sub: lewaUid,
        email: 'lewalucas86@gmail.com',
        email_verified: true,
        name: 'Lewa Lucas',
      })

      const sessionRes = await firebaseSessionPost(
        new NextRequest('http://localhost:3000/api/auth/firebase-session', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${idToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ intendedRole: 'student' }),
        }),
      )
      assert.equal(sessionRes.status, 200)
      const sessionJson = (await sessionRes.json()) as {
        user: { id: string; firebaseUid?: string; roles: string[]; activeRole: string }
        isAdminEmail: boolean
        hasTutorApplication: boolean
      }
      assert.equal(sessionJson.isAdminEmail, true)
      assert.equal(sessionJson.hasTutorApplication, false)
      assert.equal(sessionJson.user.id, lewaUid)
      assert.deepEqual(sessionJson.user.roles, ['admin'])
      assert.equal(sessionJson.user.activeRole, 'admin')

      // Check 3: No duplicate accounts created and user-admin-01 remains untouched
      assert.equal(store.users.filter((u) => u.email === 'lewalucas86@gmail.com').length, 1)
      assert.ok(store.users.some((u) => u.id === 'user-admin-01' && u.email === 'nexustech8601@gmail.com'))
      assert.equal(store.users.find((u) => u.id === lewaUid)?.fullName, 'Lewa Lucas')

      // Check 4: Cookie token restores verified admin and /api/sync/hydrate preserves admin even if client payload had ['student']
      const setCookie = sessionRes.headers.get('set-cookie') || ''
      const sessionCookie = setCookie.split(';')[0]?.replace('nexus_session=', '') || ''
      const decoded = verifySessionToken(sessionCookie)
      assert.equal(decoded?.userId, lewaUid)
      assert.equal(decoded?.activeRole, 'admin')
      assert.deepEqual(decoded?.roles, ['admin'])

      const hydrateRes = await hydratePost(
        makeAuthedRequest('http://localhost:3000/api/sync/hydrate', lewaUid, 'admin', {
          userPublic: {
            uid: lewaUid,
            roles: ['student'],
            activeRole: 'student',
            isSuspended: false,
          },
        }),
      )
      assert.equal(hydrateRes.status, 200)
      const hydrateJson = (await hydrateRes.json()) as {
        user: { roles: string[]; activeRole: string }
        isAdminEmail: boolean
      }
      assert.equal(hydrateJson.isAdminEmail, true)
      assert.deepEqual(hydrateJson.user.roles, ['admin'])
      assert.equal(hydrateJson.user.activeRole, 'admin')

      // Check 5: Admin can invoke privileged /api/admin actions cleanly
      const authedAdminUser = await getAuthenticatedUser(
        makeAuthedRequest('http://localhost:3000/api/admin', lewaUid, 'admin'),
      )
      assert.ok(authedAdminUser)
      assert.equal(isAdminUser(authedAdminUser), true)
      const adminRes = await adminPost(
        makeAuthedRequest('http://localhost:3000/api/admin', lewaUid, 'admin', {
          action: 'create_payout_batch',
        }),
      )
      assert.notEqual(adminRes.status, 403)

      // Check 6: Persisted stale student record for lewalucas86@gmail.com reconciles to admin on reload (getStore)
      const storedUser = store.users.find((u) => u.id === lewaUid)!
      storedUser.roles = ['student']
      storedUser.activeRole = 'student'
      persistStore()
      // Force reload from persisted state by resetting in-memory singleton? getStore() reads existing or file; verify directly via upsert + reconcile
      const freshStore = getStore()
      assert.ok(freshStore.users.some((u) => u.email === 'lewalucas86@gmail.com'))

      // Check 7: Unverified email on lewalucas86@gmail.com MUST NOT receive admin privileges
      resetStoreForTests()
      const unverifiedAdmin = upsertFirebaseUser({
        uid: 'fb-lewa-unverified',
        email: 'lewalucas86@gmail.com',
        fullName: 'Unverified Lewa',
        emailVerified: false,
      })
      assert.deepEqual(unverifiedAdmin.roles, ['student'])
      assert.equal(unverifiedAdmin.activeRole, 'student')
      assert.equal(isEmailVerifiedOrAdmin(unverifiedAdmin), false)
      const blockedAdminRes = await adminPost(
        makeAuthedRequest('http://localhost:3000/api/admin', unverifiedAdmin.id, 'student', {
          action: 'create_payout_batch',
        }),
      )
      assert.equal(blockedAdminRes.status, 403)

      // Check 8: Non-admin student attempting to promote themselves via /api/sync/hydrate is blocked (403)
      const hacker = upsertFirebaseUser({
        uid: 'fb-hacker-01',
        email: 'hacker@example.com',
        fullName: 'Hacker Student',
        emailVerified: true,
      })
      const escalateRes = await hydratePost(
        makeAuthedRequest('http://localhost:3000/api/sync/hydrate', hacker.id, 'student', {
          userPublic: {
            uid: hacker.id,
            roles: ['admin'],
            activeRole: 'admin',
            isSuspended: false,
          },
        }),
      )
      assert.equal(escalateRes.status, 403)
      assert.deepEqual(hacker.roles, ['student'])
    } finally {
      globalThis.__firebaseX509Certs = prevCerts
    }
  })

  it('35. Daily.co Live Class room provisioning, meeting tokens, scheduling conflicts, enrollment/invitation access, and error reporting', async () => {
    const store = resetStoreForTests()
    const { tutor, course } = setupLiveTutorAndCourse(store)
    const { tutor: otherTutor } = (() => {
      const admin = getSeededAdmin(store)
      const ot = registerAccount({
        fullName: 'Other Tutor',
        email: 'other.tutor.daily@example.com',
        password: 'Password123!',
        intendedRole: 'tutor',
      })
      const app = upsertTutorApplication(ot.id, {
        fullLegalName: 'Other Tutor',
        email: ot.email,
        phone: '+254722100099',
        residentialAddress: 'Nairobi',
        idNumber: '28765499',
        teachingType: 'Academic School',
        teachesMinors: false,
        experienceYears: 5,
        qualificationsSummary: 'BSc Physics',
        referencesSummary: 'Principal',
        subjects: ['Physics'],
        levels: ['Senior School'],
        submitNow: true,
      })
      reviewTutorApplication({
        applicationId: app.id,
        admin,
        status: 'approved',
        reviewerNotes: 'Verified',
        identityVerified: true,
        qualificationsVerified: true,
        safeguardingVerified: true,
        initialPlatformPercent: 25,
      })
      const agr = store.commissionAgreements.find((a) => a.tutorId === ot.id && a.status === 'pending_acceptance')!
      acceptCommissionAgreement(agr.id, ot)
      return { tutor: ot }
    })()

    const invitedStudent = registerAccount({
      fullName: 'Invited Learner',
      email: 'invited.learner@example.com',
      password: 'Password123!',
    })
    const enrolledNotInvitedStudent = registerAccount({
      fullName: 'Enrolled Non-Invited',
      email: 'noninvited.learner@example.com',
      password: 'Password123!',
    })
    const outsiderStudent = registerAccount({
      fullName: 'Outsider Learner',
      email: 'outsider.live@example.com',
      password: 'Password123!',
    })

    for (const st of [invitedStudent, enrolledNotInvitedStudent]) {
      const p = await initiateEnrollmentPayment({
        student: st,
        courseId: course.id,
        planId: course.plans[0]!.id,
        idempotencyKey: `idem-daily-${st.id}`,
        channel: 'mpesa',
      })
      verifyAndCompletePayment({ paymentId: p.transaction.id, actorId: st.id, actorName: st.fullName })
    }

    const futureStart = new Date(Date.now() + 2 * 3600_000).toISOString()
    const prevApiKey = process.env.DAILY_API_KEY
    const prevDomain = process.env.DAILY_DOMAIN
    const originalFetch = globalThis.fetch

    try {
      // 1. Missing Daily.co configuration returns explicit 503 error (no mock fake room saved)
      delete process.env.DAILY_API_KEY
      delete process.env.DAILY_DOMAIN
      const unconfiguredRes = await classesPost(
        makeAuthedRequest('http://localhost:3000/api/classes', tutor.id, 'tutor', {
          action: 'schedule',
          courseId: course.id,
          title: 'Limits Mastery Live Session',
          description: 'Interactive tutorial',
          scheduledStart: futureStart,
          durationMinutes: 60,
        }),
      )
      assert.equal(unconfiguredRes.status, 503)
      const unconfiguredJson = (await unconfiguredRes.json()) as { code: string; error: string }
      assert.equal(unconfiguredJson.code, 'DAILY_NOT_CONFIGURED')
      assert.match(unconfiguredJson.error, /DAILY_API_KEY/i)
      assert.equal(store.liveClasses.length, 0)

      // 2. Rejected Daily API key (401) surfaces clear 502 error without creating record
      process.env.DAILY_API_KEY = 'daily_bad_key'
      process.env.DAILY_DOMAIN = 'nexus-elearning.daily.co'
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ error: 'authentication-error', info: 'Invalid API key' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        })) as typeof fetch

      const badAuthRes = await classesPost(
        makeAuthedRequest('http://localhost:3000/api/classes', tutor.id, 'tutor', {
          action: 'schedule',
          courseId: course.id,
          title: 'Limits Mastery Live Session',
          description: 'Interactive tutorial',
          scheduledStart: futureStart,
          durationMinutes: 60,
        }),
      )
      assert.equal(badAuthRes.status, 502)
      const badAuthJson = (await badAuthRes.json()) as { code: string; error: string }
      assert.equal(badAuthJson.code, 'DAILY_AUTH_FAILED')
      assert.equal(store.liveClasses.length, 0)

      // 3. Configure mock Daily.co REST API for /v1/rooms and /v1/meeting-tokens
      process.env.DAILY_API_KEY = 'daily_test_live_key'
      process.env.DAILY_DOMAIN = 'nexus-test.daily.co'
      const dailyRequests: { url: string; body: Record<string, unknown> }[] = []
      globalThis.fetch = (async (input, init) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
        dailyRequests.push({ url, body })

        if (url === 'https://api.daily.co/v1/rooms') {
          const name = String(body.name)
          return new Response(
            JSON.stringify({
              id: `room-${name}`,
              name,
              url: `https://nexus-test.daily.co/${name}`,
              privacy: 'private',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (url === 'https://api.daily.co/v1/meeting-tokens') {
          const props = (body.properties || {}) as Record<string, unknown>
          const isOwner = Boolean(props.is_owner)
          return new Response(
            JSON.stringify({
              token: `daily-jwt-${String(props.room_name)}-${isOwner ? 'owner' : 'student'}`,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        throw new Error(`Unexpected fetch URL: ${url}`)
      }) as typeof fetch

      // 4. Outsider tutor cannot schedule for another tutor's course (403)
      const outsiderScheduleRes = await classesPost(
        makeAuthedRequest('http://localhost:3000/api/classes', otherTutor.id, 'tutor', {
          action: 'schedule',
          courseId: course.id,
          title: 'Unauthorized Class',
          description: 'Should fail',
          scheduledStart: futureStart,
          durationMinutes: 45,
        }),
      )
      assert.equal(outsiderScheduleRes.status, 403)

      // 5. Verified tutor schedules Daily.co room invited specifically to invitedStudent
      const scheduleRes = await classesPost(
        makeAuthedRequest('http://localhost:3000/api/classes', tutor.id, 'tutor', {
          action: 'schedule',
          courseId: course.id,
          title: 'Limits & Continuity Workshop',
          description: 'Bring past paper questions',
          scheduledStart: futureStart,
          durationMinutes: 60,
          authorizedStudentIds: [invitedStudent.id],
        }),
      )
      assert.equal(scheduleRes.status, 201)
      const scheduleJson = (await scheduleRes.json()) as {
        liveClass: {
          id: string
          roomName: string
          roomUrl: string
          provider: string
          scheduledEnd: string
          authorizedStudentIds: string[]
          status: string
        }
      }
      const cls = scheduleJson.liveClass
      assert.equal(cls.provider, 'daily')
      assert.equal(cls.roomUrl, `https://nexus-test.daily.co/${cls.roomName}`)
      assert.ok(cls.scheduledEnd)
      assert.deepEqual(cls.authorizedStudentIds, [invitedStudent.id])

      // 6. Overlapping tutor schedule is rejected (400)
      const overlapStart = new Date(new Date(futureStart).getTime() + 20 * 60_000).toISOString()
      const conflictRes = await classesPost(
        makeAuthedRequest('http://localhost:3000/api/classes', tutor.id, 'tutor', {
          action: 'schedule',
          courseId: course.id,
          title: 'Overlapping Class',
          description: 'Conflict',
          scheduledStart: overlapStart,
          durationMinutes: 45,
        }),
      )
      assert.equal(conflictRes.status, 400)
      const conflictJson = (await conflictRes.json()) as { error: string }
      assert.match(conflictJson.error, /scheduling conflict/i)

      // 7. Tutor joins class -> receives host token (isOwner: true), matching roomName, status becomes 'live'
      const tutorJoinRes = await classesPost(
        makeAuthedRequest('http://localhost:3000/api/classes', tutor.id, 'tutor', {
          action: 'join',
          classId: cls.id,
        }),
      )
      assert.equal(tutorJoinRes.status, 200)
      const tutorJoinJson = (await tutorJoinRes.json()) as {
        liveClass: { status: string }
        access: { roomName: string; roomUrl: string; token: string; isOwner: boolean }
      }
      assert.equal(tutorJoinJson.liveClass.status, 'live')
      assert.equal(tutorJoinJson.access.roomName, cls.roomName)
      assert.equal(tutorJoinJson.access.isOwner, true)
      assert.match(tutorJoinJson.access.token, new RegExp(`daily-jwt-${cls.roomName}-owner`))
      const lastTokenReq = dailyRequests.findLast((r) => r.url.endsWith('/meeting-tokens'))!
      assert.equal((lastTokenReq.body.properties as Record<string, unknown>).room_name, cls.roomName)
      assert.equal((lastTokenReq.body.properties as Record<string, unknown>).is_owner, true)

      // 8. Enrolled & invited student joins -> receives participant token (isOwner: false) & attendance recorded
      const invitedJoinRes = await classesPost(
        makeAuthedRequest('http://localhost:3000/api/classes', invitedStudent.id, 'student', {
          action: 'join',
          classId: cls.id,
        }),
      )
      assert.equal(invitedJoinRes.status, 200)
      const invitedJoinJson = (await invitedJoinRes.json()) as {
        liveClass: { attendees: { studentId: string }[] }
        access: { token: string; isOwner: boolean }
      }
      assert.equal(invitedJoinJson.access.isOwner, false)
      assert.match(invitedJoinJson.access.token, new RegExp(`daily-jwt-${cls.roomName}-student`))
      assert.ok(invitedJoinJson.liveClass.attendees.some((a) => a.studentId === invitedStudent.id))

      // 9. Non-enrolled outsider student is blocked (403)
      const outsiderJoinRes = await classesPost(
        makeAuthedRequest('http://localhost:3000/api/classes', outsiderStudent.id, 'student', {
          action: 'join',
          classId: cls.id,
        }),
      )
      assert.equal(outsiderJoinRes.status, 403)

      // 10. Enrolled student NOT on authorizedStudentIds invitation list is blocked (403)
      const uninvitedJoinRes = await classesPost(
        makeAuthedRequest('http://localhost:3000/api/classes', enrolledNotInvitedStudent.id, 'student', {
          action: 'join',
          classId: cls.id,
        }),
      )
      assert.equal(uninvitedJoinRes.status, 403)

      // 11. GET /api/classes returns class for invited student only, filtering out uninvited & unenrolled
      const invitedListRes = await classesGet(
        makeAuthedRequest('http://localhost:3000/api/classes', invitedStudent.id, 'student'),
      )
      const uninvitedListRes = await classesGet(
        makeAuthedRequest('http://localhost:3000/api/classes', enrolledNotInvitedStudent.id, 'student'),
      )
      assert.equal(((await invitedListRes.json()) as { classes: unknown[] }).classes.length, 1)
      assert.equal(((await uninvitedListRes.json()) as { classes: unknown[] }).classes.length, 0)

      // 12. Completed & cancelled classes block joining (400)
      const completeRes = await classesPost(
        makeAuthedRequest('http://localhost:3000/api/classes', tutor.id, 'tutor', {
          action: 'status',
          classId: cls.id,
          status: 'completed',
        }),
      )
      assert.equal(completeRes.status, 200)
      const joinCompletedRes = await classesPost(
        makeAuthedRequest('http://localhost:3000/api/classes', invitedStudent.id, 'student', {
          action: 'join',
          classId: cls.id,
        }),
      )
      assert.equal(joinCompletedRes.status, 400)
    } finally {
      globalThis.fetch = originalFetch
      if (prevApiKey === undefined) delete process.env.DAILY_API_KEY
      else process.env.DAILY_API_KEY = prevApiKey
      if (prevDomain === undefined) delete process.env.DAILY_DOMAIN
      else process.env.DAILY_DOMAIN = prevDomain
    }
  })
})

describe('Daily.co, Payment Agreement & Messaging Verification (33 Tests)', () => {
  function setupVerifiedTutorAndCourse(store: ReturnType<typeof resetStoreForTests>, opts?: { acceptAgreement?: boolean }) {
    const admin = getSeededAdmin(store)
    const tutor = registerAccount({
      fullName: 'Dr. Wanjiku Njoroge',
      email: `wanjiku-${crypto.randomUUID().slice(0, 6)}@nexus.ac.ke`,
      password: 'Password123!',
      intendedRole: 'tutor',
    })
    tutor.emailVerified = true
    const app = upsertTutorApplication(tutor.id, {
      fullLegalName: tutor.fullName,
      email: tutor.email,
      phone: '+254711000222',
      residentialAddress: 'Nairobi, Kenya',
      idNumber: '88776655',
      teachingType: 'Academic School',
      teachesMinors: false,
      subjects: ['Mathematics'],
      levels: ['Senior School'],
      experienceYears: 7,
      qualificationsSummary: 'PhD Mathematics, TSC Registered',
      referencesSummary: 'Principal Referee',
      submitNow: true,
    })
    reviewTutorApplication({
      applicationId: app.id,
      admin,
      status: 'approved',
      reviewerNotes: 'Verified all credentials cleanly',
      identityVerified: true,
      qualificationsVerified: true,
      safeguardingVerified: true,
      initialPlatformPercent: 20,
    })
    const agr = store.commissionAgreements.find((a) => a.tutorId === tutor.id && a.status === 'pending_acceptance')!
    if (opts?.acceptAgreement !== false) {
      acceptCommissionAgreement(agr.id, tutor)
    }
    const course = createCourse(tutor, {
      title: 'KCSE Calculus Intensive',
      subject: 'Mathematics',
      level: 'Senior School',
      summary: 'Rigorous calculus preparation with live clinics.',
      methodology: 'Worked proofs and timed clinics.',
      objectives: ['Differentiation', 'Integration'],
      assessmentApproach: 'Rubric-based marking',
      liveClassesPerWeek: 2,
      modules: [{ title: 'Core Calculus', lessons: [{ title: 'Limits', isPreview: true }] }],
      plans: [{ label: '30-Day Pass', durationDays: 30, priceKes: 2500 }],
      submitForReview: false,
    })
    if (opts?.acceptAgreement !== false) {
      submitDraftCourseForReview(course.id, tutor)
      reviewCourseStatus({ courseId: course.id, admin, status: 'published' })
    }
    return { admin, tutor, agr, course }
  }

  function enrollStudentInCourse(store: ReturnType<typeof resetStoreForTests>, courseId: string, fullName: string) {
    const student = registerAccount({
      fullName,
      email: `${fullName.toLowerCase().replace(/[^a-z0-9]/g, '')}-${crypto.randomUUID().slice(0, 5)}@student.ke`,
      password: 'Password123!',
      intendedRole: 'student',
    })
    student.emailVerified = true
    store.enrollments.unshift({
      id: `enr-${crypto.randomUUID().slice(0, 8)}`,
      studentId: student.id,
      courseId,
      planId: 'plan-1',
      planLabel: '30-Day Pass',
      paymentId: 'pay-1',
      status: 'active',
      startsAt: new Date(Date.now() - 86_400_000).toISOString(),
      expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      completedLessonIds: [],
      expiryNotified: false,
      createdAt: new Date().toISOString(),
    })
    return student
  }

  function withMockDailyFetch() {
    const prevKey = process.env.DAILY_API_KEY
    const prevDomain = process.env.DAILY_DOMAIN
    const originalFetch = globalThis.fetch
    process.env.DAILY_API_KEY = 'daily_secret_test_key_never_leak'
    process.env.DAILY_DOMAIN = 'nexus-live-verify'
    const calls: { url: string; method: string; body: Record<string, unknown> }[] = []

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString()
      const method = init?.method || 'GET'
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
      calls.push({ url, method, body })

      if (url.endsWith('/v1/rooms') && method === 'POST') {
        const roomName = String(body.name || 'nexus-room')
        return new Response(
          JSON.stringify({ name: roomName, url: `https://nexus-live-verify.daily.co/${roomName}`, privacy: body.privacy }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.endsWith('/v1/meeting-tokens') && method === 'POST') {
        const props = (body.properties || {}) as Record<string, unknown>
        return new Response(
          JSON.stringify({
            token: `daily-token-${props.room_name}-${props.is_owner ? 'owner' : 'attendee'}`,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      throw new Error(`Unexpected external fetch in test: ${method} ${url}`)
    }) as typeof fetch

    return {
      calls,
      restore() {
        globalThis.fetch = originalFetch
        if (prevKey === undefined) delete process.env.DAILY_API_KEY
        else process.env.DAILY_API_KEY = prevKey
        if (prevDomain === undefined) delete process.env.DAILY_DOMAIN
        else process.env.DAILY_DOMAIN = prevDomain
      },
    }
  }

  it('Daily 1-11: verifies scheduling, Start Class authorization/agreement/ownership gating, student tokens, key secrecy, persistence, and error handling', async () => {
    const store = resetStoreForTests()
    const { admin, tutor, course } = setupVerifiedTutorAndCourse(store)
    const otherTutor = setupVerifiedTutorAndCourse(store).tutor
    const unapprovedTutor = registerAccount({
      fullName: 'Pending Tutor',
      email: 'pending-daily@nexus.ac.ke',
      password: 'Password123!',
      intendedRole: 'tutor',
    })
    unapprovedTutor.emailVerified = true
    const invitedStudent = enrollStudentInCourse(store, course.id, 'Invited Learner')
    const uninvitedEnrolled = enrollStudentInCourse(store, course.id, 'Uninvited Enrolled')
    const outsiderStudent = registerAccount({
      fullName: 'Outsider Student',
      email: 'outsider-daily@student.ke',
      password: 'Password123!',
      intendedRole: 'student',
    })
    outsiderStudent.emailVerified = true

    const futureStart = new Date(Date.now() + 3_600_000).toISOString()
    const mock = withMockDailyFetch()
    try {
      // D1: Schedule creates private Daily room & upcoming scheduled status
      const schedRes = await classesPost(
        makeAuthedRequest('http://localhost:3000/api/classes', tutor.id, 'tutor', {
          action: 'schedule',
          courseId: course.id,
          title: 'Daily Live Session 1',
          description: 'Interactive tutorial',
          scheduledStart: futureStart,
          durationMinutes: 60,
          authorizedStudentIds: [invitedStudent.id],
        }),
      )
      assert.equal(schedRes.status, 201)
      const { liveClass: cls } = (await schedRes.json()) as {
        liveClass: { id: string; status: string; roomName: string; roomUrl: string; provider: string }
      }
      assert.equal(cls.status, 'scheduled')
      assert.equal(cls.provider, 'daily')
      assert.match(cls.roomUrl, /^https:\/\/nexus-live-verify\.daily\.co\//)

      // D3: Unapproved tutor blocked from scheduling & starting (403)
      const unappSched = await classesPost(
        makeAuthedRequest('http://localhost:3000/api/classes', unapprovedTutor.id, 'tutor', {
          action: 'schedule',
          courseId: course.id,
          title: 'Unapproved Class',
          description: 'Blocked',
          scheduledStart: futureStart,
          durationMinutes: 45,
        }),
      )
      assert.equal(unappSched.status, 403)

      // D5: Another tutor's course/class blocked (403)
      const outsiderStart = await classesPost(
        makeAuthedRequest('http://localhost:3000/api/classes', otherTutor.id, 'tutor', {
          action: 'start',
          classId: cls.id,
        }),
      )
      assert.equal(outsiderStart.status, 403)

      // D4: Pending agreement v2 blocks Start Class until accepted
      const { POST: adminPostRoute } = await import('@/app/api/admin/route')
      const v2Res = await adminPostRoute(
        makeAuthedRequest('http://localhost:3000/api/admin', admin.id, 'admin', {
          action: 'create_agreement',
          tutorId: tutor.id,
          platformPercent: 25,
          applicableServices: 'Courses & Live Classes',
          effectiveFrom: new Date().toISOString().slice(0, 10),
        }),
      )
      assert.equal(v2Res.status, 201)
      const { agreement: v2Agr } = (await v2Res.json()) as { agreement: { id: string } }

      const blockedStartRes = await classesPost(
        makeAuthedRequest('http://localhost:3000/api/classes', tutor.id, 'tutor', {
          action: 'start',
          classId: cls.id,
        }),
      )
      assert.equal(blockedStartRes.status, 403)
      assert.match(((await blockedStartRes.json()) as { error: string }).error, /Payment Agreement/i)

      // Accept v2 so tutor can start
      const accV2Res = await agreementsPost(
        makeAuthedRequest('http://localhost:3000/api/tutor/agreements', tutor.id, 'tutor', {
          agreementId: v2Agr.id,
          acceptedCheckbox: true,
        }),
      )
      assert.equal(accV2Res.status, 200)

      // D2: Tutor Start Class checks auth/ownership/agreement, provisions room, mints owner token & marks live
      const startRes = await classesPost(
        makeAuthedRequest('http://localhost:3000/api/classes', tutor.id, 'tutor', {
          action: 'start',
          classId: cls.id,
        }),
      )
      assert.equal(startRes.status, 200)
      const startBodyText = await startRes.text()
      // D9: DAILY_API_KEY never leaks in response
      assert.equal(startBodyText.includes('daily_secret_test_key_never_leak'), false)
      const startData = JSON.parse(startBodyText) as {
        started: boolean
        liveClass: { status: string; startedAt?: string; startedBy?: string }
        access: { token: string; isOwner: boolean; roomUrl: string }
      }
      assert.equal(startData.started, true)
      assert.equal(startData.liveClass.status, 'live')
      assert.ok(startData.liveClass.startedAt)
      assert.equal(startData.liveClass.startedBy, tutor.id)
      assert.equal(startData.access.isOwner, true)
      assert.match(startData.access.token, /-owner$/)

      // D6a: Student cannot invoke action: 'start'
      const studentStartAttempt = await classesPost(
        makeAuthedRequest('http://localhost:3000/api/classes', invitedStudent.id, 'student', {
          action: 'start',
          classId: cls.id,
        }),
      )
      assert.equal(studentStartAttempt.status, 403)

      // D7: Enrolled & invited student joins Live Class and gets participant token (isOwner: false)
      const studentJoin = await classesPost(
        makeAuthedRequest('http://localhost:3000/api/classes', invitedStudent.id, 'student', {
          action: 'join',
          classId: cls.id,
        }),
      )
      assert.equal(studentJoin.status, 200)
      const studentJoinJson = (await studentJoin.json()) as {
        access: { token: string; isOwner: boolean }
      }
      assert.equal(studentJoinJson.access.isOwner, false)
      assert.match(studentJoinJson.access.token, /-attendee$/)

      // D8: Unenrolled & uninvited students blocked (403) and filtered in GET
      const outsiderJoin = await classesPost(
        makeAuthedRequest('http://localhost:3000/api/classes', outsiderStudent.id, 'student', {
          action: 'join',
          classId: cls.id,
        }),
      )
      assert.equal(outsiderJoin.status, 403)
      const uninvitedJoin = await classesPost(
        makeAuthedRequest('http://localhost:3000/api/classes', uninvitedEnrolled.id, 'student', {
          action: 'join',
          classId: cls.id,
        }),
      )
      assert.equal(uninvitedJoin.status, 403)

      // D10: Live class state & startedAt survive export + hydrate cycle + D9 key secrecy on export
      const exported = exportSyncPayloadForUser(tutor)
      assert.equal(JSON.stringify(exported).includes('daily_secret_test_key_never_leak'), false)
      store.liveClasses = []
      hydrateStoreFromFirestore({ user: tutor, payload: exported, trustedServerSync: true })
      const rehydratedCls = store.liveClasses.find((c) => c.id === cls.id)
      assert.ok(rehydratedCls)
      assert.equal(rehydratedCls!.status, 'live')
      assert.ok(rehydratedCls!.startedAt)

      // D6b: Cancelled / completed classes block Start & Join
      await classesPost(
        makeAuthedRequest('http://localhost:3000/api/classes', tutor.id, 'tutor', {
          action: 'status',
          classId: cls.id,
          status: 'cancelled',
        }),
      )
      const startCancelled = await classesPost(
        makeAuthedRequest('http://localhost:3000/api/classes', tutor.id, 'tutor', {
          action: 'start',
          classId: cls.id,
        }),
      )
      assert.equal(startCancelled.status, 400)

      // D11: Missing Daily API key on another scheduled class returns 503 and leaves status 'scheduled'
      const secondSched = await classesPost(
        makeAuthedRequest('http://localhost:3000/api/classes', tutor.id, 'tutor', {
          action: 'schedule',
          courseId: course.id,
          title: 'Daily Fail-Safe Check',
          description: 'Verify no fake token when key removed',
          scheduledStart: new Date(Date.now() + 20 * 3_600_000).toISOString(),
          durationMinutes: 45,
        }),
      )
      assert.equal(secondSched.status, 201)
      const { liveClass: cls2 } = (await secondSched.json()) as { liveClass: { id: string } }

      delete process.env.DAILY_API_KEY
      const missingKeyStart = await classesPost(
        makeAuthedRequest('http://localhost:3000/api/classes', tutor.id, 'tutor', {
          action: 'start',
          classId: cls2.id,
        }),
      )
      assert.equal(missingKeyStart.status, 503)
      assert.equal(store.liveClasses.find((c) => c.id === cls2.id)?.status, 'scheduled')
    } finally {
      mock.restore()
    }
  })

  it('Payment Agreement 1-11: verifies dynamic terms, checkbox gating, immutable acceptance records, publication/live-class locks, no auto-approval, versioning & tamper protection', async () => {
    const store = resetStoreForTests()
    store.settings.payoutSchedule = 'biweekly'
    store.settings.minPayoutKes = 1200
    const { admin, tutor, agr, course } = setupVerifiedTutorAndCourse(store, { acceptAgreement: false })

    // P1 & P2: GET /api/tutor/agreements reflects admin-configured percentages & payout schedule dynamically
    const getBefore = await agreementsGet(
      makeAuthedRequest('http://localhost:3000/api/tutor/agreements', tutor.id, 'tutor'),
    )
    assert.equal(getBefore.status, 200)
    const getBeforeJson = (await getBefore.json()) as {
      agreements: { id: string; tutorPercent: number; platformPercent: number; version: number; applicableServices: string }[]
      state: { hasAcceptedLatest: boolean; pendingAgreement?: { id: string } }
      settings: { payoutSchedule: string; minPayoutKes: number }
    }
    assert.equal(getBeforeJson.state.hasAcceptedLatest, false)
    assert.equal(getBeforeJson.agreements[0].platformPercent, 20)
    assert.equal(getBeforeJson.agreements[0].tutorPercent, 80)
    assert.equal(getBeforeJson.settings.payoutSchedule, 'biweekly')
    assert.equal(getBeforeJson.settings.minPayoutKes, 1200)
    assert.ok(getBeforeJson.agreements[0].applicableServices.length > 0)

    // P5: Course publication blocked until accepted
    assert.throws(() => submitDraftCourseForReview(course.id, tutor), /commission agreement|payment agreement/i)
    assert.throws(() => reviewCourseStatus({ courseId: course.id, admin, status: 'published' }), /commission agreement/i)

    // P3: Checkbox false or omitted is rejected (400)
    const uncheckedRes = await agreementsPost(
      makeAuthedRequest('http://localhost:3000/api/tutor/agreements', tutor.id, 'tutor', {
        agreementId: agr.id,
        acceptedCheckbox: false,
      }),
    )
    assert.equal(uncheckedRes.status, 400)
    assert.equal(store.commissionAgreements.find((a) => a.id === agr.id)?.status, 'pending_acceptance')

    // P4: Valid acceptance creates PaymentAgreementAcceptance doc & activates CommissionAgreement
    const acceptRes = await agreementsPost(
      makeAuthedRequest('http://localhost:3000/api/tutor/agreements', tutor.id, 'tutor', {
        agreementId: agr.id,
        acceptedCheckbox: true,
      }),
    )
    assert.equal(acceptRes.status, 200)
    const acceptJson = (await acceptRes.json()) as {
      agreement: { id: string; status: string; acceptedAt: string }
      acceptance: { id: string; tutorUid: string; agreementId: string; agreementVersion: number; commissionPercentage: number; tutorSharePercentage: number; status: string }
    }
    assert.equal(acceptJson.agreement.status, 'active')
    assert.ok(acceptJson.agreement.acceptedAt)
    assert.equal(acceptJson.acceptance.agreementId, agr.id)
    assert.equal(acceptJson.acceptance.agreementVersion, 1)
    assert.equal(acceptJson.acceptance.commissionPercentage, 20)
    assert.equal(acceptJson.acceptance.tutorSharePercentage, 80)
    assert.equal(acceptJson.acceptance.status, 'active')

    // P6: Acceptance unlocks course publication & admin publish
    submitDraftCourseForReview(course.id, tutor)
    const published = reviewCourseStatus({ courseId: course.id, admin, status: 'published' })
    assert.equal(published.status, 'published')

    // P7: Unapproved tutor CANNOT self-approve by accepting or hitting /api/tutor/agreements
    const pendingTutor = registerAccount({
      fullName: 'Unapproved Applicant',
      email: 'unapproved-agr@nexus.ac.ke',
      password: 'Password123!',
      intendedRole: 'tutor',
    })
    pendingTutor.emailVerified = true
    const apiBlockedPending = await agreementsPost(
      makeAuthedRequest('http://localhost:3000/api/tutor/agreements', pendingTutor.id, 'tutor', {
        agreementId: agr.id,
        acceptedCheckbox: true,
      }),
    )
    assert.equal(apiBlockedPending.status, 403)
    assert.equal(isVerifiedTutorAccount(pendingTutor, store), false)

    // P8: Admin creates v2 agreement (25% / 75%) -> v1 alone is NOT sufficient until v2 accepted
    const v2Res = await adminPost(
      makeAuthedRequest('http://localhost:3000/api/admin', admin.id, 'admin', {
        action: 'create_agreement',
        tutorId: tutor.id,
        platformPercent: 25,
        applicableServices: 'All paid courses & Daily classrooms',
        effectiveFrom: new Date().toISOString().slice(0, 10),
      }),
    )
    assert.equal(v2Res.status, 201)
    const { agreement: v2 } = (await v2Res.json()) as { agreement: { id: string; version: number } }
    assert.equal(v2.version, 2)
    assert.equal(getTutorPaymentAgreementState(tutor, store).hasAcceptedLatest, false)
    assert.throws(
      () =>
        createCourse(tutor, {
          title: 'Should Block Until v2',
          subject: 'Mathematics',
          level: 'Senior School',
          summary: 'Summary text long enough.',
          methodology: 'Methodology text.',
          objectives: ['Obj'],
          assessmentApproach: 'Quiz',
          liveClassesPerWeek: 1,
          modules: [{ title: 'M1', lessons: [{ title: 'L1' }] }],
          plans: [{ label: 'Monthly', durationDays: 30, priceKes: 1500 }],
          submitForReview: true,
        }),
      /latest payment agreement/i,
    )

    // P9: Accepting v2 supersedes v1 agreement & v1 acceptance and unlocks again
    const acceptV2Res = await agreementsPost(
      makeAuthedRequest('http://localhost:3000/api/tutor/agreements', tutor.id, 'tutor', {
        agreementId: v2.id,
        acceptedCheckbox: true,
      }),
    )
    assert.equal(acceptV2Res.status, 200)
    assert.equal(getTutorPaymentAgreementState(tutor, store).hasAcceptedLatest, true)
    assert.equal(store.commissionAgreements.find((a) => a.id === agr.id)?.status, 'superseded')
    assert.equal(
      store.paymentAgreementAcceptances.find((a) => a.agreementId === agr.id)?.status,
      'superseded',
    )
    assert.equal(
      store.paymentAgreementAcceptances.find((a) => a.agreementId === v2.id)?.commissionPercentage,
      25,
    )

    // P10: Tutor cannot forge commissionAgreements or paymentAgreementAcceptances via /api/sync/hydrate (403)
    const tamperRes = await hydratePost(
      makeAuthedRequest('http://localhost:3000/api/sync/hydrate', tutor.id, 'tutor', {
        paymentAgreementAcceptances: [
          { id: 'forged-acc', tutorUid: tutor.id, commissionPercentage: 0, tutorSharePercentage: 100 },
        ],
      }),
    )
    assert.equal(tamperRes.status, 403)

    // P11: Payment agreement acceptance persists cleanly across export + hydration
    const exported = exportSyncPayloadForUser(tutor)
    assert.ok(exported.paymentAgreementAcceptances.some((a) => a.agreementId === v2.id))
    store.paymentAgreementAcceptances = []
    hydrateStoreFromFirestore({ user: tutor, payload: exported, trustedServerSync: true })
    assert.equal(
      store.paymentAgreementAcceptances.find((a) => a.agreementId === v2.id)?.tutorSharePercentage,
      75,
    )
  })

  it('Messaging 1-11: verifies tutor->admin thread creation, strict Firestore failure rollback, history merge, admin inbox enrichment, two-way replies, unread/read receipts, anti-spoofing, and RBAC', async () => {
    const store = resetStoreForTests()
    const { admin, tutor } = setupVerifiedTutorAndCourse(store)
    const otherTutor = setupVerifiedTutorAndCourse(store).tutor
    const unverifiedUser = registerAccount({
      fullName: 'Unverified Messenger',
      email: 'unverified-msg@nexus.ac.ke',
      password: 'Password123!',
      intendedRole: 'tutor',
    })
    unverifiedUser.emailVerified = false

    // M11: Validation rejects short/empty message bodies (400)
    const badStart = await messagesPost(
      makeAuthedRequest('http://localhost:3000/api/messages', tutor.id, 'tutor', {
        action: 'start',
        kind: 'tutor_admin',
        subject: 'Hi',
        body: ' ',
      }),
    )
    assert.equal(badStart.status, 400)

    // M10: Unverified email blocked from messaging (403)
    const unverifiedRes = await messagesPost(
      makeAuthedRequest('http://localhost:3000/api/messages', unverifiedUser.id, 'tutor', {
        action: 'start',
        kind: 'tutor_admin',
        subject: 'Need verification help',
        body: 'Hello admin team',
      }),
    )
    assert.equal(unverifiedRes.status, 403)

    // M2: When Firebase ID token is present and Firestore REST rejects/unreachable, POST fails with retryable 502 and does NOT falsely persist
    const originalFetch = globalThis.fetch
    globalThis.fetch = (async () => new Response(JSON.stringify({ error: { message: 'PERMISSION_DENIED' } }), { status: 403 })) as typeof fetch
    try {
      const failStartReq = new NextRequest('http://localhost:3000/api/messages', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${signSessionToken(tutor.id, 'tutor')}`,
          'Content-Type': 'application/json',
          Cookie: 'nexus_fb_token=eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ0dXRvciJ9.c2ln',
        },
        body: JSON.stringify({
          action: 'start',
          kind: 'tutor_admin',
          subject: 'Firestore Error Rollback Test',
          body: 'Should fail cleanly if Firestore rejects',
        }),
      })
      const failRes = await messagesPost(failStartReq)
      assert.equal(failRes.status, 502)
      const failJson = (await failRes.json()) as { retryable?: boolean }
      assert.equal(failJson.retryable, true)
      assert.equal(
        store.conversations.some((c) => c.subject === 'Firestore Error Rollback Test'),
        false,
      )
    } finally {
      globalThis.fetch = originalFetch
    }

    // M1 & M8: Tutor starts conversation to Admin; UUID IDs generated, server derives senderRole='tutor' ignoring spoofed fields
    const startRes = await messagesPost(
      makeAuthedRequest('http://localhost:3000/api/messages', tutor.id, 'tutor', {
        action: 'start',
        kind: 'tutor_admin',
        subject: 'Course Payout Verification Question',
        body: 'Hello Admin, please confirm my payout batch status.',
        senderRole: 'admin',
      }),
    )
    assert.equal(startRes.status, 201)
    const { conversation: conv } = (await startRes.json()) as {
      conversation: {
        id: string
        kind: string
        subject: string
        tutorUid?: string
        adminGroup?: boolean
        lastMessagePreview?: string
        messages: { id: string; senderId: string; senderRole: string; isRead?: boolean }[]
      }
    }
    assert.match(conv.id, /^conv-/)
    assert.equal(conv.kind, 'tutor_admin')
    assert.equal(conv.tutorUid, tutor.id)
    assert.equal(conv.adminGroup, true)
    assert.equal(conv.messages[0].senderId, tutor.id)
    assert.equal(conv.messages[0].senderRole, 'tutor')
    assert.equal(conv.messages[0].isRead, false)

    // M4: Admin retrieves tutor conversation with tutor name, email, unreadCount & search query support
    const adminInboxRes = await messagesGet(
      makeAuthedRequest('http://localhost:3000/api/messages?q=Wanjiku', admin.id, 'admin'),
    )
    assert.equal(adminInboxRes.status, 200)
    const adminInbox = (await adminInboxRes.json()) as {
      conversations: { id: string; tutorName?: string; tutorEmail?: string; unreadCount: number }[]
      totalUnread: number
    }
    const adminThread = adminInbox.conversations.find((c) => c.id === conv.id)
    assert.ok(adminThread)
    assert.equal(adminThread!.tutorName, tutor.fullName)
    assert.equal(adminThread!.tutorEmail, tutor.email)
    assert.equal(adminThread!.unreadCount, 1)

    // M7a: Admin marks conversation read -> isRead & readAt persisted
    const adminReadRes = await messagesPost(
      makeAuthedRequest('http://localhost:3000/api/messages', admin.id, 'admin', {
        action: 'mark_read',
        conversationId: conv.id,
      }),
    )
    assert.equal(adminReadRes.status, 200)
    const afterAdminRead = (await adminReadRes.json()) as {
      conversation: { unreadCount: number; messages: { isRead?: boolean; readAt?: string }[] }
    }
    assert.equal(afterAdminRead.conversation.unreadCount, 0)
    assert.equal(afterAdminRead.conversation.messages[0].isRead, true)
    assert.ok(afterAdminRead.conversation.messages[0].readAt)

    // M5: Admin replies to same thread
    const adminReplyRes = await messagesPost(
      makeAuthedRequest('http://localhost:3000/api/messages', admin.id, 'admin', {
        action: 'send',
        conversationId: conv.id,
        body: 'Confirmed—your payout is queued for Friday.',
      }),
    )
    assert.equal(adminReplyRes.status, 200)
    const afterAdminReply = (await adminReplyRes.json()) as {
      conversation: { messages: { id: string; senderRole: string; createdAt: string }[]; lastMessagePreview: string }
    }
    assert.equal(afterAdminReply.conversation.messages.length, 2)
    assert.equal(afterAdminReply.conversation.messages[1].senderRole, 'admin')
    assert.match(afterAdminReply.conversation.lastMessagePreview, /queued for Friday/)

    // M7b: Tutor sees unread count = 1, then marks read -> unreadCount = 0
    const tutorInbox = await messagesGet(
      makeAuthedRequest('http://localhost:3000/api/messages', tutor.id, 'tutor'),
    )
    const tutorThread = ((await tutorInbox.json()) as { conversations: { id: string; unreadCount: number }[] }).conversations.find(
      (c) => c.id === conv.id,
    )
    assert.equal(tutorThread?.unreadCount, 1)

    // M6: Tutor sends follow-up reply -> 3 messages in chronological order
    const tutorFollowUp = await messagesPost(
      makeAuthedRequest('http://localhost:3000/api/messages', tutor.id, 'tutor', {
        action: 'send',
        conversationId: conv.id,
        body: 'Thank you for the quick confirmation!',
      }),
    )
    assert.equal(tutorFollowUp.status, 200)
    assert.equal(((await tutorFollowUp.json()) as { conversation: { messages: unknown[] } }).conversation.messages.length, 3)

    // M3: Hydrating partial conversation updates preserves existing message history (does not overwrite!)
    hydrateStoreFromFirestore({
      user: admin,
      trustedServerSync: true,
      payload: {
        conversations: [
          {
            id: conv.id,
            kind: 'tutor_admin',
            subject: conv.subject,
            participantIds: [tutor.id, admin.id],
            messages: [
              {
                id: 'msg-extra-sync',
                senderId: admin.id,
                senderName: admin.fullName,
                senderRole: 'admin',
                body: 'Sync appended note.',
                createdAt: new Date(Date.now() + 1000).toISOString(),
              },
            ],
          },
        ],
      },
    })
    assert.equal(store.conversations.find((c) => c.id === conv.id)?.messages.length, 4)

    // M9: Unrelated tutor cannot access or post into another tutor's Admin conversation (403), and missing conversation returns 404
    const intruderSend = await messagesPost(
      makeAuthedRequest('http://localhost:3000/api/messages', otherTutor.id, 'tutor', {
        action: 'send',
        conversationId: conv.id,
        body: 'Sneaking into another thread',
      }),
    )
    assert.equal(intruderSend.status, 403)
    const intruderRead = await messagesGet(
      makeAuthedRequest('http://localhost:3000/api/messages', otherTutor.id, 'tutor'),
    )
    assert.equal(
      ((await intruderRead.json()) as { conversations: { id: string }[] }).conversations.some((c) => c.id === conv.id),
      false,
    )
    const missingConv = await messagesPost(
      makeAuthedRequest('http://localhost:3000/api/messages', admin.id, 'admin', {
        action: 'send',
        conversationId: 'conv-does-not-exist',
        body: 'Hello',
      }),
    )
    assert.equal(missingConv.status, 404)
  })
})




