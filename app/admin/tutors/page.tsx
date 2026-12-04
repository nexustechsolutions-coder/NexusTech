import { AdminTutorsClient } from '@/components/portal/admin-client'
import { requireAdminPage } from '@/lib/server/page-guards'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function AdminTutorsPage() {
  await requireAdminPage('/admin/tutors')
  const store = getStore()
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Verified Tutors Directory</h1>
        <p className="text-sm text-muted-foreground">Manage approved educators and suspend or reinstate profiles.</p>
      </div>
      <AdminTutorsClient tutors={store.tutorProfiles} />
    </div>
  )
}
