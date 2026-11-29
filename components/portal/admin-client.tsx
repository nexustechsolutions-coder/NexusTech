'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  FileBadge2,
  Lock,
  Percent,
  RefreshCw,
  Send,
  ShieldCheck,
  Wallet,
} from 'lucide-react'
import { useFirebase } from '@/components/firebase/firebase-provider'
import { SignedMaterialModal } from '@/components/portal/shared-modals'
import { Button } from '@/components/ui/button'
import { formatDateShort, formatDateTime, formatKesMinor } from '@/lib/format'
import type {
  Certificate,
  CommissionAgreement,
  Complaint,
  Conversation,
  Course,
  PaymentTransaction,
  PayoutBatch,
  PlatformSettings,
  RewardToken,
  TutorApplication,
  TutorProfile,
  TutorReview,
  User,
} from '@/lib/types'

export function AdminApplicationsClient({
  applications: initialApps,
  docTokens,
}: {
  applications: TutorApplication[]
  docTokens: Record<string, string>
}) {
  const router = useRouter()
  const { authReady, firebaseUser, syncNowToFirestore, refreshFromFirestore } = useFirebase()
  const [apps, setApps] = useState(initialApps)
  const [notesById, setNotesById] = useState<Record<string, string>>({})
  const [checks, setChecks] = useState<Record<string, { id: boolean; qual: boolean; safe: boolean }>>({})
  const [pctById, setPctById] = useState<Record<string, number>>({})
  const [viewingDoc, setViewingDoc] = useState<{ token: string; title: string } | null>(null)
  const [msg, setMsg] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const syncedOnMountRef = useRef(false)

  useEffect(() => {
    setApps(initialApps)
  }, [initialApps])

  useEffect(() => {
    if (!authReady || !firebaseUser?.emailVerified || syncedOnMountRef.current) return
    syncedOnMountRef.current = true
    void refreshFromFirestore().catch(() => {})
  }, [authReady, firebaseUser, refreshFromFirestore])

  async function refreshQueue() {
    setRefreshing(true)
    setMsg('')
    try {
      await refreshFromFirestore()
      setMsg('Verification queue synced with latest applications.')
    } catch {
      setMsg('Could not sync latest applications right now.')
    } finally {
      setRefreshing(false)
    }
  }

  function getChecks(app: TutorApplication) {
    return (
      checks[app.id] || {
        id: app.identityVerified,
        qual: app.qualificationsVerified,
        safe: app.safeguardingVerified,
      }
    )
  }

  async function decide(app: TutorApplication, status: 'under_review' | 'info_required' | 'approved' | 'rejected') {
    setMsg('')
    const c = getChecks(app)
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'review_application',
        applicationId: app.id,
        status,
        reviewerNotes: notesById[app.id] ?? app.reviewerNotes ?? '',
        identityVerified: c.id,
        qualificationsVerified: c.qual,
        safeguardingVerified: c.safe,
        initialPlatformPercent: pctById[app.id] ?? 20,
      }),
    })
    const data = await res.json()
    if (!res.ok) {
      setMsg(data.error || 'Update failed.')
      return
    }
    setApps((prev) => prev.map((a) => (a.id === app.id ? data.application : a)))
    await syncNowToFirestore().catch(() => {})
    setMsg(`Application for ${app.fullLegalName} updated to ${status.replace('_', ' ')}.`)
    router.refresh()
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {apps.length} tutor {apps.length === 1 ? 'application' : 'applications'} in queue
        </p>
        <Button type="button" size="sm" variant="outline" disabled={refreshing} onClick={refreshQueue}>
          <RefreshCw className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? 'Syncing...' : 'Refresh Queue'}
        </Button>
      </div>
      {msg && <div role="status" className="rounded-xl border border-brand-royal/30 bg-primary/5 p-3 text-sm font-medium">{msg}</div>}
      {!apps.length && (
        <div className="rounded-2xl border bg-card p-8 text-center text-sm text-muted-foreground">
          No tutor verification applications have been submitted yet. When a tutor registers at <span className="font-mono">/register/tutor</span> and submits their application, it will appear here for review.
        </div>
      )}
      {apps.map((app) => {
        const c = getChecks(app)
        return (
          <div key={app.id} className="rounded-2xl border bg-card p-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-4">
              <div>
                <p className="text-xs text-muted-foreground">
                  {app.teachingType} · {app.experienceYears} yrs · Status:{' '}
                  <span className="capitalize font-semibold text-foreground">{app.status.replace('_', ' ')}</span>
                </p>
                <h2 className="mt-1 text-lg font-bold">{app.fullLegalName}</h2>
                <p className="text-xs text-muted-foreground">{app.email} · {app.phone} · ID: {app.idNumber}</p>
              </div>
              <div className="text-xs text-muted-foreground">
                Teaches minors: <span className="font-semibold text-foreground">{app.teachesMinors ? 'Yes' : 'No'}</span>
                {app.tscNumber ? ` · TSC: ${app.tscNumber}` : ''}
              </div>
            </div>

            <div className="mt-4 grid gap-4 text-sm md:grid-cols-2">
              <div>
                <p className="text-xs font-semibold text-muted-foreground uppercase">Qualifications</p>
                <p className="mt-1">{app.qualificationsSummary}</p>
                <p className="mt-2 text-xs text-muted-foreground">Subjects: {app.subjects.join(', ')}</p>
              </div>
              <div>
                <p className="text-xs font-semibold text-muted-foreground uppercase">Private Documents ({app.documents.length})</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {app.documents.map((doc) => (
                    <Button
                      key={doc.id}
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => docTokens[doc.id] && setViewingDoc({ token: docTokens[doc.id], title: doc.fileName })}
                    >
                      <Lock className="size-3.5" />
                      {doc.kind.replace('_', ' ')}
                    </Button>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-4 border-t pt-4 text-xs">
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={c.id}
                  onChange={(e) => setChecks((p) => ({ ...p, [app.id]: { ...c, id: e.target.checked } }))}
                />
                Identity Verified
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={c.qual}
                  onChange={(e) => setChecks((p) => ({ ...p, [app.id]: { ...c, qual: e.target.checked } }))}
                />
                Qualifications Verified
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={c.safe}
                  onChange={(e) => setChecks((p) => ({ ...p, [app.id]: { ...c, safe: e.target.checked } }))}
                />
                Safeguarding Cleared
              </label>
              <label className="flex items-center gap-1.5">
                Platform Commission %:
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={pctById[app.id] ?? 20}
                  onChange={(e) => setPctById((p) => ({ ...p, [app.id]: Number(e.target.value) }))}
                  className="h-8 w-16 rounded border px-2 tabular-nums"
                />
              </label>
            </div>

            <div className="mt-3 flex flex-col gap-3 sm:flex-row">
              <input
                value={notesById[app.id] ?? app.reviewerNotes ?? ''}
                onChange={(e) => setNotesById((p) => ({ ...p, [app.id]: e.target.value }))}
                placeholder="Reviewer notes or info request..."
                className="h-9 flex-1 rounded-lg border border-input bg-background px-3 text-sm"
              />
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => decide(app, 'info_required')}>
                  Request Info
                </Button>
                <Button type="button" size="sm" variant="destructive" onClick={() => decide(app, 'rejected')}>
                  Reject
                </Button>
                <Button type="button" size="sm" onClick={() => decide(app, 'approved')}>
                  Approve Tutor
                </Button>
              </div>
            </div>
          </div>
        )
      })}

      {viewingDoc && (
        <SignedMaterialModal
          key={viewingDoc.token}
          signedToken={viewingDoc.token}
          title={viewingDoc.title}
          onClose={() => setViewingDoc(null)}
        />
      )}
    </div>
  )
}

export function AdminTutorsClient({ tutors: initialTutors }: { tutors: TutorProfile[] }) {
  const router = useRouter()
  const [tutors, setTutors] = useState(initialTutors)
  const [confirmId, setConfirmId] = useState<string | null>(null)

  async function toggle(tutorId: string, suspended: boolean) {
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'toggle_tutor_suspension', tutorId, suspended }),
    })
    const data = await res.json()
    if (res.ok) {
      setTutors((prev) => prev.map((t) => (t.userId === tutorId ? data.tutor : t)))
      setConfirmId(null)
      router.refresh()
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {tutors.map((t) => (
        <div key={t.userId} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card p-5">
          <div>
            <p className="text-xs text-muted-foreground">
              {t.subjects.join(', ')} · {t.rating} ★ ({t.reviewCount} reviews) · Joined {t.joinedAt}
            </p>
            <h2 className="font-semibold">{t.name} — {t.title}</h2>
            <p className="text-xs">
              Status:{' '}
              <span className={t.suspended ? 'font-semibold text-destructive' : 'font-semibold text-success'}>
                {t.suspended ? 'Suspended' : 'Verified Active'}
              </span>
            </p>
          </div>
          {confirmId === t.userId ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">Confirm?</span>
              <Button type="button" size="sm" variant="destructive" onClick={() => toggle(t.userId, !t.suspended)}>
                Yes, {t.suspended ? 'Reinstate' : 'Suspend'}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmId(null)}>Cancel</Button>
            </div>
          ) : (
            <Button type="button" size="sm" variant="outline" onClick={() => setConfirmId(t.userId)}>
              {t.suspended ? 'Reinstate Tutor' : 'Suspend Tutor'}
            </Button>
          )}
        </div>
      ))}
    </div>
  )
}

export function AdminCoursesClient({
  courses: initialCourses,
  tutorNames,
}: {
  courses: Course[]
  tutorNames: Record<string, string>
}) {
  const router = useRouter()
  const [courses, setCourses] = useState(initialCourses)
  const [err, setErr] = useState('')

  async function setStatus(courseId: string, status: 'published' | 'suspended' | 'draft') {
    setErr('')
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'review_course', courseId, status }),
    })
    const data = await res.json()
    if (!res.ok) {
      setErr(data.error || 'Could not update course.')
      return
    }
    setCourses((prev) => prev.map((c) => (c.id === courseId ? data.course : c)))
    router.refresh()
  }

  return (
    <div className="flex flex-col gap-4">
      {err && <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{err}</div>}
      {courses.map((c) => (
        <div key={c.id} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card p-5">
          <div>
            <p className="text-xs text-muted-foreground">
              {c.subject} · {c.level} · Tutor: {tutorNames[c.tutorId] || c.tutorId} ·{' '}
              <span className="capitalize font-semibold text-foreground">{c.status.replace('_', ' ')}</span>
            </p>
            <h2 className="font-semibold">{c.title}</h2>
            <p className="text-xs text-muted-foreground">{c.enrolledCount} enrolled · {c.modules.length} modules</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {c.status !== 'published' && (
              <Button type="button" size="sm" onClick={() => setStatus(c.id, 'published')}>
                Publish Course
              </Button>
            )}
            {c.status !== 'suspended' && (
              <Button type="button" size="sm" variant="outline" onClick={() => setStatus(c.id, 'suspended')}>
                Suspend
              </Button>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

export function AdminUsersClient({ users: initialUsers }: { users: Omit<User, 'passwordHash'>[] }) {
  const router = useRouter()
  const [users, setUsers] = useState(initialUsers)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [err, setErr] = useState('')

  async function toggle(userId: string, suspended: boolean) {
    setErr('')
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'toggle_user_suspension', userId, suspended }),
    })
    const data = await res.json()
    if (!res.ok) {
      setErr(data.error || 'Action failed.')
      return
    }
    setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, isSuspended: suspended } : u)))
    setConfirmId(null)
    router.refresh()
  }

  return (
    <div className="flex flex-col gap-4">
      {err && <div className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{err}</div>}
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              <th className="p-4">Name</th>
              <th className="p-4">Email</th>
              <th className="p-4">Roles</th>
              <th className="p-4">Status</th>
              <th className="p-4">Action</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-b last:border-0">
                <td className="p-4 font-medium">{u.fullName}</td>
                <td className="p-4 text-muted-foreground">{u.email}</td>
                <td className="p-4 uppercase text-xs">{u.roles.join(', ')}</td>
                <td className="p-4">{u.isSuspended ? 'Suspended' : 'Active'}</td>
                <td className="p-4">
                  {u.roles.includes('admin') ? (
                    <span className="text-xs text-muted-foreground">Protected Admin</span>
                  ) : confirmId === u.id ? (
                    <div className="flex gap-2">
                      <Button type="button" size="sm" variant="destructive" onClick={() => toggle(u.id, !u.isSuspended)}>
                        Confirm
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmId(null)}>
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <Button type="button" size="sm" variant="outline" onClick={() => setConfirmId(u.id)}>
                      {u.isSuspended ? 'Reinstate' : 'Suspend'}
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function AdminPaymentsClient({
  transactions: initialTx,
  namesById,
  coursesById,
}: {
  transactions: PaymentTransaction[]
  namesById: Record<string, string>
  coursesById: Record<string, string>
}) {
  const router = useRouter()
  const [txs, setTxs] = useState(initialTx)
  const [refundId, setRefundId] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [msg, setMsg] = useState('')

  async function submitRefund(paymentId: string) {
    setMsg('')
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'process_refund', paymentId, reason }),
    })
    const data = await res.json()
    if (!res.ok) {
      setMsg(data.error || 'Refund failed.')
      return
    }
    setTxs((prev) => prev.map((t) => (t.id === paymentId ? data.transaction : t)))
    setRefundId(null)
    setReason('')
    setMsg('Refund processed, enrollment cancelled and ledger debited.')
    router.refresh()
  }

  return (
    <div className="flex flex-col gap-4">
      {msg && <div className="rounded-xl border bg-primary/5 p-3 text-sm font-medium">{msg}</div>}
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              <th className="p-4">Reference</th>
              <th className="p-4">Student</th>
              <th className="p-4">Course / Plan</th>
              <th className="p-4">Provider</th>
              <th className="p-4">Amount</th>
              <th className="p-4">Status</th>
              <th className="p-4">Refund</th>
            </tr>
          </thead>
          <tbody>
            {txs.map((t) => (
              <tr key={t.id} className="border-b last:border-0">
                <td className="p-4 font-mono text-xs">{t.providerReference}</td>
                <td className="p-4">{namesById[t.studentId] || t.studentId}</td>
                <td className="p-4">{coursesById[t.courseId]} · {t.planLabel}</td>
                <td className="p-4 uppercase text-xs">{t.provider}</td>
                <td className="p-4 font-semibold tabular-nums">{formatKesMinor(t.amountMinor)}</td>
                <td className="p-4 capitalize">{t.status}</td>
                <td className="p-4">
                  {t.status === 'succeeded' && (
                    refundId === t.id ? (
                      <div className="flex gap-2">
                        <input
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                          placeholder="Refund reason..."
                          className="h-8 rounded border px-2 text-xs"
                        />
                        <Button type="button" size="sm" variant="destructive" onClick={() => submitRefund(t.id)}>
                          Confirm
                        </Button>
                      </div>
                    ) : (
                      <Button type="button" size="sm" variant="outline" onClick={() => setRefundId(t.id)}>
                        Issue Refund
                      </Button>
                    )
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function AdminCommissionsClient({
  tutors,
  agreements: initialAgreements,
}: {
  tutors: TutorProfile[]
  agreements: CommissionAgreement[]
}) {
  const router = useRouter()
  const [agreements, setAgreements] = useState(initialAgreements)
  const [tutorId, setTutorId] = useState(tutors[0]?.userId || '')
  const [platformPercent, setPlatformPercent] = useState(20)
  const [applicableServices, setApplicableServices] = useState('Courses, live classes & assessments')
  const [effectiveFrom, setEffectiveFrom] = useState(new Date().toISOString().slice(0, 10))
  const [msg, setMsg] = useState('')

  async function create(e: React.FormEvent) {
    e.preventDefault()
    setMsg('')
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create_agreement',
        tutorId,
        platformPercent: Number(platformPercent),
        applicableServices,
        effectiveFrom,
      }),
    })
    const data = await res.json()
    if (res.ok) {
      setAgreements((prev) => [data.agreement, ...prev])
      setMsg('New versioned commission agreement issued and sent to tutor for acceptance.')
      router.refresh()
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <form onSubmit={create} className="flex flex-col gap-3 rounded-xl border bg-card p-5 lg:col-span-1">
        <h2 className="flex items-center gap-2 font-semibold">
          <Percent className="size-4 text-brand-royal" />
          Issue Commission Agreement
        </h2>
        <select value={tutorId} onChange={(e) => setTutorId(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-3 text-sm">
          {tutors.map((t) => (
            <option key={t.userId} value={t.userId}>{t.name}</option>
          ))}
        </select>
        <div className="flex flex-col gap-1">
          <label className="text-xs font-medium">Platform Commission % (Tutor gets {100 - platformPercent}%)</label>
          <input type="number" min={0} max={100} value={platformPercent} onChange={(e) => setPlatformPercent(Number(e.target.value))} className="h-9 rounded-lg border border-input bg-background px-3 text-sm tabular-nums" />
        </div>
        <input required value={applicableServices} onChange={(e) => setApplicableServices(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-3 text-sm" />
        <input type="date" required value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-3 text-sm" />
        {msg && <p className="text-xs text-brand-royal">{msg}</p>}
        <Button type="submit">Issue Agreement</Button>
      </form>

      <div className="flex flex-col gap-3 lg:col-span-2">
        {agreements.map((ag) => (
          <div key={ag.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">
                Version {ag.version} · Effective {ag.effectiveFrom} · <span className="capitalize font-semibold text-foreground">{ag.status.replace('_', ' ')}</span>
              </p>
              <p className="font-semibold">{ag.tutorName}</p>
              <p className="text-xs text-muted-foreground">{ag.applicableServices}</p>
            </div>
            <div className="text-right font-semibold tabular-nums">
              {ag.tutorPercent}% Tutor / {ag.platformPercent}% Platform
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function AdminPayoutsClient({ batches: initialBatches }: { batches: PayoutBatch[] }) {
  const router = useRouter()
  const [batches, setBatches] = useState(initialBatches)
  const [refById, setRefById] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  async function createBatch() {
    setErr('')
    setMsg('')
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'create_payout_batch' }),
    })
    const data = await res.json()
    if (!res.ok) {
      setErr(data.error || 'Cannot create payout batch.')
      return
    }
    setBatches((prev) => [data.batch, ...prev])
    setMsg('Weekly payout batch created from available tutor earnings.')
    router.refresh()
  }

  async function operate(batchId: string, operation: 'approve' | 'reconcile' | 'suspend') {
    setErr('')
    setMsg('')
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'update_payout_batch',
        batchId,
        operation,
        providerReference: refById[batchId],
      }),
    })
    const data = await res.json()
    if (!res.ok) {
      setErr(data.error || 'Operation failed.')
      return
    }
    setBatches((prev) => prev.map((b) => (b.id === batchId ? data.batch : b)))
    setMsg(`Payout batch ${operation} completed.`)
    router.refresh()
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          Generate weekly batches and require a verified M-Pesa/bank provider reference before marking payouts completed.
        </p>
        <Button type="button" onClick={createBatch}>
          <Wallet className="size-4" />
          Generate Weekly Payout Batch
        </Button>
      </div>
      {err && <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{err}</div>}
      {msg && <div className="rounded-xl border bg-primary/5 p-3 text-sm font-medium">{msg}</div>}

      {batches.map((b) => (
        <div key={b.id} className="rounded-2xl border bg-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
            <div>
              <p className="text-xs text-muted-foreground">
                Period {b.periodStart} to {b.periodEnd} · <span className="capitalize font-semibold text-foreground">{b.status}</span>
              </p>
              <p className="text-lg font-bold tabular-nums">{formatKesMinor(b.totalMinor)}</p>
            </div>
            {b.providerReference && (
              <span className="font-mono text-xs text-success">Reconciled Ref: {b.providerReference}</span>
            )}
          </div>

          <ul className="mt-3 flex flex-col gap-2 text-sm">
            {b.items.map((item) => (
              <li key={item.id} className="flex justify-between rounded-lg bg-muted/30 px-3 py-2">
                <span>{item.tutorName}</span>
                <span className="font-semibold tabular-nums">{formatKesMinor(item.amountMinor)}</span>
              </li>
            ))}
          </ul>

          {b.status !== 'completed' && (
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-3">
              {b.status === 'draft' && (
                <Button type="button" size="sm" variant="outline" onClick={() => operate(b.id, 'approve')}>
                  Approve Batch
                </Button>
              )}
              <Button type="button" size="sm" variant="ghost" onClick={() => operate(b.id, 'suspend')}>
                Suspend
              </Button>
              <input
                value={refById[b.id] || ''}
                onChange={(e) => setRefById((p) => ({ ...p, [b.id]: e.target.value }))}
                placeholder="Verified bank / M-Pesa ref (required)"
                className="h-9 flex-1 rounded-lg border border-input bg-background px-3 font-mono text-xs"
              />
              <Button type="button" size="sm" onClick={() => operate(b.id, 'reconcile')}>
                Reconcile & Mark Paid
              </Button>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

export function AdminCertificatesClient({
  certificates: initialCerts,
  students,
  courses,
}: {
  certificates: Certificate[]
  students: Omit<User, 'passwordHash'>[]
  courses: Course[]
}) {
  const router = useRouter()
  const [certs, setCerts] = useState(initialCerts)
  const [studentId, setStudentId] = useState(students[0]?.id || '')
  const [courseId, setCourseId] = useState(courses[0]?.id || '')
  const [kind, setKind] = useState<Certificate['kind']>('course_completion')
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null)

  async function issue(e: React.FormEvent) {
    e.preventDefault()
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'issue_certificate', studentId, courseId, kind }),
    })
    const data = await res.json()
    if (res.ok) {
      setCerts((prev) => [data.certificate, ...prev])
      router.refresh()
    }
  }

  async function revoke(certificateId: string) {
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'revoke_certificate', certificateId }),
    })
    const data = await res.json()
    if (res.ok) {
      setCerts((prev) => prev.map((c) => (c.id === certificateId ? data.certificate : c)))
      setConfirmRevokeId(null)
      router.refresh()
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <form onSubmit={issue} className="flex flex-col gap-3 rounded-xl border bg-card p-5 lg:col-span-1">
        <h2 className="flex items-center gap-2 font-semibold">
          <FileBadge2 className="size-4 text-brand-royal" />
          Issue Official Certificate
        </h2>
        <select value={studentId} onChange={(e) => setStudentId(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-3 text-sm">
          {students.map((s) => (
            <option key={s.id} value={s.id}>{s.fullName}</option>
          ))}
        </select>
        <select value={courseId} onChange={(e) => setCourseId(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-3 text-sm">
          {courses.map((c) => (
            <option key={c.id} value={c.id}>{c.title}</option>
          ))}
        </select>
        <select value={kind} onChange={(e) => setKind(e.target.value as Certificate['kind'])} className="h-9 rounded-lg border border-input bg-background px-3 text-sm">
          <option value="course_completion">Course Completion</option>
          <option value="assessment_pass">Assessment Pass</option>
          <option value="achievement">Achievement</option>
          <option value="milestone">Milestone</option>
        </select>
        <Button type="submit">Issue Certificate</Button>
      </form>

      <div className="flex flex-col gap-3 lg:col-span-2">
        {certs.map((c) => (
          <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 text-sm">
            <div>
              <p className="font-mono text-xs text-muted-foreground">
                {c.certificateNumber} · Code: {c.verificationCode}
              </p>
              <p className="font-semibold">{c.studentName} — {c.courseTitle}</p>
              <p className="text-xs text-muted-foreground">
                Issued {formatDateShort(c.issuedAt)} · {c.isRevoked ? 'Revoked' : 'Valid'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Link href={`/verify-certificate?code=${encodeURIComponent(c.verificationCode)}`} className="text-xs font-medium text-brand-royal hover:underline">
                Verify
              </Link>
              {!c.isRevoked && (
                confirmRevokeId === c.id ? (
                  <>
                    <Button type="button" size="sm" variant="destructive" onClick={() => revoke(c.id)}>Confirm</Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmRevokeId(null)}>Cancel</Button>
                  </>
                ) : (
                  <Button type="button" size="sm" variant="outline" onClick={() => setConfirmRevokeId(c.id)}>Revoke</Button>
                )
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function AdminRewardsClient({
  tokens: initialTokens,
  students,
}: {
  tokens: RewardToken[]
  students: Omit<User, 'passwordHash'>[]
}) {
  const router = useRouter()
  const [tokens, setTokens] = useState(initialTokens)
  const [studentId, setStudentId] = useState(students[0]?.id || '')
  const [tokenId, setTokenId] = useState(initialTokens[0]?.id || '')
  const [reason, setReason] = useState('')
  const [msg, setMsg] = useState('')

  async function award(e: React.FormEvent) {
    e.preventDefault()
    setMsg('')
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'award_token', studentId, tokenId, reason }),
    })
    if (res.ok) {
      setReason('')
      setMsg('Appreciation token awarded to student!')
      router.refresh()
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <form onSubmit={award} className="flex flex-col gap-3 rounded-xl border bg-card p-5 lg:col-span-1">
        <h2 className="font-semibold">Award Appreciation Token</h2>
        <select value={studentId} onChange={(e) => setStudentId(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-3 text-sm">
          {students.map((s) => (
            <option key={s.id} value={s.id}>{s.fullName}</option>
          ))}
        </select>
        <select value={tokenId} onChange={(e) => setTokenId(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-3 text-sm">
          {tokens.map((t) => (
            <option key={t.id} value={t.id}>{t.name} ({t.category})</option>
          ))}
        </select>
        <textarea required rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Citation / reason..." className="rounded-lg border border-input bg-background p-2.5 text-sm" />
        {msg && <p className="text-xs text-brand-royal">{msg}</p>}
        <Button type="submit">Award Token</Button>
      </form>

      <div className="grid gap-3 sm:grid-cols-2 lg:col-span-2">
        {tokens.map((t) => (
          <div key={t.id} className="rounded-xl border bg-card p-4">
            <p className="text-xs text-muted-foreground">{t.category} · Max {t.maxPerStudent}/student</p>
            <p className="font-semibold">{t.name}</p>
            <p className="mt-1 text-xs text-muted-foreground">{t.criteria}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

export function AdminReviewsClient({ reviews: initialReviews }: { reviews: TutorReview[] }) {
  const [reviews, setReviews] = useState(initialReviews)

  async function toggle(reviewId: string, hidden: boolean) {
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'moderate_review', reviewId, hidden }),
    })
    const data = await res.json()
    if (res.ok) {
      setReviews((prev) => prev.map((r) => (r.id === reviewId ? data.review : r)))
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {reviews.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 text-sm">
          <div>
            <p className="text-xs text-muted-foreground">{r.studentName} · {r.rating}/5 ★ · {r.date}</p>
            <p className="mt-1">{r.comment}</p>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => toggle(r.id, !r.isHidden)}>
            {r.isHidden ? 'Restore Review' : 'Hide Review'}
          </Button>
        </div>
      ))}
    </div>
  )
}

export function AdminComplaintsClient({ complaints: initialComplaints }: { complaints: Complaint[] }) {
  const [complaints, setComplaints] = useState(initialComplaints)
  const [notes, setNotes] = useState<Record<string, string>>({})

  async function updateStatus(complaintId: string, status: Complaint['status']) {
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'resolve_complaint',
        complaintId,
        status,
        resolutionNotes: notes[complaintId] || '',
      }),
    })
    const data = await res.json()
    if (res.ok) {
      setComplaints((prev) => prev.map((c) => (c.id === complaintId ? data.complaint : c)))
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {complaints.map((c) => (
        <div key={c.id} className="rounded-xl border bg-card p-5 text-sm">
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>{c.category} · Reporter: {c.reporterName}</span>
            <span className="capitalize font-semibold text-foreground">{c.status}</span>
          </div>
          <h2 className="mt-1 font-semibold">{c.subject}</h2>
          <p className="mt-1 text-muted-foreground">{c.description}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              value={notes[c.id] ?? c.resolutionNotes ?? ''}
              onChange={(e) => setNotes((p) => ({ ...p, [c.id]: e.target.value }))}
              placeholder="Resolution notes..."
              className="h-9 flex-1 rounded-lg border border-input bg-background px-3 text-sm"
            />
            <Button type="button" size="sm" variant="outline" onClick={() => updateStatus(c.id, 'investigating')}>
              Investigate
            </Button>
            <Button type="button" size="sm" onClick={() => updateStatus(c.id, 'resolved')}>
              Mark Resolved
            </Button>
          </div>
        </div>
      ))}
    </div>
  )
}

export function AdminMessagesClient({ conversations: initialConvs }: { conversations: Conversation[] }) {
  const [convs, setConvs] = useState(initialConvs)
  const [replies, setReplies] = useState<Record<string, string>>({})

  async function send(conversationId: string) {
    const body = (replies[conversationId] || '').trim()
    if (!body) return
    const res = await fetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'send', conversationId, body }),
    })
    const data = await res.json()
    if (res.ok) {
      setConvs((prev) => prev.map((c) => (c.id === conversationId ? data.conversation : c)))
      setReplies((p) => ({ ...p, [conversationId]: '' }))
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {convs.map((c) => (
        <div key={c.id} className="rounded-xl border bg-card p-5">
          <p className="text-xs uppercase text-muted-foreground">{c.kind.replace('_', ' ')}</p>
          <h2 className="font-semibold">{c.subject}</h2>
          <div className="mt-3 flex flex-col gap-2">
            {c.messages.map((m) => (
              <div key={m.id} className="rounded-lg bg-muted/40 p-3 text-xs">
                <span className="font-semibold">{m.senderName}</span> ({m.senderRole}) · {formatDateTime(m.createdAt)}
                <p className="mt-1 text-sm">{m.body}</p>
              </div>
            ))}
          </div>
          <div className="mt-3 flex gap-2">
            <input
              value={replies[c.id] || ''}
              onChange={(e) => setReplies((p) => ({ ...p, [c.id]: e.target.value }))}
              placeholder="Write official admin response..."
              className="h-9 flex-1 rounded-lg border border-input bg-background px-3 text-sm"
            />
            <Button type="button" size="sm" onClick={() => send(c.id)}>
              <Send className="size-4" />
              Send
            </Button>
          </div>
        </div>
      ))}
    </div>
  )
}

export function AdminSettingsClient({
  settings,
  integrations,
}: {
  settings: PlatformSettings
  integrations: { name: string; configured: boolean; detail: string }[]
}) {
  const router = useRouter()
  const [defaultPct, setDefaultPct] = useState(settings.defaultPlatformCommissionPercent)
  const [payoutSchedule, setPayoutSchedule] = useState(settings.payoutSchedule)
  const [minPayoutKes, setMinPayoutKes] = useState(settings.minPayoutKes)
  const [allowTutorSelfRegistration, setAllowTutorSelfRegistration] = useState(settings.allowTutorSelfRegistration)
  const [requireGuardianConsentForMinors, setRequireGuardianConsentForMinors] = useState(settings.requireGuardianConsentForMinors)
  const [maintenanceMode, setMaintenanceMode] = useState(settings.maintenanceMode)
  const [msg, setMsg] = useState('')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setMsg('')
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'update_settings',
        defaultPlatformCommissionPercent: Number(defaultPct),
        payoutSchedule,
        minPayoutKes: Number(minPayoutKes),
        allowTutorSelfRegistration,
        requireGuardianConsentForMinors,
        maintenanceMode,
      }),
    })
    if (res.ok) {
      setMsg('Platform settings saved.')
      router.refresh()
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <form onSubmit={save} className="flex flex-col gap-4 rounded-2xl border bg-card p-6">
        <h2 className="font-semibold">Marketplace Rules & Governance</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium">Default Platform Commission (%)</label>
            <input type="number" min={0} max={100} value={defaultPct} onChange={(e) => setDefaultPct(Number(e.target.value))} className="h-9 rounded-lg border border-input bg-background px-3 text-sm tabular-nums" />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium">Minimum Payout (KES)</label>
            <input type="number" min={100} value={minPayoutKes} onChange={(e) => setMinPayoutKes(Number(e.target.value))} className="h-9 rounded-lg border border-input bg-background px-3 text-sm tabular-nums" />
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-xs font-medium">Payout Schedule</label>
          <select value={payoutSchedule} onChange={(e) => setPayoutSchedule(e.target.value as 'weekly' | 'biweekly')} className="h-9 rounded-lg border border-input bg-background px-3 text-sm">
            <option value="weekly">Weekly (Every Friday)</option>
            <option value="biweekly">Bi-weekly</option>
          </select>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={allowTutorSelfRegistration} onChange={(e) => setAllowTutorSelfRegistration(e.target.checked)} />
          Allow tutor registration applications
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={requireGuardianConsentForMinors} onChange={(e) => setRequireGuardianConsentForMinors(e.target.checked)} />
          Require guardian consent for under-18 students
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={maintenanceMode} onChange={(e) => setMaintenanceMode(e.target.checked)} />
          Maintenance notice banner active
        </label>
        {msg && <p className="text-sm font-medium text-brand-royal">{msg}</p>}
        <Button type="submit" className="self-start">Save Platform Settings</Button>
      </form>

      <div className="flex flex-col gap-4 rounded-2xl border bg-card p-6">
        <h2 className="flex items-center gap-2 font-semibold">
          <ShieldCheck className="size-4 text-brand-royal" />
          External Integration Status
        </h2>
        <ul className="flex flex-col gap-3 text-sm">
          {integrations.map((int) => (
            <li key={int.name} className="flex items-start justify-between gap-3 rounded-lg border p-3">
              <div>
                <p className="font-semibold">{int.name}</p>
                <p className="text-xs text-muted-foreground">{int.detail}</p>
              </div>
              <span className={`text-xs font-semibold ${int.configured ? 'text-success' : 'text-warning'}`}>
                {int.configured ? 'Configured' : 'Sandbox'}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
