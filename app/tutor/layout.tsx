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

  const store = getStore()
  const hasApp = store.tutorApplications.some((a) => a.userId === user.id)
  const hasTutorProfile = store.tutorProfiles.some((t) => t.userId === user.id)
  if (!user.roles.includes('admin') && !user.roles.includes('tutor') && !hasApp && !hasTutorProfile) {
    redirect('/student/dashboard')
  }

  const isVerifiedTutor = isVerifiedTutorAccount(user, store)
  const notifications = store.notifications.filter((n) => n.userId === user.id)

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
