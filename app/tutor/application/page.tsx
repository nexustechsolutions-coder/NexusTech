import { redirect } from 'next/navigation'
import { TutorApplicationClient } from '@/components/portal/tutor-client'
import {
  getAuthenticatedUser,
  getTutorApplicationForUser,
  isVerifiedTutorAccount,
} from '@/lib/server/domain'
import { createSignedFileToken } from '@/lib/server/signed-url'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function TutorApplicationPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')
  if (user.emailVerified === false && !user.roles.includes('admin')) {
    redirect('/verify-email?registered=tutor')
  }

  const store = getStore()
  const application = getTutorApplicationForUser(user.id, user.firebaseUid)
  const isVerifiedTutor = isVerifiedTutorAccount(user, store)

  if (isVerifiedTutor && !user.roles.includes('admin')) {
    redirect('/tutor/dashboard')
  }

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
          Complete your verification details below. Administrators review your credentials before unlocking Tutor Portal access.
        </p>
      </div>
      <TutorApplicationClient
        application={application}
        docTokens={docTokens}
        defaultFullName={user.fullName}
        defaultEmail={user.email}
        defaultPhone={user.phone || ''}
        isVerifiedTutor={isVerifiedTutor}
      />
    </div>
  )
}
