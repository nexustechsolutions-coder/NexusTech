import { redirect } from 'next/navigation'
import { TutorApplicationClient } from '@/components/portal/tutor-client'
import { getAuthenticatedUser } from '@/lib/server/domain'
import { createSignedFileToken } from '@/lib/server/signed-url'
import { getStore } from '@/lib/server/store'

export default async function TutorApplicationPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  const application = store.tutorApplications.find((a) => a.userId === user.id)
  const docTokens: Record<string, string> = {}
  if (application) {
    for (const d of application.documents) {
      docTokens[d.id] = createSignedFileToken('tutor_document', d.id, user.id, 600)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Tutor Verification Application</h1>
        <p className="text-sm text-muted-foreground">
          Identity documents, academic certificates and safeguarding records are strictly confidential and reviewed by platform administrators.
        </p>
      </div>
      <TutorApplicationClient
        application={application}
        docTokens={docTokens}
        defaultFullName={user.fullName}
        defaultEmail={user.email}
      />
    </div>
  )
}
