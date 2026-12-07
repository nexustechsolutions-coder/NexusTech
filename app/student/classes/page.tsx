import { redirect } from 'next/navigation'
import { StudentClassesClient } from '@/components/portal/student-client'
import { getAuthenticatedUser, getUserIdsSet } from '@/lib/server/domain'
import { createSignedFileToken } from '@/lib/server/signed-url'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function StudentClassesPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  const userIds = getUserIdsSet(user)
  const activeCourseIds = new Set(
    store.enrollments.filter((e) => userIds.has(e.studentId) && e.status === 'active').map((e) => e.courseId),
  )

  const classes = store.liveClasses
    .filter((cls) => {
      if (!activeCourseIds.has(cls.courseId)) return false
      if (Array.isArray(cls.authorizedStudentIds) && cls.authorizedStudentIds.length > 0) {
        return cls.authorizedStudentIds.some((id) => userIds.has(id))
      }
      return true
    })
    .map((cls) => {
      const course = store.courses.find((c) => c.id === cls.courseId)
      const tutor = store.tutorProfiles.find((t) => t.userId === cls.tutorId)
      const recRes = cls.recordingPath
        ? store.courseResources.find((r) => r.courseId === cls.courseId && r.kind === 'video')
        : undefined
      return {
        cls,
        courseTitle: course?.title || cls.courseId,
        tutorName: tutor?.name || 'Tutor',
        recordingToken: recRes ? createSignedFileToken('course_resource', recRes.id, user.id, 600) : undefined,
      }
    })

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Live Classes & Recordings</h1>
        <p className="text-sm text-muted-foreground">
          Join scheduled video classrooms directly or review completed session recordings.
        </p>
      </div>
      {classes.length ? (
        <StudentClassesClient classes={classes} />
      ) : (
        <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
          No live classes available for your active enrollments.
        </div>
      )}
    </div>
  )
}
