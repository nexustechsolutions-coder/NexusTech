import { redirect } from 'next/navigation'
import { TutorClassesClient } from '@/components/portal/tutor-client'
import {
  getAuthenticatedUser,
  getTutorPaymentAgreementState,
  getUserIdsSet,
  isVerifiedTutorAccount,
} from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function TutorClassesPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  if (!isVerifiedTutorAccount(user, store)) redirect('/tutor/application')
  const userIds = getUserIdsSet(user)
  const courses = store.courses.filter((c) => userIds.has(c.tutorId))
  const classes = store.liveClasses.filter((c) => userIds.has(c.tutorId))
  const agreementState = getTutorPaymentAgreementState(user, store)

  const enrolledStudentsByCourse: Record<
    string,
    { studentId: string; studentName: string; email: string }[]
  > = {}
  for (const course of courses) {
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
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Live Classes & Daily.co Video</h1>
        <p className="text-sm text-muted-foreground">
          Schedule classes with Daily.co rooms, invite enrolled learners, start and host live sessions, and track attendance.
        </p>
      </div>
      <TutorClassesClient
        courses={courses}
        classes={classes}
        enrolledStudentsByCourse={enrolledStudentsByCourse}
        hasAcceptedAgreement={agreementState.hasAcceptedLatest}
      />
    </div>
  )
}
