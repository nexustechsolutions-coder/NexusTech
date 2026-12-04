import { redirect } from 'next/navigation'
import { StudentMaterialsClient } from '@/components/portal/student-client'
import { getAuthenticatedUser, getUserIdsSet } from '@/lib/server/domain'
import { createSignedFileToken } from '@/lib/server/signed-url'
import { getStore } from '@/lib/server/store'

export default async function StudentMaterialsPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  const userIds = getUserIdsSet(user)
  const activeCourseIds = new Set(
    store.enrollments.filter((e) => userIds.has(e.studentId) && e.status === 'active').map((e) => e.courseId),
  )

  const materials = store.courseResources
    .filter((r) => r.isPublished && activeCourseIds.has(r.courseId))
    .map((resource) => {
      const course = store.courses.find((c) => c.id === resource.courseId)
      return {
        resource,
        courseTitle: course?.title || resource.courseId,
        signedToken: createSignedFileToken('course_resource', resource.id, user.id, 600),
      }
    })

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Protected Materials & Recorded Videos</h1>
        <p className="text-sm text-muted-foreground">
          Access notes, worksheets, revision papers and lesson videos via short-lived signed access.
        </p>
      </div>
      {materials.length ? (
        <StudentMaterialsClient materials={materials} />
      ) : (
        <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
          Enroll in a course to unlock protected materials and recorded videos.
        </div>
      )}
    </div>
  )
}
