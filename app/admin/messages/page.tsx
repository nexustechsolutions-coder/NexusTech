import { AdminMessagesClient } from '@/components/portal/admin-client'
import { requireAdminPage } from '@/lib/server/page-guards'
import { getStore } from '@/lib/server/store'

export default async function AdminMessagesPage() {
  await requireAdminPage('/admin/messages')
  const store = getStore()
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Tutor & User Support Chat</h1>
        <p className="text-sm text-muted-foreground">Respond to tutor verification, curriculum and payout inquiries.</p>
      </div>
      <AdminMessagesClient conversations={store.conversations} />
    </div>
  )
}
