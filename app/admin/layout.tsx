import { AdminPortalSync } from '@/components/portal/admin-client'
import { DashboardShell } from '@/components/portal/dashboard-shell'
import { getUserIdsSet } from '@/lib/server/domain'
import { requireAdminPage } from '@/lib/server/page-guards'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdminPage('/admin/dashboard')
  const store = getStore()
  const userIds = getUserIdsSet(user)
  const notifications = store.notifications.filter((n) => userIds.has(n.userId))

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
