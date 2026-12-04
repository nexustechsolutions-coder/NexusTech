import { AdminCommissionsClient } from '@/components/portal/admin-client'
import { requireAdminPage } from '@/lib/server/page-guards'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function AdminCommissionsPage() {
  await requireAdminPage('/admin/commissions')
  const store = getStore()
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Tutor Commission Agreements</h1>
        <p className="text-sm text-muted-foreground">
          Configure and issue versioned revenue-sharing agreements. Tutors must explicitly accept before paid publication.
        </p>
      </div>
      <AdminCommissionsClient tutors={store.tutorProfiles} agreements={store.commissionAgreements} />
    </div>
  )
}
