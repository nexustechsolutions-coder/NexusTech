import { redirect } from 'next/navigation'
import { StudentSettingsClient } from '@/components/portal/student-client'
import { getAuthenticatedUser, getUserIdsSet } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export default async function StudentSettingsPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  const userIds = getUserIdsSet(user)
  const profile = store.studentProfiles.find((s) => userIds.has(s.userId)) || {
    userId: user.id,
    educationLevel: 'Senior School' as const,
    learningInterests: ['Mathematics'],
    isMinor: false,
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Profile & Guardian Consent Settings</h1>
        <p className="text-sm text-muted-foreground">
          Update your contact information, education level, learning interests and safeguarding consent.
        </p>
      </div>
      <StudentSettingsClient fullName={user.fullName} phone={user.phone} profile={profile} />
    </div>
  )
}
