import { redirect } from 'next/navigation'
import { DashboardShell } from '@/components/portal/dashboard-shell'
import { getAuthenticatedUser, refreshSubscriptionExpiries } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export default async function StudentLayout({ children }: { children: React.ReactNode }) {
  const user = await getAuthenticatedUser()
  if (!user) {
    redirect('/login?next=/student/dashboard')
  }
  refreshSubscriptionExpiries()
  const store = getStore()
  const notifications = store.notifications.filter((n) => n.userId === user.id)

  return (
    <DashboardShell
      role="student"
      userName={user.fullName}
      userEmail={user.email}
      notifications={notifications}
    >
      {children}
    </DashboardShell>
  )
}
