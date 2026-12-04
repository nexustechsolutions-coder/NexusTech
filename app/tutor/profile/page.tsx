import { redirect } from 'next/navigation'
import { TutorProfileEditorClient } from '@/components/portal/tutor-client'
import { getAuthenticatedUser, getUserIdsSet, isVerifiedTutorAccount } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function TutorProfilePage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  if (!isVerifiedTutorAccount(user, store)) redirect('/tutor/application')
  const userIds = getUserIdsSet(user)
  const profile = store.tutorProfiles.find((t) => userIds.has(t.userId))
  if (!profile) redirect('/tutor/application')

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Public Educator Profile</h1>
        <p className="text-sm text-muted-foreground">
          Update how students and guardians view your headline, teaching philosophy, qualifications and availability.
        </p>
      </div>
      <TutorProfileEditorClient profile={profile} />
    </div>
  )
}
