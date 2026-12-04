import { AdminPaymentsClient } from '@/components/portal/admin-client'
import { requireAdminPage } from '@/lib/server/page-guards'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function AdminPaymentsPage() {
  await requireAdminPage('/admin/payments')
  const store = getStore()
  const namesById: Record<string, string> = {}
  for (const u of store.users) namesById[u.id] = u.fullName
  const coursesById: Record<string, string> = {}
  for (const c of store.courses) coursesById[c.id] = c.title

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Payments, Ledger & Refunds</h1>
        <p className="text-sm text-muted-foreground">
          Verify centralized transactions collected by Nexus E-Learning and issue audited refunds.
        </p>
      </div>
      <AdminPaymentsClient
        transactions={store.paymentTransactions}
        namesById={namesById}
        coursesById={coursesById}
      />
    </div>
  )
}
