import { redirect } from 'next/navigation'
import { formatDateShort } from '@/lib/format'
import { getAuthenticatedUser, getUserIdsSet, isVerifiedTutorAccount } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function TutorStudentsPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  if (!isVerifiedTutorAccount(user, store)) redirect('/tutor/application')
  const userIds = getUserIdsSet(user)
  const myCourses = store.courses.filter((c) => userIds.has(c.tutorId))
  const courseMap = new Map(myCourses.map((c) => [c.id, c]))
  const enrollments = store.enrollments.filter((e) => courseMap.has(e.courseId))

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Enrolled Students Roster</h1>
        <p className="text-sm text-muted-foreground">
          View learner progress, subscription validity and assessment performance across your courses.
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              <th className="p-4">Student</th>
              <th className="p-4">Course</th>
              <th className="p-4">Plan</th>
              <th className="p-4">Status</th>
              <th className="p-4">Lessons Done</th>
              <th className="p-4">Expires</th>
            </tr>
          </thead>
          <tbody>
            {enrollments.map((enr) => {
              const student = store.users.find((u) => u.id === enr.studentId)
              const course = courseMap.get(enr.courseId)
              const totalLessons = course?.modules.reduce((s, m) => s + m.lessons.length, 0) || 0
              return (
                <tr key={enr.id} className="border-b last:border-0">
                  <td className="p-4 font-medium">{student?.fullName || enr.studentId}</td>
                  <td className="p-4">{course?.title}</td>
                  <td className="p-4 text-muted-foreground">{enr.planLabel}</td>
                  <td className="p-4 capitalize">{enr.status}</td>
                  <td className="p-4 tabular-nums">{enr.completedLessonIds.length}/{totalLessons}</td>
                  <td className="p-4 text-muted-foreground">{formatDateShort(enr.expiresAt)}</td>
                </tr>
              )
            })}
            {!enrollments.length && (
              <tr>
                <td colSpan={6} className="p-8 text-center text-muted-foreground">No enrolled students yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
