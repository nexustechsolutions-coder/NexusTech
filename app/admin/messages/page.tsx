import { AdminMessagesClient } from '@/components/portal/admin-client'
import { requireAdminPage } from '@/lib/server/page-guards'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function AdminMessagesPage() {
  await requireAdminPage('/admin/messages')
  const store = getStore()

  const tutorDirectory: Record<string, { fullName: string; email: string }> = {}
  for (const u of store.users) {
    if (u.roles.includes('tutor') && !u.roles.includes('admin')) {
      tutorDirectory[u.id] = { fullName: u.fullName, email: u.email }
      if (u.firebaseUid) {
        tutorDirectory[u.firebaseUid] = { fullName: u.fullName, email: u.email }
      }
    }
  }

  const conversations = [...store.conversations].sort(
    (a, b) =>
      new Date(b.lastMessageAt || b.createdAt).getTime() -
      new Date(a.lastMessageAt || a.createdAt).getTime(),
  )

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Tutor & User Support Chat</h1>
        <p className="text-sm text-muted-foreground">
          Respond to tutor verification, curriculum, live classroom, and payout inquiries.
        </p>
      </div>
      <AdminMessagesClient conversations={conversations} tutorDirectory={tutorDirectory} />
    </div>
  )
}
