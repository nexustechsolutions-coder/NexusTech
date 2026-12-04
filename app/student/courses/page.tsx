import Link from 'next/link'
import { redirect } from 'next/navigation'
import { CourseCard } from '@/components/marketplace/course-card'
import { formatDateShort } from '@/lib/format'
import {
  getAuthenticatedUser,
  getRecommendedCoursesForStudent,
  getUserIdsSet,
} from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export default async function StudentCoursesPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  const userIds = getUserIdsSet(user)
  const enrollments = store.enrollments.filter((e) => userIds.has(e.studentId))
  const recommended = getRecommendedCoursesForStudent(user.id, 3)

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">My Courses & Subscriptions</h1>
          <p className="text-sm text-muted-foreground">
            Open active course classrooms or renew expired subscriptions.
          </p>
        </div>
        <Link href="/explore" className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
          Browse More Courses
        </Link>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        {enrollments.map((enr) => {
          const course = store.courses.find((c) => c.id === enr.courseId)
          if (!course) return null
          const tutor = store.tutorProfiles.find((t) => t.userId === course.tutorId)
          const totalLessons = course.modules.reduce((sum, m) => sum + m.lessons.length, 0)
          const pct = totalLessons ? Math.round((enr.completedLessonIds.length / totalLessons) * 100) : 0
          const isActive = enr.status === 'active'

          return (
            <div key={enr.id} className="flex flex-col justify-between gap-4 rounded-2xl border bg-card p-5">
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{course.subject} · {course.level}</span>
                  <span className={`font-semibold capitalize ${isActive ? 'text-success' : 'text-destructive'}`}>
                    {enr.status}
                  </span>
                </div>
                <h2 className="text-lg font-semibold">{course.title}</h2>
                <p className="text-xs text-muted-foreground">
                  Tutor: {tutor?.name} · {enr.planLabel} · {isActive ? 'Valid until' : 'Expired'} {formatDateShort(enr.expiresAt)}
                </p>

                <div className="mt-2">
                  <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                    <span>Completion</span>
                    <span>{pct}% ({enr.completedLessonIds.length}/{totalLessons} lessons)</span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
                    <div className="h-full bg-brand-teal" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between border-t pt-3">
                {isActive ? (
                  <Link
                    href={`/student/courses/${course.id}`}
                    className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
                  >
                    Open Course Classroom
                  </Link>
                ) : (
                  <Link
                    href={`/courses/${course.id}`}
                    className="rounded-lg border px-4 py-2 text-sm font-medium text-brand-royal hover:bg-muted"
                  >
                    Renew Subscription
                  </Link>
                )}
                <Link href={`/courses/${course.id}`} className="text-xs text-muted-foreground hover:underline">
                  Course Overview
                </Link>
              </div>
            </div>
          )
        })}
        {!enrollments.length && (
          <div className="rounded-2xl border bg-card p-8 text-center md:col-span-2">
            <p className="font-medium">You have not enrolled in any courses yet.</p>
            <Link href="/explore" className="mt-3 inline-block text-sm font-medium text-brand-royal hover:underline">
              Explore verified courses
            </Link>
          </div>
        )}
      </div>

      {recommended.length > 0 && (
        <section className="flex flex-col gap-4">
          <h2 className="text-lg font-bold">Recommended Courses</h2>
          <div className="grid gap-6 md:grid-cols-3">
            {recommended.map((c) => (
              <CourseCard
                key={c.id}
                course={{
                  ...c,
                  modules: c.modules.map((m) => ({
                    title: m.title,
                    lessons: m.lessons.map((l) => l.title),
                  })),
                }}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
