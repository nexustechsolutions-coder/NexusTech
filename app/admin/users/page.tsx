import { AdminUsersClient } from '@/components/portal/admin-client'
import { sanitizeUser } from '@/lib/server/auth'
import { requireAdminPage } from '@/lib/server/page-guards'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function AdminUsersPage() {
  await requireAdminPage('/admin/users')
  const store = getStore()
  const safeUsers = store.users.map(sanitizeUser)

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">User Accounts & Access Control</h1>
        <p className="text-sm text-muted-foreground">Inspect roles and suspend or reinstate accounts with audit logging.</p>
      </div>
      <AdminUsersClient users={safeUsers} />
    </div>
  )
}
