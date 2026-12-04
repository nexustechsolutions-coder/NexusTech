import { formatKesMinor } from '@/lib/format'
import { requireAdminPage } from '@/lib/server/page-guards'
import { getStore } from '@/lib/server/store'

export default async function AdminAnalyticsPage() {
  await requireAdminPage('/admin/analytics')
  const store = getStore()

  const bySubject = new Map<string, { courses: number; enrollments: number }>()
  for (const c of store.courses) {
    const cur = bySubject.get(c.subject) || { courses: 0, enrollments: 0 }
    cur.courses += 1
    cur.enrollments += c.enrolledCount
    bySubject.set(c.subject, cur)
  }
  const maxEnr = Math.max(1, ...Array.from(bySubject.values()).map((v) => v.enrollments))

  const succeededPayments = store.paymentTransactions.filter((p) => p.status === 'succeeded')
  const grossMinor = succeededPayments.reduce((s, p) => s + p.amountMinor, 0)
  const netPlatformMinor = store.platformLedger
    .filter((l) => l.entryType === 'commission_credit')
    .reduce((s, l) => s + l.amountMinor, 0)
  const tutorEarningsMinor = store.tutorEarnings
    .filter((e) => e.status !== 'reversed')
    .reduce((s, e) => s + e.tutorShareMinor, 0)

  const publishedAttempts = store.assessmentAttempts.filter((a) => a.status === 'published')
  const avgScore = publishedAttempts.length
    ? Math.round(publishedAttempts.reduce((s, a) => s + (a.percentage || 0), 0) / publishedAttempts.length)
    : 0

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-bold">Platform Analytics & Financial Metrics</h1>
        <p className="text-sm text-muted-foreground">
          Live breakdown of enrollments, revenue splits, subject demand and academic outcomes.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border bg-card p-5">
          <p className="text-xs text-muted-foreground">Gross Revenue</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{formatKesMinor(grossMinor)}</p>
        </div>
        <div className="rounded-xl border bg-card p-5">
          <p className="text-xs text-muted-foreground">Platform Commission</p>
          <p className="mt-1 text-2xl font-bold text-brand-royal tabular-nums">{formatKesMinor(netPlatformMinor)}</p>
        </div>
        <div className="rounded-xl border bg-card p-5">
          <p className="text-xs text-muted-foreground">Tutor Revenue Share</p>
          <p className="mt-1 text-2xl font-bold text-success tabular-nums">{formatKesMinor(tutorEarningsMinor)}</p>
        </div>
        <div className="rounded-xl border bg-card p-5">
          <p className="text-xs text-muted-foreground">Mean Assessment Score</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{avgScore}%</p>
        </div>
      </div>

      <section className="rounded-2xl border bg-card p-6">
        <h2 className="font-semibold">Enrollment Demand by Subject</h2>
        <div className="mt-4 flex flex-col gap-3">
          {Array.from(bySubject.entries()).map(([subject, stat]) => (
            <div key={subject} className="flex flex-col gap-1">
              <div className="flex justify-between text-xs">
                <span className="font-medium">{subject} ({stat.courses} courses)</span>
                <span className="text-muted-foreground tabular-nums">{stat.enrollments} enrollments</span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full bg-brand-royal"
                  style={{ width: `${Math.round((stat.enrollments / maxEnr) * 100)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
