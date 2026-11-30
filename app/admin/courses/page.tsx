import { redirect } from 'next/navigation'
import { AdminCoursesClient, type AdminCourseTutorSummary } from '@/components/portal/admin-client'
import { getAuthenticatedUser } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function AdminCoursesPage() {
  const user = await getAuthenticatedUser()
  if (!user || !user.roles.includes('admin')) redirect('/login')

  const store = getStore()
  const tutorNames: Record<string, string> = {}
  const tutorMeta: Record<string, AdminCourseTutorSummary> = {}

  for (const t of store.tutorProfiles) {
    tutorNames[t.userId] = t.name
    const u = store.users.find((usr) => usr.id === t.userId || usr.firebaseUid === t.userId)
    const activeAg = store.commissionAgreements.find(
      (a) => a.tutorId === t.userId && a.status === 'active',
    )
    const pendingAg = store.commissionAgreements.find(
      (a) => a.tutorId === t.userId && a.status === 'pending_acceptance',
    )
    tutorMeta[t.userId] = {
      name: t.name,
      email: u?.email,
      verified: t.verified,
      suspended: t.suspended,
      agreementStatus: activeAg ? 'active' : pendingAg ? 'pending_acceptance' : 'none',
      tutorPercent: activeAg?.tutorPercent ?? pendingAg?.tutorPercent,
      platformPercent: activeAg?.platformPercent ?? pendingAg?.platformPercent,
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Course Governance & Approval</h1>
        <p className="text-sm text-muted-foreground">
          Inspect full course syllabus, pricing plans, tutor verification and active commission agreements before publishing or suspending courses.
        </p>
      </div>
      <AdminCoursesClient courses={store.courses} tutorNames={tutorNames} tutorMeta={tutorMeta} />
    </div>
  )
}
