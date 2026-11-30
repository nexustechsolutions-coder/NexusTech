import { redirect } from 'next/navigation'
import { AdminPortalSync } from '@/components/portal/admin-client'
import { DashboardShell } from '@/components/portal/dashboard-shell'
import { getAuthenticatedUser } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getAuthenticatedUser()
  if (!user) {
    redirect('/login?next=/admin/dashboard')
  }
  if (!user.roles.includes('admin')) {
    redirect(user.roles.includes('tutor') ? '/tutor/dashboard' : '/student/dashboard')
  }

  const store = getStore()
  const notifications = store.notifications.filter((n) => n.userId === user.id)

  return (
    <DashboardShell
      role="admin"
      userName={user.fullName}
      userEmail={user.email}
      userRoles={user.roles}
      notifications={notifications}
    >
      <AdminPortalSync />
      {children}
    </DashboardShell>
  )
}
