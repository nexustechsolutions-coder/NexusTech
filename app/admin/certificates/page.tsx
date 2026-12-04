import { AdminCertificatesClient } from '@/components/portal/admin-client'
import { sanitizeUser } from '@/lib/server/auth'
import { requireAdminPage } from '@/lib/server/page-guards'
import { getStore } from '@/lib/server/store'

export default async function AdminCertificatesPage() {
  await requireAdminPage('/admin/certificates')
  const store = getStore()
  const students = store.users.filter((u) => u.roles.includes('student')).map(sanitizeUser)

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Certificates Management</h1>
        <p className="text-sm text-muted-foreground">
          Issue official verifiable Nexus E-Learning certificates or revoke compromised records.
        </p>
      </div>
      <AdminCertificatesClient certificates={store.certificates} students={students} courses={store.courses} />
    </div>
  )
}
