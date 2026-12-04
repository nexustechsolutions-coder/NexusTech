import { redirect } from 'next/navigation'
import { TutorCourseCreatorClient } from '@/components/portal/tutor-client'
import { getAuthenticatedUser, getUserIdsSet, isVerifiedTutorAccount } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function TutorNewCoursePage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  if (!isVerifiedTutorAccount(user, store)) {
    redirect('/tutor/application')
  }
  const userIds = getUserIdsSet(user)
  const tutor = store.tutorProfiles.find((t) => userIds.has(t.userId))
  const hasActiveAgreement = store.commissionAgreements.some(
    (a) => userIds.has(a.tutorId) && a.status === 'active',
  )

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Create a Course</h1>
        <p className="text-sm text-muted-foreground">
          Define learning objectives, modules, lessons and KES subscription plans.
        </p>
      </div>
      <TutorCourseCreatorClient
        hasActiveAgreement={hasActiveAgreement}
        isVerified={Boolean(tutor?.verified && !tutor.suspended)}
      />
    </div>
  )
}
