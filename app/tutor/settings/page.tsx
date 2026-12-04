import Link from 'next/link'
import { redirect } from 'next/navigation'
import {
  getAuthenticatedUser,
  getTutorApplicationForUser,
  getUserIdsSet,
  isVerifiedTutorAccount,
} from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function TutorSettingsPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  if (!isVerifiedTutorAccount(user, store)) {
    redirect('/tutor/application')
  }
  const userIds = getUserIdsSet(user)
  const activeAgreement = store.commissionAgreements.find(
    (a) => userIds.has(a.tutorId) && a.status === 'active',
  )
  const application = getTutorApplicationForUser(user.id, user.firebaseUid)
  const isVerifiedTutor = true

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Tutor Account Settings</h1>
        <p className="text-sm text-muted-foreground">
          Summary of your verified educator status, payout schedule and public profile links.
        </p>
      </div>

      <div className="rounded-xl border bg-card p-6 text-sm">
        <dl className="grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">Account Name</dt>
            <dd className="font-medium">{user.fullName}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Email</dt>
            <dd className="font-medium">{user.email}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Verification Status</dt>
            <dd className="font-medium capitalize">{isVerifiedTutor ? 'Approved' : application?.status || 'Verified'}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Active Revenue Split</dt>
            <dd className="font-medium tabular-nums">
              {activeAgreement ? `${activeAgreement.tutorPercent}% Tutor / ${activeAgreement.platformPercent}% Platform (v${activeAgreement.version})` : 'Pending acceptance'}
            </dd>
          </div>
        </dl>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/tutor/profile" className="rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-foreground">
            Edit Public Profile
          </Link>
          <Link href="/tutor/earnings" className="rounded-lg border px-4 py-2 text-xs font-medium hover:bg-muted">
            Commission Agreements
          </Link>
          {!isVerifiedTutor ? (
            <Link href="/tutor/application" className="rounded-lg border px-4 py-2 text-xs font-medium hover:bg-muted">
              Verification Application
            </Link>
          ) : (
            <Link href="/tutor/dashboard" className="rounded-lg border px-4 py-2 text-xs font-medium hover:bg-muted">
              Open Tutor Workspace
            </Link>
          )}
        </div>
      </div>
    </div>
  )
}
