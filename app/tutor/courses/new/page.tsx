import { redirect } from 'next/navigation'
import { TutorCourseCreatorClient } from '@/components/portal/tutor-client'
import { getAuthenticatedUser } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export default async function TutorNewCoursePage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  const tutor = store.tutorProfiles.find((t) => t.userId === user.id)
  const hasActiveAgreement = store.commissionAgreements.some(
    (a) => a.tutorId === user.id && a.status === 'active',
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
