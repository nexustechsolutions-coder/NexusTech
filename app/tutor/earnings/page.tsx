import { redirect } from 'next/navigation'
import { TutorEarningsClient } from '@/components/portal/tutor-client'
import { formatDateShort, formatKesMinor } from '@/lib/format'
import {
  getAuthenticatedUser,
  getTutorPaymentAgreementState,
  getUserIdsSet,
  isVerifiedTutorAccount,
} from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function TutorEarningsPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  if (!isVerifiedTutorAccount(user, store)) redirect('/tutor/application')
  const userIds = getUserIdsSet(user)
  const agreementState = getTutorPaymentAgreementState(user, store)
  const earnings = store.tutorEarnings.filter((e) => userIds.has(e.tutorId))
  const payouts = store.payoutBatches.flatMap((b) =>
    b.items.filter((i) => userIds.has(i.tutorId)).map((item) => ({ batch: b, item })),
  )

  const totalMinor = earnings.filter((e) => e.status !== 'reversed').reduce((s, e) => s + e.tutorShareMinor, 0)
  const availableMinor = earnings.filter((e) => e.status === 'available').reduce((s, e) => s + e.tutorShareMinor, 0)
  const paidMinor = earnings.filter((e) => e.status === 'paid').reduce((s, e) => s + e.tutorShareMinor, 0)

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-bold">Revenue-Sharing Agreements & Earnings</h1>
        <p className="text-sm text-muted-foreground">
          Review commission agreements, track per-transaction net tutor shares and view weekly payout reconciliations.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border bg-card p-5">
          <p className="text-xs text-muted-foreground">Cumulative Net Earnings</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{formatKesMinor(totalMinor)}</p>
        </div>
        <div className="rounded-xl border bg-card p-5">
          <p className="text-xs text-muted-foreground">Available for Weekly Payout</p>
          <p className="mt-1 text-2xl font-bold text-brand-royal tabular-nums">{formatKesMinor(availableMinor)}</p>
        </div>
        <div className="rounded-xl border bg-card p-5">
          <p className="text-xs text-muted-foreground">Total Paid Out</p>
          <p className="mt-1 text-2xl font-bold text-success tabular-nums">{formatKesMinor(paidMinor)}</p>
        </div>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Platform Payment Agreement</h2>
        <TutorEarningsClient
          agreements={agreementState.agreements}
          acceptances={agreementState.acceptances}
          payoutSchedule={store.settings.payoutSchedule}
          minPayoutKes={store.settings.minPayoutKes}
        />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Transaction Earnings Ledger</h2>
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b text-xs text-muted-foreground">
                <th className="p-4">Date</th>
                <th className="p-4">Course</th>
                <th className="p-4">Agreement</th>
                <th className="p-4">Gross</th>
                <th className="p-4">Gateway Fee</th>
                <th className="p-4">Tutor Share</th>
                <th className="p-4">Status</th>
              </tr>
            </thead>
            <tbody>
              {earnings.map((e) => {
                const course = store.courses.find((c) => c.id === e.courseId)
                return (
                  <tr key={e.id} className="border-b last:border-0">
                    <td className="p-4 text-muted-foreground">{formatDateShort(e.createdAt)}</td>
                    <td className="p-4 font-medium">{course?.title || e.courseId}</td>
                    <td className="p-4 text-xs tabular-nums">v{e.agreementVersion} ({e.tutorPercent}% / {e.platformPercent}%)</td>
                    <td className="p-4 tabular-nums">{formatKesMinor(e.grossMinor)}</td>
                    <td className="p-4 tabular-nums text-muted-foreground">{formatKesMinor(e.feesMinor)}</td>
                    <td className="p-4 font-semibold tabular-nums">{formatKesMinor(e.tutorShareMinor)}</td>
                    <td className="p-4 capitalize">{e.status}</td>
                  </tr>
                )
              })}
              {!earnings.length && (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-muted-foreground">No transaction earnings yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Weekly Payout Records</h2>
        <div className="flex flex-col gap-3">
          {payouts.map(({ batch, item }) => (
            <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 text-sm">
              <div>
                <p className="font-semibold">Period {batch.periodStart} to {batch.periodEnd}</p>
                <p className="text-xs text-muted-foreground">
                  Reference: <span className="font-mono">{item.providerReference || 'Pending reconciliation'}</span>
                </p>
              </div>
              <div className="text-right tabular-nums">
                <p className="font-bold">{formatKesMinor(item.amountMinor)}</p>
                <p className="text-xs capitalize text-muted-foreground">{item.status}</p>
              </div>
            </div>
          ))}
          {!payouts.length && <p className="text-sm text-muted-foreground">No weekly payout batches generated yet.</p>}
        </div>
      </section>
    </div>
  )
}
