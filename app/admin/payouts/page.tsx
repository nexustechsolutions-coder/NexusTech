import { AdminPayoutsClient } from '@/components/portal/admin-client'
import { requireAdminPage } from '@/lib/server/page-guards'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function AdminPayoutsPage() {
  await requireAdminPage('/admin/payouts')
  const store = getStore()
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Weekly Payouts & Reconciliation</h1>
        <p className="text-sm text-muted-foreground">
          Generate weekly tutor payout batches and reconcile only after entering verified bank/M-Pesa transfer references.
        </p>
      </div>
      <AdminPayoutsClient batches={store.payoutBatches} />
    </div>
  )
}
