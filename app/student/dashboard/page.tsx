import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Award, BookOpen, CalendarClock, ClipboardCheck, FileBadge2, Megaphone, Sparkles } from 'lucide-react'
import { CourseCard } from '@/components/marketplace/course-card'
import { formatDateShort, formatDateTime } from '@/lib/format'
import {
  getAuthenticatedUser,
  getRecommendedCoursesForStudent,
  getUserIdsSet,
} from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export default async function StudentDashboardPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  const userIds = getUserIdsSet(user)
  const enrollments = store.enrollments.filter((e) => userIds.has(e.studentId))
  const activeEnrollments = enrollments.filter((e) => e.status === 'active')
  const activeCourseIds = new Set(activeEnrollments.map((e) => e.courseId))

  const upcomingClasses = store.liveClasses
    .filter((c) => {
      if (!activeCourseIds.has(c.courseId)) return false
      if (c.status !== 'scheduled' && c.status !== 'live') return false
      if (Array.isArray(c.authorizedStudentIds) && c.authorizedStudentIds.length > 0) {
        return c.authorizedStudentIds.some((id) => userIds.has(id))
      }
      return true
    })
    .slice(0, 4)

  const announcements = store.announcements
    .filter((a) => activeCourseIds.has(a.courseId))
    .slice(0, 4)

  const pendingAssessments = store.assessments.filter(
    (a) =>
      a.isPublished &&
      activeCourseIds.has(a.courseId) &&
      !store.assessmentAttempts.some((att) => att.assessmentId === a.id && userIds.has(att.studentId) && att.status !== 'in_progress'),
  )

  const publishedResults = store.assessmentAttempts
    .filter((att) => userIds.has(att.studentId) && att.status === 'published')
    .slice(0, 4)

  const achievements = store.studentAchievements.filter((a) => userIds.has(a.studentId))
  const certificates = store.certificates.filter((c) => userIds.has(c.studentId) && !c.isRevoked)
  const recommended = getRecommendedCoursesForStudent(user.id, 3)

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">Welcome back, {user.fullName}</h1>
        <p className="text-sm text-muted-foreground">
          Track active courses, upcoming live classes, assessments, results and certificates.
        </p>
      </div>

      <section aria-label="Learning summary" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border bg-card p-5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Active Courses</span>
            <BookOpen className="size-4 text-brand-royal" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums">{activeEnrollments.length}</p>
          <Link href="/student/courses" className="mt-2 inline-block text-xs font-medium text-brand-royal hover:underline">
            Open courses
          </Link>
        </div>

        <div className="rounded-xl border bg-card p-5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Pending Assessments</span>
            <ClipboardCheck className="size-4 text-warning" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums">{pendingAssessments.length}</p>
          <Link href="/student/assessments" className="mt-2 inline-block text-xs font-medium text-brand-royal hover:underline">
            Take assessments
          </Link>
        </div>

        <div className="rounded-xl border bg-card p-5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Certificates Earned</span>
            <FileBadge2 className="size-4 text-brand-teal" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums">{certificates.length}</p>
          <Link href="/student/certificates" className="mt-2 inline-block text-xs font-medium text-brand-royal hover:underline">
            View certificates
          </Link>
        </div>

        <div className="rounded-xl border bg-card p-5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Appreciation Tokens</span>
            <Award className="size-4 text-success" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums">{achievements.length}</p>
          <Link href="/student/achievements" className="mt-2 inline-block text-xs font-medium text-brand-royal hover:underline">
            View achievements
          </Link>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border bg-card p-5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-semibold">
              <CalendarClock className="size-4 text-brand-royal" aria-hidden="true" />
              Upcoming Live Classes
            </h2>
            <Link href="/student/classes" className="text-xs font-medium text-brand-royal hover:underline">
              View all
            </Link>
          </div>
          <div className="mt-4 flex flex-col gap-3">
            {upcomingClasses.map((cls) => {
              const course = store.courses.find((c) => c.id === cls.courseId)
              return (
                <div key={cls.id} className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
                  <div>
                    <p className="font-medium">{cls.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {course?.title} · {formatDateTime(cls.scheduledStart)}
                    </p>
                  </div>
                  <Link
                    href="/student/classes"
                    className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground"
                  >
                    {cls.status === 'live' ? 'Join Live' : 'Classroom'}
                  </Link>
                </div>
              )
            })}
            {!upcomingClasses.length && (
              <p className="text-sm text-muted-foreground">No upcoming live classes scheduled for your courses.</p>
            )}
          </div>
        </section>

        <section className="rounded-xl border bg-card p-5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-semibold">
              <Megaphone className="size-4 text-brand-teal" aria-hidden="true" />
              Course Announcements & Recent Results
            </h2>
            <Link href="/student/results" className="text-xs font-medium text-brand-royal hover:underline">
              Result slips
            </Link>
          </div>
          <div className="mt-4 flex flex-col gap-3">
            {publishedResults.map((att) => {
              const asm = store.assessments.find((a) => a.id === att.assessmentId)
              return (
                <div key={att.id} className="flex items-center justify-between rounded-lg bg-secondary/60 p-3 text-sm">
                  <div>
                    <p className="font-medium">{asm?.title}</p>
                    <p className="text-xs text-muted-foreground">Published {att.publishedAt ? formatDateShort(att.publishedAt) : ''}</p>
                  </div>
                  <span className="font-semibold text-brand-royal tabular-nums">
                    {att.percentage}% · Grade {att.grade}
                  </span>
                </div>
              )
            })}
            {announcements.map((ann) => (
              <div key={ann.id} className="rounded-lg border p-3 text-sm">
                <p className="text-xs text-muted-foreground">{ann.courseTitle} · {formatDateShort(ann.createdAt)}</p>
                <p className="font-medium">{ann.title}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{ann.body}</p>
              </div>
            ))}
          </div>
        </section>
      </div>

      {recommended.length > 0 && (
        <section className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <Sparkles className="size-4 text-brand-royal" aria-hidden="true" />
              Recommended For You
            </h2>
            <Link href="/explore" className="text-sm font-medium text-brand-royal hover:underline">
              Explore all courses
            </Link>
          </div>
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {recommended.map((course) => (
              <CourseCard
                key={course.id}
                course={{
                  ...course,
                  modules: course.modules.map((m) => ({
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
