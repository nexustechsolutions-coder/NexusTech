import Link from 'next/link'
import { BookOpen, CreditCard, GraduationCap, ShieldAlert, UserCheck, Users, Wallet } from 'lucide-react'
import { formatDateTime, formatKesMinor } from '@/lib/format'
import { requireAdminPage } from '@/lib/server/page-guards'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function AdminDashboardPage() {
  await requireAdminPage('/admin/dashboard')
  const store = getStore()
  const studentsCount = store.users.filter((u) => u.roles.includes('student')).length
  const approvedTutors = store.tutorProfiles.filter((t) => t.verified && !t.suspended).length
  const pendingApps = store.tutorApplications.filter(
    (a) => a.status === 'submitted' || a.status === 'under_review' || a.status === 'info_required',
  ).length
  const publishedCourses = store.courses.filter((c) => c.status === 'published').length
  const activeSubs = store.enrollments.filter((e) => e.status === 'active').length
  const grossRevenueMinor = store.paymentTransactions
    .filter((p) => p.status === 'succeeded')
    .reduce((s, p) => s + p.amountMinor, 0)
  const platformShareMinor = store.platformLedger
    .filter((l) => l.entryType === 'commission_credit')
    .reduce((s, l) => s + l.amountMinor, 0)
  const pendingPayoutMinor = store.tutorEarnings
    .filter((e) => e.status === 'available')
    .reduce((s, e) => s + e.tutorShareMinor, 0)

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-bold">Nexus E-Learning Control Centre</h1>
        <p className="text-sm text-muted-foreground">
          Full oversight of tutor verification, course governance, centralized payments, commission splits and payouts.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border bg-card p-5">
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Pending Tutor Verifications</span>
            <UserCheck className="size-4 text-warning" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums">{pendingApps}</p>
          <Link href="/admin/tutor-applications" className="mt-1 inline-block text-xs font-medium text-brand-royal hover:underline">
            Review applications
          </Link>
        </div>

        <div className="rounded-xl border bg-card p-5">
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Verified Tutors / Students</span>
            <GraduationCap className="size-4 text-brand-royal" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums">{approvedTutors} / {studentsCount}</p>
          <p className="text-xs text-muted-foreground tabular-nums">{publishedCourses} published courses · {activeSubs} active subs</p>
        </div>

        <div className="rounded-xl border bg-card p-5">
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Gross Collected Revenue</span>
            <CreditCard className="size-4 text-brand-teal" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums">{formatKesMinor(grossRevenueMinor)}</p>
          <p className="text-xs text-muted-foreground tabular-nums">Platform commission: {formatKesMinor(platformShareMinor)}</p>
        </div>

        <div className="rounded-xl border bg-card p-5">
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Unbatched Tutor Payouts</span>
            <Wallet className="size-4 text-success" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums">{formatKesMinor(pendingPayoutMinor)}</p>
          <Link href="/admin/payouts" className="mt-1 inline-block text-xs font-medium text-brand-royal hover:underline">
            Manage weekly payouts
          </Link>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border bg-card p-5">
          <h2 className="font-semibold">Recent Audit Trail</h2>
          <ul className="mt-3 flex flex-col gap-2 text-xs">
            {store.auditLogs.slice(0, 6).map((log) => (
              <li key={log.id} className="flex items-center justify-between gap-2 rounded-lg border p-2.5">
                <div>
                  <span className="font-mono font-semibold text-brand-royal">{log.action}</span>
                  <span className="ml-2 text-muted-foreground">by {log.actorName}</span>
                </div>
                <span className="text-muted-foreground">{formatDateTime(log.createdAt)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-xl border bg-card p-5">
          <h2 className="font-semibold">Priority Governance Queues</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 text-sm">
            <Link href="/admin/tutor-applications" className="flex items-center gap-2 rounded-lg border p-3 hover:bg-muted">
              <UserCheck className="size-4 text-brand-royal" /> Tutor Verification ({pendingApps})
            </Link>
            <Link href="/admin/courses" className="flex items-center gap-2 rounded-lg border p-3 hover:bg-muted">
              <BookOpen className="size-4 text-brand-royal" /> Courses ({store.courses.filter((c) => c.status === 'pending_review').length} pending)
            </Link>
            <Link href="/admin/complaints" className="flex items-center gap-2 rounded-lg border p-3 hover:bg-muted">
              <ShieldAlert className="size-4 text-warning" /> Complaints ({store.complaints.filter((c) => c.status === 'open').length} open)
            </Link>
            <Link href="/admin/users" className="flex items-center gap-2 rounded-lg border p-3 hover:bg-muted">
              <Users className="size-4 text-brand-teal" /> User Access ({store.users.length})
            </Link>
          </div>
        </section>
      </div>
    </div>
  )
}
