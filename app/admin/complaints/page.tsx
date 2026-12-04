import { AdminComplaintsClient } from '@/components/portal/admin-client'
import { requireAdminPage } from '@/lib/server/page-guards'
import { getStore } from '@/lib/server/store'

export default async function AdminComplaintsPage() {
  await requireAdminPage('/admin/complaints')
  const store = getStore()
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Complaints & Safeguarding Reports</h1>
        <p className="text-sm text-muted-foreground">
          Investigate billing, academic marking, tutor conduct and minor safeguarding issues.
        </p>
      </div>
      <AdminComplaintsClient complaints={store.complaints} />
    </div>
  )
}
