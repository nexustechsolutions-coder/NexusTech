'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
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
import { auth } from '@/lib/firebase/client'
import { formatDateShort, formatDateTime, formatKes, formatKesMinor } from '@/lib/format'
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

export function AdminPortalSync() {
  const { authReady, firebaseUser, resolvedSession, refreshFromFirestore } = useFirebase()
  const syncedUidRef = useRef<string | null>(null)

  useEffect(() => {
    if (!firebaseUser) {
      syncedUidRef.current = null
      return
    }
    if (!authReady || !firebaseUser.emailVerified) return
    if (syncedUidRef.current === firebaseUser.uid) return
    syncedUidRef.current = firebaseUser.uid
    void refreshFromFirestore({ silent: Boolean(resolvedSession) }).catch(() => {})
  }, [authReady, firebaseUser, resolvedSession, refreshFromFirestore])

  return null
}

const APP_ORDER: Record<TutorApplication['status'], number> = {
  submitted: 0,
  under_review: 1,
  info_required: 2,
  draft: 3,
  approved: 4,
  rejected: 5,
}

export function AdminApplicationsClient({
  applications: initialApps,
  docTokens: initialDocTokens,
}: {
  applications: TutorApplication[]
  docTokens: Record<string, string>
}) {
  const router = useRouter()
  const { syncNowToFirestore, refreshFromFirestore } = useFirebase()
  const [apps, setApps] = useState(initialApps)
  const [docTokens, setDocTokens] = useState<Record<string, string>>(initialDocTokens)
  const [notesById, setNotesById] = useState<Record<string, string>>({})
  const [checks, setChecks] = useState<Record<string, { id: boolean; qual: boolean; safe: boolean }>>({})
  const [pctById, setPctById] = useState<Record<string, number>>({})
  const [viewingDoc, setViewingDoc] = useState<{ token: string; title: string } | null>(null)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [loadingDocId, setLoadingDocId] = useState<string | null>(null)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  useEffect(() => {
    setApps(initialApps)
  }, [initialApps])

  useEffect(() => {
    setDocTokens((prev) => ({ ...prev, ...initialDocTokens }))
  }, [initialDocTokens])

  const sortedApps = useMemo(
    () =>
      [...apps].sort((a, b) => {
        const diff = (APP_ORDER[a.status] ?? 9) - (APP_ORDER[b.status] ?? 9)
        if (diff !== 0) return diff
        return (b.submittedAt || b.createdAt).localeCompare(a.submittedAt || a.createdAt)
      }),
    [apps],
  )

  async function refreshQueue() {
    setRefreshing(true)
    setMsg('')
    setErr('')
    try {
      await refreshFromFirestore()
      setMsg('Verification queue synced with latest applications.')
    } catch {
      setErr('Could not sync latest applications right now.')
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

  async function openPrivateDocument(docId: string, fileName: string) {
    setErr('')
    if (docTokens[docId]) {
      setViewingDoc({ token: docTokens[docId], title: fileName })
      return
    }
    setLoadingDocId(docId)
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'sign_tutor_document', documentId: docId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.token) {
        setErr(data.error || 'Could not generate secure preview link for this document.')
        return
      }
      setDocTokens((prev) => ({ ...prev, [docId]: data.token }))
      setViewingDoc({ token: data.token, title: data.fileName || fileName })
    } catch {
      setErr('Network error while loading verification document.')
    } finally {
      setLoadingDocId(null)
    }
  }

  async function decide(app: TutorApplication, status: 'under_review' | 'info_required' | 'approved' | 'rejected') {
    const c = getChecks(app)
    const reviewerNotes = (notesById[app.id] ?? app.reviewerNotes ?? '').trim()
    if (status === 'approved') {
      if (!c.id || !c.qual) {
        setErr('Confirm both Identity Verified and Qualifications Verified before approving.')
        return
      }
      if (app.teachesMinors && !c.safe) {
        setErr('Safeguarding Cleared must be confirmed because this educator teaches minors.')
        return
      }
    }
    if ((status === 'info_required' || status === 'rejected') && !reviewerNotes) {
      setErr('Please provide reviewer notes explaining this decision.')
      return
    }

    const actionKey = `${app.id}:${status}`
    setBusyKey(actionKey)
    setMsg('')
    setErr('')
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'review_application',
          applicationId: app.id,
          status,
          reviewerNotes,
          identityVerified: c.id,
          qualificationsVerified: c.qual,
          safeguardingVerified: c.safe,
          initialPlatformPercent: pctById[app.id] ?? 20,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setErr(data.error || 'Could not update application status.')
        return
      }
      setApps((prev) => prev.map((a) => (a.id === app.id ? data.application : a)))
      await syncNowToFirestore().catch(() => {})
      setMsg(
        status === 'approved'
          ? `${app.fullLegalName} has been approved as a verified tutor and issued a commission agreement.`
          : `Application for ${app.fullLegalName} updated to ${status.replace('_', ' ')}.`,
      )
      router.refresh()
    } catch {
      setErr('Network error updating tutor application. Please try again.')
    } finally {
      setBusyKey(null)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {sortedApps.length} tutor {sortedApps.length === 1 ? 'application' : 'applications'} in queue
        </p>
        <Button type="button" size="sm" variant="outline" disabled={refreshing} onClick={refreshQueue}>
          <RefreshCw className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? 'Syncing...' : 'Refresh Queue'}
        </Button>
      </div>
      {err && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertCircle className="size-4 shrink-0" />
          <span>{err}</span>
        </div>
      )}
      {msg && (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-brand-royal/30 bg-primary/5 p-3 text-sm font-medium">
          <CheckCircle2 className="size-4 shrink-0 text-brand-royal" />
          <span>{msg}</span>
        </div>
      )}
      {!sortedApps.length && (
        <div className="rounded-2xl border bg-card p-8 text-center text-sm text-muted-foreground">
          No tutor verification applications have been submitted yet. When a tutor registers at <span className="font-mono">/register/tutor</span> and submits their application, it will appear here for review.
        </div>
      )}
      {sortedApps.map((app) => {
        const c = getChecks(app)
        const cardBusy = busyKey?.startsWith(`${app.id}:`) ?? false
        return (
          <div key={app.id} className="rounded-2xl border bg-card p-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>{app.teachingType}</span>
                  <span>·</span>
                  <span>{app.experienceYears} yrs experience</span>
                  <span>·</span>
                  <span className="rounded-md bg-muted px-2 py-0.5 capitalize font-semibold text-foreground">
                    {app.status.replace('_', ' ')}
                  </span>
                </div>
                <h2 className="mt-1.5 text-lg font-bold">{app.fullLegalName}</h2>
                <p className="text-xs text-muted-foreground">
                  Submitted: {formatDateTime(app.submittedAt || app.createdAt)}
                  {app.decidedAt ? ` · Decided: ${formatDateTime(app.decidedAt)}` : ''}
                </p>
              </div>
              <div className="text-right text-xs text-muted-foreground">
                <p>Teaches minors: <span className="font-semibold text-foreground">{app.teachesMinors ? 'Yes' : 'No'}</span></p>
                <p>TSC / Licence: <span className="font-semibold text-foreground">{app.tscNumber || 'Not provided'}</span></p>
              </div>
            </div>

            <div className="mt-4 grid gap-4 rounded-xl bg-muted/30 p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <p className="text-[11px] font-semibold uppercase text-muted-foreground">Email Address</p>
                <p className="mt-0.5 break-all font-medium">{app.email}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase text-muted-foreground">Phone Number</p>
                <p className="mt-0.5 font-medium">{app.phone || 'Not provided'}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase text-muted-foreground">National ID / Passport</p>
                <p className="mt-0.5 font-mono font-medium">{app.idNumber || 'Not provided'}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase text-muted-foreground">Residential Address</p>
                <p className="mt-0.5">{app.residentialAddress || 'Not provided'}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase text-muted-foreground">Subjects Taught</p>
                <p className="mt-0.5">{app.subjects.length ? app.subjects.join(', ') : 'None specified'}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase text-muted-foreground">Education Levels</p>
                <p className="mt-0.5">{app.levels.length ? app.levels.join(', ') : 'None specified'}</p>
              </div>
            </div>

            <div className="mt-4 grid gap-4 text-sm md:grid-cols-2">
              <div className="flex flex-col gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Academic Qualifications</p>
                  <p className="mt-1 whitespace-pre-line">{app.qualificationsSummary || 'Not provided yet.'}</p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Professional Referees</p>
                  <p className="mt-1 whitespace-pre-line">{app.referencesSummary || 'Not provided yet.'}</p>
                </div>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase text-muted-foreground">
                  Uploaded Verification Documents ({app.documents.length})
                </p>
                {app.documents.length > 0 ? (
                  <div className="mt-2 flex flex-col gap-2">
                    {app.documents.map((doc) => (
                      <div key={doc.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5 text-xs">
                        <div className="min-w-0">
                          <p className="font-medium capitalize">{doc.kind.replace('_', ' ')}</p>
                          <p className="truncate font-mono text-muted-foreground">
                            {doc.fileName} · {Math.max(1, Math.round((doc.sizeBytes || 0) / 1024))} KB
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={loadingDocId === doc.id}
                          onClick={() => openPrivateDocument(doc.id, doc.fileName)}
                        >
                          <Lock className="size-3.5" />
                          {loadingDocId === doc.id ? 'Opening...' : 'Inspect File'}
                        </Button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-muted-foreground">No private verification files uploaded yet.</p>
                )}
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
                {app.status === 'submitted' && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={cardBusy}
                    onClick={() => decide(app, 'under_review')}
                  >
                    {busyKey === `${app.id}:under_review` ? 'Updating...' : 'Mark Under Review'}
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={cardBusy}
                  onClick={() => decide(app, 'info_required')}
                >
                  {busyKey === `${app.id}:info_required` ? 'Sending...' : 'Request Info'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={cardBusy}
                  onClick={() => decide(app, 'rejected')}
                >
                  {busyKey === `${app.id}:rejected` ? 'Rejecting...' : 'Reject'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={cardBusy || app.status === 'approved'}
                  onClick={() => decide(app, 'approved')}
                >
                  {busyKey === `${app.id}:approved`
                    ? 'Approving...'
                    : app.status === 'approved'
                      ? 'Approved'
                      : 'Approve Tutor'}
                </Button>
              </div>
            </div>

            {app.decisionHistory && app.decisionHistory.length > 0 && (
              <div className="mt-4 rounded-xl border bg-muted/20 p-3 text-xs">
                <p className="font-semibold text-muted-foreground">Verification Audit Trail</p>
                <ul className="mt-1.5 flex flex-col gap-1">
                  {app.decisionHistory.slice(0, 5).map((entry, idx) => (
                    <li key={entry.id || `${app.id}-hist-${idx}`} className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
                      <span>
                        <span className="font-medium capitalize text-foreground">{entry.newStatus.replace('_', ' ')}</span>
                        {' by '}
                        {entry.adminName}
                        {entry.notes ? ` — ${entry.notes}` : ''}
                      </span>
                      <span>{formatDateTime(entry.timestamp)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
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
  const { syncNowToFirestore } = useFirebase()
  const [tutors, setTutors] = useState(initialTutors)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')

  useEffect(() => {
    setTutors(initialTutors)
  }, [initialTutors])

  async function toggle(tutorId: string, suspended: boolean) {
    setBusyId(tutorId)
    setErr('')
    setMsg('')
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'toggle_tutor_suspension', tutorId, suspended }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setErr(data.error || 'Could not update tutor status.')
        return
      }
      setTutors((prev) => prev.map((t) => (t.userId === tutorId ? data.tutor : t)))
      setConfirmId(null)
      await syncNowToFirestore().catch(() => {})
      setMsg(suspended ? 'Tutor profile suspended.' : 'Tutor profile reinstated.')
      router.refresh()
    } catch {
      setErr('Network error updating tutor status.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {err && <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{err}</div>}
      {msg && <div role="status" className="rounded-xl border border-brand-royal/30 bg-primary/5 p-3 text-sm font-medium">{msg}</div>}
      {!tutors.length && (
        <div className="rounded-2xl border bg-card p-8 text-center text-sm text-muted-foreground">
          No verified tutors yet. Approve pending tutor applications to activate tutor profiles.
        </div>
      )}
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
              <Button type="button" size="sm" variant="destructive" disabled={busyId === t.userId} onClick={() => toggle(t.userId, !t.suspended)}>
                {busyId === t.userId ? 'Saving...' : `Yes, ${t.suspended ? 'Reinstate' : 'Suspend'}`}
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

export interface AdminCourseTutorSummary {
  name: string
  email?: string
  verified: boolean
  suspended: boolean
  agreementStatus: 'active' | 'pending_acceptance' | 'none'
  tutorPercent?: number
  platformPercent?: number
}

const COURSE_ORDER: Record<Course['status'], number> = {
  pending_review: 0,
  draft: 1,
  published: 2,
  suspended: 3,
  archived: 4,
}

export function AdminCoursesClient({
  courses: initialCourses,
  tutorNames,
  tutorMeta = {},
}: {
  courses: Course[]
  tutorNames: Record<string, string>
  tutorMeta?: Record<string, AdminCourseTutorSummary>
}) {
  const router = useRouter()
  const { syncNowToFirestore, refreshFromFirestore } = useFirebase()
  const [courses, setCourses] = useState(initialCourses)
  const [notesById, setNotesById] = useState<Record<string, string>>({})
  const [busyId, setBusyId] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')

  useEffect(() => {
    setCourses(initialCourses)
  }, [initialCourses])

  const sortedCourses = useMemo(
    () =>
      [...courses].sort((a, b) => {
        const diff = (COURSE_ORDER[a.status] ?? 9) - (COURSE_ORDER[b.status] ?? 9)
        if (diff !== 0) return diff
        return (b.createdAt || '').localeCompare(a.createdAt || '')
      }),
    [courses],
  )

  async function refreshCourses() {
    setRefreshing(true)
    setErr('')
    setMsg('')
    try {
      await refreshFromFirestore()
      setMsg('Courses synced with latest submissions.')
    } catch {
      setErr('Could not sync latest courses right now.')
    } finally {
      setRefreshing(false)
    }
  }

  async function setStatus(courseId: string, status: 'published' | 'suspended' | 'draft') {
    setBusyId(`${courseId}:${status}`)
    setErr('')
    setMsg('')
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'review_course',
          courseId,
          status,
          notes: notesById[courseId]?.trim() || undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setErr(data.error || 'Could not update course.')
        return
      }
      setCourses((prev) => prev.map((c) => (c.id === courseId ? data.course : c)))
      await syncNowToFirestore().catch(() => {})
      setMsg(
        status === 'published'
          ? `Course "${data.course.title}" is now published in the marketplace.`
          : `Course "${data.course.title}" updated to ${status.replace('_', ' ')}.`,
      )
      router.refresh()
    } catch {
      setErr('Network error updating course status. Please try again.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {sortedCourses.length} {sortedCourses.length === 1 ? 'course' : 'courses'} total ·{' '}
          {sortedCourses.filter((c) => c.status === 'pending_review').length} awaiting approval
        </p>
        <Button type="button" size="sm" variant="outline" disabled={refreshing} onClick={refreshCourses}>
          <RefreshCw className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? 'Syncing...' : 'Refresh Courses'}
        </Button>
      </div>
      {err && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertCircle className="size-4 shrink-0" />
          <span>{err}</span>
        </div>
      )}
      {msg && (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-brand-royal/30 bg-primary/5 p-3 text-sm font-medium">
          <CheckCircle2 className="size-4 shrink-0 text-brand-royal" />
          <span>{msg}</span>
        </div>
      )}
      {!sortedCourses.length && (
        <div className="rounded-2xl border bg-card p-8 text-center text-sm text-muted-foreground">
          No courses have been submitted yet. Once a verified tutor accepts their commission agreement and creates a course, it will appear here for inspection and publication.
        </div>
      )}
      {sortedCourses.map((c) => {
        const meta = tutorMeta[c.tutorId]
        const tutorDisplayName = meta?.name || tutorNames[c.tutorId] || c.tutorId
        const cardBusy = busyId?.startsWith(`${c.id}:`) ?? false
        const lessonCount = c.modules.reduce((sum, m) => sum + m.lessons.length, 0)

        return (
          <div key={c.id} className="flex flex-col gap-4 rounded-2xl border bg-card p-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>{c.subject}</span>
                  <span>·</span>
                  <span>{c.level}</span>
                  <span>·</span>
                  <span>{c.liveClassesPerWeek} live classes/wk</span>
                  <span>·</span>
                  <span className="rounded-md bg-muted px-2 py-0.5 capitalize font-semibold text-foreground">
                    {c.status.replace('_', ' ')}
                  </span>
                </div>
                <h2 className="mt-1.5 text-lg font-bold">{c.title}</h2>
                <p className="text-xs text-muted-foreground">
                  {c.enrolledCount} enrolled · {c.modules.length} modules ({lessonCount} lessons) · Created {formatDateShort(c.createdAt)}
                </p>
              </div>

              <div className="rounded-xl border bg-muted/30 px-3.5 py-2.5 text-xs">
                <p className="font-semibold text-foreground">Tutor: {tutorDisplayName}</p>
                {meta?.email && <p className="text-muted-foreground">{meta.email}</p>}
                <p className="mt-1">
                  Verification:{' '}
                  <span className={meta?.verified && !meta?.suspended ? 'font-semibold text-success' : 'font-semibold text-destructive'}>
                    {meta ? (meta.suspended ? 'Suspended' : meta.verified ? 'Verified' : 'Unverified') : 'Unknown'}
                  </span>
                </p>
                <p>
                  Commission Agreement:{' '}
                  <span
                    className={
                      meta?.agreementStatus === 'active'
                        ? 'font-semibold text-success'
                        : 'font-semibold text-warning'
                    }
                  >
                    {meta?.agreementStatus === 'active'
                      ? `Active (${meta.tutorPercent}% / ${meta.platformPercent}%)`
                      : meta?.agreementStatus === 'pending_acceptance'
                        ? 'Pending Tutor Acceptance'
                        : 'None Issued'}
                  </span>
                </p>
              </div>
            </div>

            <div className="grid gap-4 text-sm md:grid-cols-2">
              <div className="flex flex-col gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Course Summary</p>
                  <p className="mt-1 text-muted-foreground">{c.summary || 'No summary provided.'}</p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Teaching Methodology & Assessment</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {c.methodology} {c.assessmentApproach ? `· Assessment: ${c.assessmentApproach}` : ''}
                  </p>
                </div>
                {c.objectives.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold uppercase text-muted-foreground">Learning Objectives</p>
                    <ul className="mt-1 list-inside list-disc text-xs text-muted-foreground">
                      {c.objectives.map((obj, idx) => (
                        <li key={idx}>{obj}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase text-muted-foreground">
                    Curriculum Modules ({c.modules.length})
                  </p>
                  <div className="mt-1.5 flex flex-col gap-2">
                    {c.modules.map((mod) => (
                      <div key={mod.id} className="rounded-lg border p-2.5 text-xs">
                        <p className="font-semibold">{mod.title}</p>
                        <ul className="mt-1 flex flex-col gap-0.5 text-muted-foreground">
                          {mod.lessons.map((les) => (
                            <li key={les.id} className="flex items-center justify-between gap-2">
                              <span>• {les.title}</span>
                              <span>{les.durationMinutes} min{les.isPreview ? ' (Preview)' : ''}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Subscription Plans</p>
                  <div className="mt-1.5 flex flex-wrap gap-2">
                    {c.plans.map((plan) => (
                      <div key={plan.id} className="rounded-lg border bg-muted/20 px-3 py-1.5 text-xs tabular-nums">
                        <span className="font-semibold">{plan.label}</span> ({plan.durationDays}d) —{' '}
                        <span className="font-bold text-foreground">{formatKes(plan.priceKes)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {meta && meta.agreementStatus !== 'active' && c.status !== 'published' && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs">
                <span>
                  {meta.agreementStatus === 'pending_acceptance'
                    ? 'Tutor has not yet accepted their commission agreement on /tutor/earnings. They must accept before paid publication.'
                    : 'This tutor has no active commission agreement yet.'}
                </span>
                <Link href="/admin/commissions" className="font-semibold text-brand-royal hover:underline">
                  Manage Agreements →
                </Link>
              </div>
            )}

            <div className="flex flex-col gap-3 border-t pt-3 sm:flex-row sm:items-center">
              <input
                value={notesById[c.id] || ''}
                onChange={(e) => setNotesById((p) => ({ ...p, [c.id]: e.target.value }))}
                placeholder="Optional admin feedback to tutor..."
                className="h-9 flex-1 rounded-lg border border-input bg-background px-3 text-sm"
              />
              <div className="flex flex-wrap gap-2">
                {c.status !== 'draft' && (
                  <Button type="button" size="sm" variant="ghost" disabled={cardBusy} onClick={() => setStatus(c.id, 'draft')}>
                    {busyId === `${c.id}:draft` ? 'Updating...' : 'Return to Draft'}
                  </Button>
                )}
                {c.status !== 'suspended' && (
                  <Button type="button" size="sm" variant="outline" disabled={cardBusy} onClick={() => setStatus(c.id, 'suspended')}>
                    {busyId === `${c.id}:suspended` ? 'Suspending...' : 'Suspend'}
                  </Button>
                )}
                {c.status !== 'published' && (
                  <Button type="button" size="sm" disabled={cardBusy} onClick={() => setStatus(c.id, 'published')}>
                    <BookOpen className="size-3.5" />
                    {busyId === `${c.id}:published` ? 'Publishing...' : 'Publish Course'}
                  </Button>
                )}
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function AdminUsersClient({ users: initialUsers }: { users: Omit<User, 'passwordHash'>[] }) {
  const router = useRouter()
  const { syncNowToFirestore } = useFirebase()
  const [users, setUsers] = useState(initialUsers)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    setUsers(initialUsers)
  }, [initialUsers])

  async function toggle(userId: string, suspended: boolean) {
    setErr('')
    setBusyId(userId)
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'toggle_user_suspension', userId, suspended }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setErr(data.error || 'Action failed.')
        return
      }
      setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, isSuspended: suspended } : u)))
      setConfirmId(null)
      await syncNowToFirestore().catch(() => {})
      router.refresh()
    } catch {
      setErr('Network error updating user status.')
    } finally {
      setBusyId(null)
    }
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
                      <Button type="button" size="sm" variant="destructive" disabled={busyId === u.id} onClick={() => toggle(u.id, !u.isSuspended)}>
                        {busyId === u.id ? 'Saving...' : 'Confirm'}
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
  const { syncNowToFirestore } = useFirebase()
  const [txs, setTxs] = useState(initialTx)
  const [refundId, setRefundId] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  useEffect(() => {
    setTxs(initialTx)
  }, [initialTx])

  async function submitRefund(paymentId: string) {
    setMsg('')
    setErr('')
    setBusyId(paymentId)
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'process_refund', paymentId, reason }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setErr(data.error || 'Refund failed.')
        return
      }
      setTxs((prev) => prev.map((t) => (t.id === paymentId ? data.transaction : t)))
      setRefundId(null)
      setReason('')
      await syncNowToFirestore().catch(() => {})
      setMsg('Refund processed, enrollment cancelled and ledger debited.')
      router.refresh()
    } catch {
      setErr('Network error processing refund.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {err && <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{err}</div>}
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
                        <Button type="button" size="sm" variant="destructive" disabled={busyId === t.id} onClick={() => submitRefund(t.id)}>
                          {busyId === t.id ? 'Processing...' : 'Confirm'}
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
  tutors: initialTutors,
  agreements: initialAgreements,
}: {
  tutors: TutorProfile[]
  agreements: CommissionAgreement[]
}) {
  const router = useRouter()
  const { syncNowToFirestore } = useFirebase()
  const [tutors, setTutors] = useState(initialTutors)
  const [agreements, setAgreements] = useState(initialAgreements)
  const [tutorId, setTutorId] = useState(initialTutors[0]?.userId || '')
  const [platformPercent, setPlatformPercent] = useState(20)
  const [applicableServices, setApplicableServices] = useState('Courses, live classes & assessments')
  const [effectiveFrom, setEffectiveFrom] = useState(new Date().toISOString().slice(0, 10))
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  useEffect(() => {
    setTutors(initialTutors)
    if (!tutorId && initialTutors[0]?.userId) setTutorId(initialTutors[0].userId)
  }, [initialTutors, tutorId])

  useEffect(() => {
    setAgreements(initialAgreements)
  }, [initialAgreements])

  async function create(e: React.FormEvent) {
    e.preventDefault()
    setMsg('')
    setErr('')
    setBusy(true)
    try {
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
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setErr(data.error || 'Could not issue commission agreement.')
        return
      }
      setAgreements((prev) => [data.agreement, ...prev])
      await syncNowToFirestore().catch(() => {})
      setMsg('New versioned commission agreement issued and sent to tutor for acceptance.')
      router.refresh()
    } catch {
      setErr('Network error creating agreement.')
    } finally {
      setBusy(false)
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
        {err && <p className="text-xs text-destructive">{err}</p>}
        {msg && <p className="text-xs text-brand-royal">{msg}</p>}
        <Button type="submit" disabled={busy || !tutorId}>{busy ? 'Issuing...' : 'Issue Agreement'}</Button>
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
  const { syncNowToFirestore } = useFirebase()
  const [batches, setBatches] = useState(initialBatches)
  const [refById, setRefById] = useState<Record<string, string>>({})
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  useEffect(() => {
    setBatches(initialBatches)
  }, [initialBatches])

  async function createBatch() {
    setErr('')
    setMsg('')
    setBusyKey('create')
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create_payout_batch' }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setErr(data.error || 'Cannot create payout batch.')
        return
      }
      setBatches((prev) => [data.batch, ...prev])
      await syncNowToFirestore().catch(() => {})
      setMsg('Weekly payout batch created from available tutor earnings.')
      router.refresh()
    } catch {
      setErr('Network error creating payout batch.')
    } finally {
      setBusyKey(null)
    }
  }

  async function operate(batchId: string, operation: 'approve' | 'reconcile' | 'suspend') {
    setErr('')
    setMsg('')
    setBusyKey(`${batchId}:${operation}`)
    try {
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
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setErr(data.error || 'Operation failed.')
        return
      }
      setBatches((prev) => prev.map((b) => (b.id === batchId ? data.batch : b)))
      await syncNowToFirestore().catch(() => {})
      setMsg(`Payout batch ${operation} completed.`)
      router.refresh()
    } catch {
      setErr('Network error updating payout batch.')
    } finally {
      setBusyKey(null)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          Generate weekly batches and require a verified M-Pesa/bank provider reference before marking payouts completed.
        </p>
        <Button type="button" disabled={busyKey === 'create'} onClick={createBatch}>
          <Wallet className="size-4" />
          {busyKey === 'create' ? 'Generating...' : 'Generate Weekly Payout Batch'}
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
                <Button type="button" size="sm" variant="outline" disabled={busyKey !== null} onClick={() => operate(b.id, 'approve')}>
                  Approve Batch
                </Button>
              )}
              <Button type="button" size="sm" variant="ghost" disabled={busyKey !== null} onClick={() => operate(b.id, 'suspend')}>
                Suspend
              </Button>
              <input
                value={refById[b.id] || ''}
                onChange={(e) => setRefById((p) => ({ ...p, [b.id]: e.target.value }))}
                placeholder="Verified bank / M-Pesa ref (required)"
                className="h-9 flex-1 rounded-lg border border-input bg-background px-3 font-mono text-xs"
              />
              <Button type="button" size="sm" disabled={busyKey !== null} onClick={() => operate(b.id, 'reconcile')}>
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
  const { syncNowToFirestore } = useFirebase()
  const [certs, setCerts] = useState(initialCerts)
  const [studentId, setStudentId] = useState(students[0]?.id || '')
  const [courseId, setCourseId] = useState(courses[0]?.id || '')
  const [kind, setKind] = useState<Certificate['kind']>('course_completion')
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setCerts(initialCerts)
  }, [initialCerts])

  async function issue(e: React.FormEvent) {
    e.preventDefault()
    setErr('')
    setMsg('')
    setBusy(true)
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'issue_certificate', studentId, courseId, kind }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setErr(data.error || 'Could not issue certificate.')
        return
      }
      setCerts((prev) => [data.certificate, ...prev])
      await syncNowToFirestore().catch(() => {})
      setMsg('Official certificate issued.')
      router.refresh()
    } catch {
      setErr('Network error issuing certificate.')
    } finally {
      setBusy(false)
    }
  }

  async function revoke(certificateId: string) {
    setErr('')
    setMsg('')
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'revoke_certificate', certificateId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setErr(data.error || 'Could not revoke certificate.')
        return
      }
      setCerts((prev) => prev.map((c) => (c.id === certificateId ? data.certificate : c)))
      setConfirmRevokeId(null)
      await syncNowToFirestore().catch(() => {})
      setMsg('Certificate revoked.')
      router.refresh()
    } catch {
      setErr('Network error revoking certificate.')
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
        {err && <p className="text-xs text-destructive">{err}</p>}
        {msg && <p className="text-xs text-brand-royal">{msg}</p>}
        <Button type="submit" disabled={busy || !studentId || !courseId}>
          {busy ? 'Issuing...' : 'Issue Certificate'}
        </Button>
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
  const { syncNowToFirestore } = useFirebase()
  const [tokens, setTokens] = useState(initialTokens)
  const [studentId, setStudentId] = useState(students[0]?.id || '')
  const [tokenId, setTokenId] = useState(initialTokens[0]?.id || '')
  const [reason, setReason] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  useEffect(() => {
    setTokens(initialTokens)
  }, [initialTokens])

  async function award(e: React.FormEvent) {
    e.preventDefault()
    setMsg('')
    setErr('')
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'award_token', studentId, tokenId, reason }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setErr(data.error || 'Could not award token.')
        return
      }
      setReason('')
      await syncNowToFirestore().catch(() => {})
      setMsg('Appreciation token awarded to student!')
      router.refresh()
    } catch {
      setErr('Network error awarding token.')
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
        {err && <p className="text-xs text-destructive">{err}</p>}
        {msg && <p className="text-xs text-brand-royal">{msg}</p>}
        <Button type="submit" disabled={!studentId || !tokenId}>Award Token</Button>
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
  const { syncNowToFirestore } = useFirebase()
  const [reviews, setReviews] = useState(initialReviews)
  const [err, setErr] = useState('')

  useEffect(() => {
    setReviews(initialReviews)
  }, [initialReviews])

  async function toggle(reviewId: string, hidden: boolean) {
    setErr('')
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'moderate_review', reviewId, hidden }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setErr(data.error || 'Could not update review.')
        return
      }
      setReviews((prev) => prev.map((r) => (r.id === reviewId ? data.review : r)))
      await syncNowToFirestore().catch(() => {})
    } catch {
      setErr('Network error moderating review.')
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {err && <p className="text-sm text-destructive">{err}</p>}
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
  const { syncNowToFirestore } = useFirebase()
  const [complaints, setComplaints] = useState(initialComplaints)
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')

  useEffect(() => {
    setComplaints(initialComplaints)
  }, [initialComplaints])

  async function updateStatus(complaintId: string, status: Complaint['status']) {
    setErr('')
    setMsg('')
    try {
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
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setErr(data.error || 'Could not update complaint.')
        return
      }
      setComplaints((prev) => prev.map((c) => (c.id === complaintId ? data.complaint : c)))
      await syncNowToFirestore().catch(() => {})
      setMsg(`Complaint marked ${status}.`)
    } catch {
      setErr('Network error updating complaint.')
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {err && <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{err}</div>}
      {msg && <div className="rounded-xl border bg-primary/5 p-3 text-sm font-medium">{msg}</div>}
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

type AdminConversationView = Conversation & {
  tutorName?: string
  tutorEmail?: string
  unreadCount?: number
}

export function AdminMessagesClient({
  conversations: initialConvs,
  tutorDirectory = {},
}: {
  conversations: AdminConversationView[]
  tutorDirectory?: Record<string, { fullName: string; email: string }>
}) {
  const { syncNowToFirestore, scheduleSyncToFirestore } = useFirebase()
  const [convs, setConvs] = useState<AdminConversationView[]>(initialConvs)
  const [replies, setReplies] = useState<Record<string, string>>({})
  const [searchQuery, setSearchQuery] = useState('')
  const [filterMode, setFilterMode] = useState<'all' | 'tutor_admin' | 'unread'>('all')
  const [sendingId, setSendingId] = useState<string | null>(null)
  const [failedId, setFailedId] = useState<string | null>(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    setConvs(initialConvs)
  }, [initialConvs])

  useEffect(() => {
    let active = true
    async function loadLatest() {
      try {
        const idToken = await auth.currentUser?.getIdToken().catch(() => null)
        const headers: Record<string, string> = {}
        if (idToken) headers.Authorization = `Bearer ${idToken}`
        const res = await fetch('/api/messages', { headers, cache: 'no-store' })
        if (!res.ok || !active) return
        const data = (await res.json()) as { conversations?: AdminConversationView[] }
        if (active && Array.isArray(data.conversations)) {
          setConvs(data.conversations)
        }
      } catch {
        // Keep initial SSR data on transient error
      }
    }
    void loadLatest()
    return () => {
      active = false
    }
  }, [])

  async function getAuthHeaders() {
    const idToken = await auth.currentUser?.getIdToken().catch(() => null)
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (idToken) headers.Authorization = `Bearer ${idToken}`
    return headers
  }

  async function markRead(conversationId: string) {
    try {
      const res = await fetch('/api/messages', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({ action: 'mark_read', conversationId }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.conversation) {
        setConvs((prev) => prev.map((c) => (c.id === conversationId ? data.conversation : c)))
        scheduleSyncToFirestore()
      }
    } catch {
      // ignore non-critical mark_read error
    }
  }

  async function send(conversationId: string) {
    const body = (replies[conversationId] || '').trim()
    if (!body || sendingId) return
    setErr('')
    setFailedId(null)
    setSendingId(conversationId)
    try {
      const res = await fetch('/api/messages', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({ action: 'send', conversationId, body }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.conversation) {
        setErr(data.error || 'Could not send reply. Your text is preserved—please retry.')
        setFailedId(conversationId)
        return
      }
      setConvs((prev) => prev.map((c) => (c.id === conversationId ? data.conversation : c)))
      setReplies((p) => ({ ...p, [conversationId]: '' }))
      await syncNowToFirestore().catch(() => {})
    } catch {
      setErr('Network error sending message. Your draft is preserved—please retry.')
      setFailedId(conversationId)
    } finally {
      setSendingId(null)
    }
  }

  function resolveTutorIdentity(c: AdminConversationView) {
    const idCandidate = c.tutorUid || c.participantIds.find((pid) => Boolean(tutorDirectory[pid]))
    const fromDir = idCandidate ? tutorDirectory[idCandidate] : undefined
    return {
      name: c.tutorName || fromDir?.fullName,
      email: c.tutorEmail || fromDir?.email,
      uid: idCandidate,
    }
  }

  function getUnreadCount(c: AdminConversationView) {
    if (typeof c.unreadCount === 'number') return c.unreadCount
    return c.messages.filter((m) => m.senderRole !== 'admin' && m.isRead !== true).length
  }

  const totalUnread = convs.reduce((sum, c) => sum + getUnreadCount(c), 0)
  const visibleConvs = convs.filter((c) => {
    if (filterMode === 'tutor_admin' && c.kind !== 'tutor_admin') return false
    if (filterMode === 'unread' && getUnreadCount(c) === 0) return false
    const q = searchQuery.trim().toLowerCase()
    if (!q) return true
    const tutor = resolveTutorIdentity(c)
    return (
      c.subject.toLowerCase().includes(q) ||
      (tutor.name || '').toLowerCase().includes(q) ||
      (tutor.email || '').toLowerCase().includes(q) ||
      c.messages.some((m) => m.body.toLowerCase().includes(q) || m.senderName.toLowerCase().includes(q))
    )
  })

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={filterMode === 'all' ? 'default' : 'outline'}
            onClick={() => setFilterMode('all')}
          >
            All Threads ({convs.length})
          </Button>
          <Button
            type="button"
            size="sm"
            variant={filterMode === 'tutor_admin' ? 'default' : 'outline'}
            onClick={() => setFilterMode('tutor_admin')}
          >
            Tutor–Admin ({convs.filter((c) => c.kind === 'tutor_admin').length})
          </Button>
          <Button
            type="button"
            size="sm"
            variant={filterMode === 'unread' ? 'default' : 'outline'}
            onClick={() => setFilterMode('unread')}
          >
            Unread ({totalUnread})
          </Button>
        </div>
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search tutor, email, subject or text..."
          className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm sm:w-72"
        />
      </div>

      {err && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{err}</p>}
      {visibleConvs.length === 0 ? (
        <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
          No matching conversations found.
        </div>
      ) : (
        visibleConvs.map((c) => {
          const tutor = resolveTutorIdentity(c)
          const unread = getUnreadCount(c)
          return (
            <div key={c.id} className="rounded-xl border bg-card p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="uppercase">{c.kind.replace('_', ' ')}</span>
                    {tutor.name && (
                      <>
                        <span>·</span>
                        <span className="font-medium text-foreground">Tutor: {tutor.name}</span>
                        {tutor.email && <span>({tutor.email})</span>}
                      </>
                    )}
                    {c.lastMessageAt && (
                      <>
                        <span>·</span>
                        <span>Updated {formatDateTime(c.lastMessageAt)}</span>
                      </>
                    )}
                  </div>
                  <h2 className="mt-1 font-semibold">{c.subject}</h2>
                </div>
                {unread > 0 && (
                  <Button type="button" size="sm" variant="outline" onClick={() => markRead(c.id)}>
                    {unread} Unread · Mark Read
                  </Button>
                )}
              </div>
              <div className="mt-3 flex flex-col gap-2">
                {c.messages.map((m) => (
                  <div key={m.id} className="rounded-lg bg-muted/40 p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-muted-foreground">
                      <span>
                        <span className="font-semibold text-foreground">{m.senderName}</span> ({m.senderRole})
                      </span>
                      <span>{formatDateTime(m.createdAt)}</span>
                    </div>
                    <p className="mt-1 text-sm text-foreground">{m.body}</p>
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
                <Button type="button" size="sm" disabled={sendingId === c.id} onClick={() => send(c.id)}>
                  <Send className="size-4" />
                  {sendingId === c.id ? 'Sending...' : 'Send'}
                </Button>
                {failedId === c.id && (
                  <Button type="button" size="sm" variant="outline" onClick={() => send(c.id)}>
                    Retry
                  </Button>
                )}
              </div>
            </div>
          )
        })
      )}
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
  const { syncNowToFirestore } = useFirebase()
  const [defaultPct, setDefaultPct] = useState(settings.defaultPlatformCommissionPercent)
  const [payoutSchedule, setPayoutSchedule] = useState(settings.payoutSchedule)
  const [minPayoutKes, setMinPayoutKes] = useState(settings.minPayoutKes)
  const [allowTutorSelfRegistration, setAllowTutorSelfRegistration] = useState(settings.allowTutorSelfRegistration)
  const [requireGuardianConsentForMinors, setRequireGuardianConsentForMinors] = useState(settings.requireGuardianConsentForMinors)
  const [maintenanceMode, setMaintenanceMode] = useState(settings.maintenanceMode)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  useEffect(() => {
    setDefaultPct(settings.defaultPlatformCommissionPercent)
    setPayoutSchedule(settings.payoutSchedule)
    setMinPayoutKes(settings.minPayoutKes)
    setAllowTutorSelfRegistration(settings.allowTutorSelfRegistration)
    setRequireGuardianConsentForMinors(settings.requireGuardianConsentForMinors)
    setMaintenanceMode(settings.maintenanceMode)
  }, [settings])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setMsg('')
    setErr('')
    setBusy(true)
    try {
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
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setErr(data.error || 'Could not save settings.')
        return
      }
      await syncNowToFirestore().catch(() => {})
      setMsg('Platform settings saved.')
      router.refresh()
    } catch {
      setErr('Network error saving settings.')
    } finally {
      setBusy(false)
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
        {err && <p className="text-sm font-medium text-destructive">{err}</p>}
        {msg && <p className="text-sm font-medium text-brand-royal">{msg}</p>}
        <Button type="submit" disabled={busy} className="self-start">
          {busy ? 'Saving...' : 'Save Platform Settings'}
        </Button>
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
