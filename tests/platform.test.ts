import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { NextRequest } from 'next/server'
import { GET as getFileRoute } from '@/app/api/files/[token]/route'
import { POST as adminPost } from '@/app/api/admin/route'
import { calculateCommission } from '@/lib/finance/commission'
import { signSessionToken } from '@/lib/server/auth'
import {
  acceptCommissionAgreement,
  addCourseResource,
  authenticateUser,
  claimInitialAdmin,
  createAssessment,
  createCourse,
  getAuthenticatedUser,
  hasActiveEnrollment,
  initiateEnrollmentPayment,
  refreshSubscriptionExpiries,
  registerAccount,
  reviewCourseStatus,
  reviewMarkingAndOptionallyPublish,
  reviewTutorApplication,
  startAssessmentAttempt,
  submitAssessmentAttempt,
  upsertTutorApplication,
  verifyAndCompletePayment,
  verifyCertificatePublic,
} from '@/lib/server/domain'
import { createSignedFileToken } from '@/lib/server/signed-url'
import { resetStoreForTests } from '@/lib/server/store'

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

function setupLiveTutorAndCourse(store: ReturnType<typeof resetStoreForTests>) {
  const admin = claimInitialAdmin('AdminSecure!2026')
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
    const admin = claimInitialAdmin('AdminSecure!2026')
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
    const admin = claimInitialAdmin('AdminSecure!2026')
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
    const admin = claimInitialAdmin('AdminSecure!2026')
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
})
