import { redirect } from 'next/navigation'
import { DashboardShell, TutorVerificationShell } from '@/components/portal/dashboard-shell'
import { TutorPortalSync } from '@/components/portal/tutor-client'
import { getAuthenticatedUser, isVerifiedTutorAccount } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function TutorLayout({ children }: { children: React.ReactNode }) {
  const user = await getAuthenticatedUser()
  if (!user) {
    redirect('/login?next=/tutor/application')
  }
  if (user.emailVerified === false && !user.roles.includes('admin')) {
    redirect('/verify-email')
  }

  const store = getStore()
  const userIds = new Set([user.id, ...(user.firebaseUid ? [user.firebaseUid] : [])])
  const hasApp = store.tutorApplications.some((a) => userIds.has(a.userId))
  const hasTutorProfile = store.tutorProfiles.some((t) => userIds.has(t.userId))
  const isVerifiedTutor = isVerifiedTutorAccount(user, store)
  if (
    !user.roles.includes('admin') &&
    !isVerifiedTutor &&
    !user.roles.includes('tutor') &&
    user.activeRole !== 'tutor' &&
    !hasApp &&
    !hasTutorProfile
  ) {
    redirect('/student/dashboard')
  }

  const notifications = store.notifications.filter((n) => userIds.has(n.userId))

  if (!isVerifiedTutor) {
    return (
      <TutorVerificationShell
        userName={user.fullName}
        userEmail={user.email}
        notifications={notifications}
      >
        <TutorPortalSync />
        {children}
      </TutorVerificationShell>
    )
  }

  return (
    <DashboardShell
      role="tutor"
      userName={user.fullName}
      userEmail={user.email}
      userRoles={user.roles}
      notifications={notifications}
    >
      <TutorPortalSync />
      {children}
    </DashboardShell>
  )
}
