import { redirect } from 'next/navigation'
import { DashboardShell } from '@/components/portal/dashboard-shell'
import { getAuthenticatedUser, isVerifiedTutorAccount, refreshSubscriptionExpiries } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function StudentLayout({ children }: { children: React.ReactNode }) {
  const user = await getAuthenticatedUser()
  if (!user) {
    redirect('/login?next=/student/dashboard')
  }
  refreshSubscriptionExpiries()
  const store = getStore()
  const hasApp = store.tutorApplications.some((a) => a.userId === user.id)
  const hasTutorProfile = store.tutorProfiles.some((t) => t.userId === user.id)
  if (!user.roles.includes('admin') && (user.roles.includes('tutor') || hasApp || hasTutorProfile)) {
    redirect(isVerifiedTutorAccount(user, store) ? '/tutor/dashboard' : '/tutor/application')
  }
  const notifications = store.notifications.filter((n) => n.userId === user.id)

  return (
    <DashboardShell
      role="student"
      userName={user.fullName}
      userEmail={user.email}
      userRoles={user.roles}
      notifications={notifications}
    >
      {children}
    </DashboardShell>
  )
}
