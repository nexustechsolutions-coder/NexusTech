import { redirect } from 'next/navigation'
import { TutorContentClient } from '@/components/portal/tutor-client'
import { getAuthenticatedUser, getUserIdsSet, isVerifiedTutorAccount } from '@/lib/server/domain'
import { createSignedFileToken } from '@/lib/server/signed-url'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function TutorContentPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  if (!isVerifiedTutorAccount(user, store)) redirect('/tutor/application')
  const userIds = getUserIdsSet(user)
  const courses = store.courses.filter((c) => userIds.has(c.tutorId))
  const courseIds = new Set(courses.map((c) => c.id))
  const resources = store.courseResources.filter((r) => courseIds.has(r.courseId))
  const tokens: Record<string, string> = {}
  for (const r of resources) {
    tokens[r.id] = createSignedFileToken('course_resource', r.id, user.id, 600)
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Course Content & Protected Videos</h1>
        <p className="text-sm text-muted-foreground">
          Upload study notes, worksheets and recorded lessons delivered via short-lived signed access tokens.
        </p>
      </div>
      <TutorContentClient courses={courses} resources={resources} tokens={tokens} />
    </div>
  )
}
