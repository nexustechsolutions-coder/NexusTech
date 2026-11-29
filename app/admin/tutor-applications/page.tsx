import { redirect } from 'next/navigation'
import { AdminApplicationsClient } from '@/components/portal/admin-client'
import { getAuthenticatedUser } from '@/lib/server/domain'
import { createSignedFileToken } from '@/lib/server/signed-url'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function AdminTutorApplicationsPage() {
  const user = await getAuthenticatedUser()
  if (!user || !user.roles.includes('admin')) redirect('/login')

  const store = getStore()
  const docTokens: Record<string, string> = {}
  for (const app of store.tutorApplications) {
    for (const d of app.documents) {
      docTokens[d.id] = createSignedFileToken('tutor_document', d.id, user.id, 600)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Tutor Verification Queue</h1>
        <p className="text-sm text-muted-foreground">
          Inspect confidential IDs, qualifications and safeguarding checks before granting verified tutor access.
        </p>
      </div>
      <AdminApplicationsClient applications={store.tutorApplications} docTokens={docTokens} />
    </div>
  )
}
