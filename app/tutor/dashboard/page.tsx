import Link from 'next/link'
import { redirect } from 'next/navigation'
import { BookOpen, CalendarClock, ClipboardCheck, Handshake, Users, Wallet } from 'lucide-react'
import { TutorClassesClient, TutorPaymentAgreementPanel } from '@/components/portal/tutor-client'
import { formatKesMinor } from '@/lib/format'
import {
  getAuthenticatedUser,
  getTutorPaymentAgreementState,
  getUserIdsSet,
  isVerifiedTutorAccount,
} from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function TutorDashboardPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  if (!isVerifiedTutorAccount(user, store)) {
    redirect('/tutor/application')
  }
  const userIds = getUserIdsSet(user)
  const tutor = store.tutorProfiles.find((t) => userIds.has(t.userId))
  if (!tutor || !tutor.verified) {
    redirect('/tutor/application')
  }

  const myCourses = store.courses.filter((c) => userIds.has(c.tutorId))
  const myCourseIds = new Set(myCourses.map((c) => c.id))
  const activeStudents = store.enrollments.filter((e) => myCourseIds.has(e.courseId) && e.status === 'active')
  const myClasses = store.liveClasses.filter((c) => userIds.has(c.tutorId))
  const pendingMarking = store.assessmentAttempts.filter(
    (att) =>
      (att.status === 'submitted' || att.status === 'marked') &&
      store.assessments.some((a) => a.id === att.assessmentId && userIds.has(a.tutorId)),
  )

  const earnings = store.tutorEarnings.filter((e) => userIds.has(e.tutorId))
  const availableMinor = earnings.filter((e) => e.status === 'available').reduce((s, e) => s + e.tutorShareMinor, 0)
  const paidMinor = earnings.filter((e) => e.status === 'paid').reduce((s, e) => s + e.tutorShareMinor, 0)
  const agreementState = getTutorPaymentAgreementState(user, store)

  const enrolledStudentsByCourse: Record<
    string,
    { studentId: string; studentName: string; email: string }[]
  > = {}
  for (const course of myCourses) {
    const activeEnrollments = store.enrollments.filter(
      (e) => e.courseId === course.id && e.status === 'active',
    )
    const seen = new Set<string>()
    enrolledStudentsByCourse[course.id] = activeEnrollments
      .map((enr) => {
        const stu = store.users.find(
          (u) => u.id === enr.studentId || u.firebaseUid === enr.studentId,
        )
        return {
          studentId: enr.studentId,
          studentName: stu?.fullName || enr.studentId,
          email: stu?.email || '',
        }
      })
      .filter((item) => {
        if (seen.has(item.studentId)) return false
        seen.add(item.studentId)
        return true
      })
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{tutor.name} — Tutor Workspace</h1>
          <p className="text-sm text-muted-foreground">
            Manage courses, live classrooms, AI-assisted marking and weekly revenue-sharing payouts.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/tutor/classes" className="rounded-lg border px-4 py-2 text-sm font-medium hover:bg-muted">
            Live Classes
          </Link>
          <Link href="/tutor/courses/new" className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
            Create New Course
          </Link>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border bg-card p-5">
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Courses</span>
            <BookOpen className="size-4 text-brand-royal" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums">{myCourses.length}</p>
        </div>
        <div className="rounded-xl border bg-card p-5">
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Active Students</span>
            <Users className="size-4 text-brand-teal" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums">{activeStudents.length}</p>
        </div>
        <div className="rounded-xl border bg-card p-5">
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Pending Marking</span>
            <ClipboardCheck className="size-4 text-warning" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums">{pendingMarking.length}</p>
          <Link href="/tutor/marking" className="mt-1 inline-block text-xs font-medium text-brand-royal hover:underline">
            Review submissions
          </Link>
        </div>
        <div className="rounded-xl border bg-card p-5">
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Available Earnings</span>
            <Wallet className="size-4 text-success" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums">{formatKesMinor(availableMinor)}</p>
          <p className="text-xs text-muted-foreground tabular-nums">Paid: {formatKesMinor(paidMinor)}</p>
        </div>
      </div>

      <section id="platform-payment-agreement" className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Handshake className="size-5 text-brand-royal" />
            Platform Payment Agreement
          </h2>
          <Link href="/tutor/earnings" className="text-xs font-medium text-brand-royal hover:underline">
            Earnings & Payout Ledger
          </Link>
        </div>
        <TutorPaymentAgreementPanel
          agreements={agreementState.agreements}
          acceptances={agreementState.acceptances}
          payoutSchedule={store.settings.payoutSchedule}
          minPayoutKes={store.settings.minPayoutKes}
        />
      </section>

      <section id="live-classes" className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <CalendarClock className="size-5 text-brand-royal" />
            Live Classes
          </h2>
          <Link href="/tutor/classes" className="text-xs font-medium text-brand-royal hover:underline">
            Full Classroom Console
          </Link>
        </div>
        <TutorClassesClient
          courses={myCourses}
          classes={myClasses}
          enrolledStudentsByCourse={enrolledStudentsByCourse}
          hasAcceptedAgreement={agreementState.hasAcceptedLatest}
        />
      </section>

      <section className="rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Quick Actions</h2>
        <div className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 lg:grid-cols-5">
          <Link href="/tutor/classes" className="rounded-lg border p-3 hover:bg-muted">Schedule Live Class</Link>
          <Link href="/tutor/content" className="rounded-lg border p-3 hover:bg-muted">Upload Course Materials</Link>
          <Link href="/tutor/assessments" className="rounded-lg border p-3 hover:bg-muted">Create AI-Assisted Exam</Link>
          <Link href="/tutor/marking" className="rounded-lg border p-3 hover:bg-muted">Supervise Marking Queue</Link>
          <Link href="/tutor/messages" className="rounded-lg border p-3 hover:bg-muted">Messages & Admin Support</Link>
        </div>
      </section>
    </div>
  )
}
