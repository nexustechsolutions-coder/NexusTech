import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { CoursePlayerClient } from '@/components/portal/student-client'
import { formatDateShort } from '@/lib/format'
import {
  getAuthenticatedUser,
  getUserIdsSet,
  hasActiveEnrollment,
} from '@/lib/server/domain'
import { createSignedFileToken } from '@/lib/server/signed-url'
import { getStore } from '@/lib/server/store'

export default async function StudentCourseClassroomPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const { id } = await params
  const store = getStore()
  const course = store.courses.find((c) => c.id === id)
  if (!course) notFound()

  const userIds = getUserIdsSet(user)
  const active = Array.from(userIds).some((uid) => hasActiveEnrollment(uid, course.id))
  if (!active) {
    return (
      <div className="rounded-2xl border bg-card p-8 text-center">
        <h1 className="text-xl font-bold">Active subscription required</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Your enrollment in {course.title} is inactive or expired. Renew to regain access to protected notes, live classes and exams.
        </p>
        <Link href={`/courses/${course.id}`} className="mt-4 inline-block rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
          View Plans & Renew
        </Link>
      </div>
    )
  }

  const enrollment = store.enrollments.find(
    (e) => userIds.has(e.studentId) && e.courseId === course.id && e.status === 'active',
  )!
  const tutor = store.tutorProfiles.find((t) => t.userId === course.tutorId)
  const resources = store.courseResources.filter((r) => r.courseId === course.id && r.isPublished)
  const resourcesWithTokens = resources.map((resource) => ({
    resource,
    signedToken: createSignedFileToken('course_resource', resource.id, user.id, 600),
  }))

  const questions = store.courseQuestions.filter(
    (q) => q.courseId === course.id && (userIds.has(q.studentId) || q.isSharedWithClass),
  )
  const existingReview = store.tutorReviews.find((r) => r.courseId === course.id && userIds.has(r.studentId))

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-xs text-muted-foreground">
          {course.subject} · {course.level} · Subscription valid until {formatDateShort(enrollment.expiresAt)}
        </p>
        <h1 className="mt-1 text-2xl font-bold">{course.title}</h1>
        <p className="text-sm text-muted-foreground">Tutor: {tutor?.name}</p>
      </div>

      <CoursePlayerClient
        course={course}
        completedLessonIds={enrollment.completedLessonIds}
        resourcesWithTokens={resourcesWithTokens}
        questions={questions}
        existingReview={existingReview}
        tutorId={course.tutorId}
        tutorName={tutor?.name || 'Tutor'}
      />
    </div>
  )
}
