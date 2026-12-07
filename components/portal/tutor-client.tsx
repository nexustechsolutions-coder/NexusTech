'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Handshake,
  Loader2,
  Lock,
  LogIn,
  Megaphone,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Video,
} from 'lucide-react'
import { ref, uploadBytes } from 'firebase/storage'
import { AccountRoleConflictError, useFirebase } from '@/components/firebase/firebase-provider'
import { LiveClassroomModal, SignedMaterialModal } from '@/components/portal/shared-modals'
import { Button } from '@/components/ui/button'
import { auth, storage } from '@/lib/firebase/client'
import { formatDateShort, formatDateTime, formatKes, formatKesMinor } from '@/lib/format'

import type {
  Announcement,
  Assessment,
  AssessmentAttempt,
  CommissionAgreement,
  Conversation,
  Course,
  CourseQuestion,
  CourseResource,
  DifficultyLevel,
  EducationLevel,
  LiveClass,
  PaymentAgreementAcceptance,
  Question,
  QuestionKind,
  ResourceKind,
  TutorApplication,
  TutorProfile,
} from '@/lib/types'

export function TutorPortalSync() {
  const pathname = usePathname()
  const router = useRouter()
  const { authReady, firebaseUser, resolvedSession, refreshFromFirestore } = useFirebase()
  const syncedUidRef = useRef<string | null>(null)
  const pathnameRef = useRef(pathname)
  pathnameRef.current = pathname

  useEffect(() => {
    if (!firebaseUser) {
      syncedUidRef.current = null
      return
    }
    if (!authReady || !firebaseUser.emailVerified) return
    if (syncedUidRef.current === firebaseUser.uid) return
    syncedUidRef.current = firebaseUser.uid
    void refreshFromFirestore({ silent: Boolean(resolvedSession) })
      .then((updatedUser) => {
        if (pathnameRef.current.startsWith('/tutor/application') && updatedUser?.isVerifiedTutor) {
          router.replace('/tutor/dashboard')
          router.refresh()
        }
      })
      .catch(() => {})
  }, [authReady, firebaseUser, resolvedSession, refreshFromFirestore, router])

  return null
}

function getFriendlyGoogleLinkError(err: unknown): string | null {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : ''
  const message = err instanceof Error ? err.message : ''
  if (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    message.includes('popup-closed-by-user') ||
    message.includes('cancelled-popup-request')
  ) {
    return null
  }
  if (code === 'auth/popup-blocked' || message.includes('popup-blocked')) {
    return 'Your browser blocked the sign-in window. Please allow pop-ups for this site and try again.'
  }
  if (code === 'auth/unauthorized-domain' || message.includes('auth/unauthorized-domain')) {
    return 'Google linking is unavailable on this preview link. Open our main site to link your Google account.'
  }
  if (
    err instanceof AccountRoleConflictError ||
    message.includes('already registered') ||
    message.includes('separate email')
  ) {
    return message
  }
  return 'Unable to connect Google right now. Please try again.'
}

const SUBJECTS_LIST = [
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'English & Literature',
  'Computer Science',
  'Kiswahili',
  'Business & Accounting',
  'History & Government',
]
const LEVELS_LIST: EducationLevel[] = ['Primary', 'Junior School', 'Senior School', 'University', 'Professional']

const ALLOWED_DOC_EXTS = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.doc', '.docx'])
const ALLOWED_DOC_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
])
const MAX_DOC_BYTES = 15_000_000

interface QueuedVerificationDoc {
  id: string
  kind: TutorApplication['documents'][number]['kind']
  fileName: string
  mimeType: string
  sizeBytes: number
  file?: File
}

function validatePhoneFrontend(phone: string): boolean {
  const trimmed = phone.trim()
  if (!/^[+0-9()\-\s]{7,24}$/.test(trimmed)) return false
  const digits = trimmed.replace(/\D/g, '')
  return digits.length >= 9 && digits.length <= 15
}

function validateIdNumberFrontend(idNum: string): boolean {
  const trimmed = idNum.trim()
  if (!/^[A-Za-z0-9\-/ ]{5,24}$/.test(trimmed)) return false
  const alnum = trimmed.replace(/[^A-Za-z0-9]/g, '')
  return alnum.length >= 5 && alnum.length <= 20
}

export function TutorApplicationClient({
  application: initialApp,
  docTokens,
  defaultFullName = '',
  defaultEmail = '',
  defaultPhone = '',
  isVerifiedTutor = false,
}: {
  application?: TutorApplication
  docTokens: Record<string, string>
  defaultFullName?: string
  defaultEmail?: string
  defaultPhone?: string
  isVerifiedTutor?: boolean
}) {
  const router = useRouter()
  const { authReady, firebaseUser, signInWithGoogle, syncNowToFirestore, refreshFromFirestore } = useFirebase()
  const [app, setApp] = useState(initialApp)
  const [docTokensState, setDocTokensState] = useState<Record<string, string>>(docTokens)
  const [editingSubmitted, setEditingSubmitted] = useState(false)
  const [fullLegalName, setFullLegalName] = useState(initialApp?.fullLegalName || defaultFullName)
  const [email, setEmail] = useState(initialApp?.email || defaultEmail)
  const [phone, setPhone] = useState(initialApp?.phone || defaultPhone)
  const [residentialAddress, setResidentialAddress] = useState(initialApp?.residentialAddress || '')
  const [idNumber, setIdNumber] = useState(initialApp?.idNumber || '')
  const [teachingType, setTeachingType] = useState<TutorApplication['teachingType']>(
    initialApp?.teachingType || 'Academic School',
  )
  const [teachesMinors, setTeachesMinors] = useState(Boolean(initialApp?.teachesMinors))
  const [tscNumber, setTscNumber] = useState(initialApp?.tscNumber || '')
  const [experienceYears, setExperienceYears] = useState(initialApp?.experienceYears ?? 2)
  const [qualificationsSummary, setQualificationsSummary] = useState(initialApp?.qualificationsSummary || '')
  const [referencesSummary, setReferencesSummary] = useState(initialApp?.referencesSummary || '')
  const [subjects, setSubjects] = useState<string[]>(initialApp?.subjects.length ? initialApp.subjects : ['Mathematics'])
  const [levels, setLevels] = useState<EducationLevel[]>(
    initialApp?.levels.length ? initialApp.levels : ['Senior School'],
  )
  const [docKind, setDocKind] = useState<TutorApplication['documents'][number]['kind']>('national_id')
  const [docFileName, setDocFileName] = useState('')
  const [queuedDocs, setQueuedDocs] = useState<QueuedVerificationDoc[]>([])
  const [viewingDoc, setViewingDoc] = useState<{ token: string; title: string } | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [syncWarning, setSyncWarning] = useState('')
  const [busy, setBusy] = useState(false)
  const [retryingSync, setRetryingSync] = useState(false)
  const [checkingStatus, setCheckingStatus] = useState(false)
  const [linkingGoogle, setLinkingGoogle] = useState(false)
  const submitLockRef = useRef(false)

  useEffect(() => {
    setDocTokensState((prev) => ({ ...prev, ...docTokens }))
  }, [docTokens])

  useEffect(() => {
    if (!initialApp) return
    setApp((prev) => {
      if (prev && initialApp.status === 'draft' && prev.status !== 'draft') {
        return prev
      }
      return initialApp
    })
    setFullLegalName((prev) => prev || initialApp.fullLegalName)
    setEmail((prev) => prev || initialApp.email)
    setPhone((prev) => prev || initialApp.phone)
    setResidentialAddress((prev) => prev || initialApp.residentialAddress)
    setIdNumber((prev) => prev || initialApp.idNumber)
    setTscNumber((prev) => prev || initialApp.tscNumber || '')
    setQualificationsSummary((prev) => prev || initialApp.qualificationsSummary)
    setReferencesSummary((prev) => prev || initialApp.referencesSummary)
    if (initialApp.teachingType) setTeachingType(initialApp.teachingType)
    if (initialApp.teachesMinors) setTeachesMinors(true)
    if (initialApp.experienceYears > 0) setExperienceYears(initialApp.experienceYears)
    if (initialApp.subjects.length > 0) setSubjects(initialApp.subjects)
    if (initialApp.levels.length > 0) setLevels(initialApp.levels)
    if (initialApp.status === 'approved' || initialApp.status === 'submitted' || initialApp.status === 'under_review') {
      setEditingSubmitted(false)
    }
  }, [initialApp])

  async function refreshStatus() {
    setCheckingStatus(true)
    setErr('')
    setMsg('')
    try {
      const updatedUser = await refreshFromFirestore()
      const loginRes = await fetch('/api/auth/login', { cache: 'no-store' }).catch(() => null)
      const loginData = loginRes?.ok
        ? ((await loginRes.json().catch(() => ({}))) as { isVerifiedTutor?: boolean })
        : null
      if (updatedUser?.isVerifiedTutor || loginData?.isVerifiedTutor) {
        router.replace('/tutor/dashboard')
        router.refresh()
        return
      }
      router.refresh()
      setMsg('Verification status checked — your application is up to date.')
    } catch {
      router.refresh()
    } finally {
      setCheckingStatus(false)
    }
  }

  async function handleConnectGoogle() {
    setLinkingGoogle(true)
    setErr('')
    setMsg('')
    try {
      const { isVerifiedTutor: verifiedAfterLink } = await signInWithGoogle('tutor', {
        fullName: fullLegalName.trim() || undefined,
        phone: phone.trim() || undefined,
        teachingType,
        primarySubject: subjects[0] || undefined,
      })
      if (verifiedAfterLink) {
        router.replace('/tutor/dashboard')
        router.refresh()
        return
      }
      setMsg('Google account connected! Your verification application will sync automatically with administrators.')
      router.refresh()
    } catch (error) {
      const friendly = getFriendlyGoogleLinkError(error)
      if (friendly) setErr(friendly)
    } finally {
      setLinkingGoogle(false)
    }
  }

  function toggleSubject(sub: string) {
    setSubjects((prev) => (prev.includes(sub) ? prev.filter((s) => s !== sub) : [...prev, sub]))
    setFieldErrors((prev) => {
      const next = { ...prev }
      delete next.subjects
      return next
    })
  }
  function toggleLevel(lv: EducationLevel) {
    setLevels((prev) => (prev.includes(lv) ? prev.filter((l) => l !== lv) : [...prev, lv]))
    setFieldErrors((prev) => {
      const next = { ...prev }
      delete next.levels
      return next
    })
  }

  function clearFieldError(field: string) {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev
      const next = { ...prev }
      delete next[field]
      return next
    })
  }

  function handleFileSelection(files: FileList | null) {
    if (!files || files.length === 0) return
    setErr('')
    clearFieldError('documents')
    const accepted: QueuedVerificationDoc[] = []
    for (const file of Array.from(files)) {
      const dotIdx = file.name.lastIndexOf('.')
      const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : ''
      const mime = (file.type || '').toLowerCase()
      if (!ALLOWED_DOC_EXTS.has(ext) && !ALLOWED_DOC_MIMES.has(mime)) {
        setErr(`"${file.name}" is not a supported file type. Upload PDF, JPG, PNG, WEBP, DOC, or DOCX files only.`)
        continue
      }
      if (file.size <= 0 || file.size > MAX_DOC_BYTES) {
        setErr(`"${file.name}" must be under 15 MB.`)
        continue
      }
      const resolvedMime =
        mime && ALLOWED_DOC_MIMES.has(mime)
          ? mime
          : ext === '.pdf'
            ? 'application/pdf'
            : ext === '.png'
              ? 'image/png'
              : ext === '.webp'
                ? 'image/webp'
                : ext === '.doc'
                  ? 'application/msword'
                  : ext === '.docx'
                    ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                    : 'image/jpeg'
      accepted.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        kind: docKind,
        fileName: file.name,
        mimeType: resolvedMime,
        sizeBytes: file.size,
        file,
      })
    }
    if (accepted.length > 0) {
      setQueuedDocs((prev) => [...prev, ...accepted])
    }
  }

  function queueDocument() {
    if (!docFileName.trim()) return
    clearFieldError('documents')
    setQueuedDocs((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        kind: docKind,
        fileName: docFileName.trim(),
        mimeType: docFileName.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg',
        sizeBytes: 245000,
      },
    ])
    setDocFileName('')
  }

  function removeQueuedDoc(docId: string) {
    setQueuedDocs((prev) => prev.filter((d) => d.id !== docId))
  }

  function validateForm(submitNow: boolean): Record<string, string> {
    const errors: Record<string, string> = {}
    const expNum = Number(experienceYears)

    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errors.email = 'Please enter a valid email address.'
    }
    if (phone.trim() && !validatePhoneFrontend(phone)) {
      errors.phone = 'Enter a valid phone number (9 to 15 digits, e.g. +254712345678).'
    }
    if (idNumber.trim() && !validateIdNumberFrontend(idNumber)) {
      errors.idNumber = 'Enter a valid National ID or Passport number (5 to 20 letters/digits).'
    }
    if (tscNumber.trim() && !/^[A-Za-z0-9\-/]{3,24}$/.test(tscNumber.trim())) {
      errors.tscNumber = 'TSC / licence number must be 3 to 24 letters, digits, or hyphens.'
    }
    if (!Number.isInteger(expNum) || expNum < 0 || expNum > 60) {
      errors.experienceYears = 'Enter a whole number of years between 0 and 60.'
    }

    if (submitNow) {
      if (fullLegalName.trim().length < 2) {
        errors.fullLegalName = 'Full legal name is required.'
      }
      if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        errors.email = 'A valid email address is required.'
      }
      if (!validatePhoneFrontend(phone)) {
        errors.phone = 'A valid phone number (9 to 15 digits) is required.'
      }
      if (!validateIdNumberFrontend(idNumber)) {
        errors.idNumber = 'A valid National ID or Passport number is required.'
      }
      if (residentialAddress.trim().length < 5) {
        errors.residentialAddress = 'Please enter your complete residential address.'
      }
      if (qualificationsSummary.trim().length < 5) {
        errors.qualificationsSummary = 'Please describe your academic qualifications and institutions.'
      }
      if (referencesSummary.trim().length < 5) {
        errors.referencesSummary = 'Please list at least one professional referee.'
      }
      if (subjects.length === 0) {
        errors.subjects = 'Select at least one teaching subject.'
      }
      if (levels.length === 0) {
        errors.levels = 'Select at least one education level.'
      }
      const totalDocs = (app?.documents.length || 0) + queuedDocs.length + (docFileName.trim() ? 1 : 0)
      if (totalDocs === 0) {
        errors.documents = 'Please upload at least one identity or qualification document.'
      }
    }
    return errors
  }

  async function uploadPrivateDocFile(
    item: QueuedVerificationDoc,
  ): Promise<{
    kind: TutorApplication['documents'][number]['kind']
    fileName: string
    mimeType: string
    sizeBytes: number
    storagePath?: string
  }> {
    if (!item.file) {
      return {
        kind: item.kind,
        fileName: item.fileName,
        mimeType: item.mimeType,
        sizeBytes: item.sizeBytes,
      }
    }

    // Upload binary privately to Firebase Storage when authenticated & verified
    if (firebaseUser && firebaseUser.emailVerified) {
      try {
        const cleanUid = firebaseUser.uid.replace(/[^a-zA-Z0-9_-]/g, '-')
        const cleanAppId = (app?.id || 'pending').replace(/[^a-zA-Z0-9_-]/g, '-')
        const cleanFileName = item.fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100) || 'document'
        const storagePath = `tutor-verification/${cleanUid}/${cleanAppId}/${Date.now()}-${item.kind}-${cleanFileName}`
        await uploadBytes(ref(storage, storagePath), item.file, {
          contentType: item.mimeType,
          customMetadata: {
            kind: item.kind,
            uploadedBy: firebaseUser.uid,
          },
        })
        return {
          kind: item.kind,
          fileName: item.fileName,
          mimeType: item.mimeType,
          sizeBytes: item.sizeBytes,
          storagePath,
        }
      } catch (storageErr) {
        console.warn('[Verification] Firebase Storage upload fallback to private endpoint:', storageErr)
      }
    }

    const formData = new FormData()
    formData.append('kind', item.kind)
    formData.append('file', item.file)
    const uploadRes = await fetch('/api/files/tutor-doc', {
      method: 'POST',
      body: formData,
    })
    const uploadJson = (await uploadRes.json().catch(() => ({}))) as {
      storagePath?: string
      fileName?: string
      mimeType?: string
      sizeBytes?: number
      error?: string
    }
    if (!uploadRes.ok || !uploadJson.storagePath) {
      throw new Error(uploadJson.error || `Failed to upload "${item.fileName}".`)
    }
    return {
      kind: item.kind,
      fileName: uploadJson.fileName || item.fileName,
      mimeType: uploadJson.mimeType || item.mimeType,
      sizeBytes: uploadJson.sizeBytes || item.sizeBytes,
      storagePath: uploadJson.storagePath,
    }
  }

  async function retryCloudSync() {
    setRetryingSync(true)
    setSyncWarning('')
    try {
      await syncNowToFirestore()
      setMsg('Application synced to cloud storage.')
    } catch {
      setSyncWarning('Your application is saved on the server, but cloud sync could not complete right now. Click Retry Cloud Sync when your connection stabilizes.')
    } finally {
      setRetryingSync(false)
    }
  }

  async function submitApplication(submitNow: boolean) {
    if (submitLockRef.current || busy) return
    setErr('')
    setMsg('')
    setSyncWarning('')

    const errors = validateForm(submitNow)
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) {
      const firstError = Object.values(errors)[0]
      setErr(firstError || 'Please correct the highlighted fields before continuing.')
      return
    }

    submitLockRef.current = true
    setBusy(true)

    const rawDocs: QueuedVerificationDoc[] = docFileName.trim()
      ? [
          ...queuedDocs,
          {
            id: `${Date.now()}-manual`,
            kind: docKind,
            fileName: docFileName.trim(),
            mimeType: docFileName.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg',
            sizeBytes: 245000,
          },
        ]
      : queuedDocs

    try {
      const uploadedDocs: {
        kind: TutorApplication['documents'][number]['kind']
        fileName: string
        mimeType: string
        sizeBytes: number
        storagePath?: string
      }[] = []
      for (const item of rawDocs) {
        uploadedDocs.push(await uploadPrivateDocFile(item))
      }

      const res = await fetch('/api/tutor/application', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullLegalName: fullLegalName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          residentialAddress: residentialAddress.trim(),
          idNumber: idNumber.trim(),
          teachingType,
          teachesMinors,
          tscNumber: tscNumber.trim() || undefined,
          experienceYears: Number.isFinite(Number(experienceYears)) ? Number(experienceYears) : 0,
          qualificationsSummary: qualificationsSummary.trim(),
          referencesSummary: referencesSummary.trim(),
          subjects,
          levels,
          submitNow,
          newDocuments: uploadedDocs,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setErr(data.error || 'Could not save application.')
        return
      }
      setApp(data.application)
      if (data.docTokens && typeof data.docTokens === 'object') {
        setDocTokensState((prev) => ({ ...prev, ...data.docTokens }))
      }
      setQueuedDocs([])
      setDocFileName('')
      setFieldErrors({})
      setEditingSubmitted(false)
      setMsg(
        submitNow
          ? 'Application submitted! Status is now Pending Review while administrators verify your credentials.'
          : 'Draft saved successfully.',
      )
      if (submitNow && typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' })
      }
      try {
        await syncNowToFirestore()
      } catch {
        setSyncWarning('Application saved, but cloud synchronization could not finish right now. You can retry sync below.')
      }
      router.refresh()
    } catch (submitErr) {
      setErr(
        submitErr instanceof Error
          ? submitErr.message
          : 'Unable to save your application right now. Please try again.',
      )
    } finally {
      setBusy(false)
      submitLockRef.current = false
    }
  }

  const status = app?.status || 'draft'
  const isApproved = status === 'approved' || isVerifiedTutor
  const isRejected = !isApproved && status === 'rejected'
  const isPendingReview = !isApproved && (status === 'submitted' || status === 'under_review')
  const isInfoRequired = !isApproved && status === 'info_required'
  const showForm = !isApproved && (status === 'draft' || isInfoRequired || (isRejected && editingSubmitted))

  const statusLabel =
    status === 'submitted'
      ? 'Pending Review'
      : status === 'under_review'
        ? 'Under Administrator Review'
        : status === 'info_required'
          ? 'Additional Info Required'
          : status.replace('_', ' ')

  const currentStep = isApproved ? 4 : isPendingReview ? 3 : 2
  const steps = [
    { num: 1, title: 'Account Created', desc: 'Educator login ready' },
    { num: 2, title: 'Verification Details', desc: 'ID, qualifications & docs' },
    { num: 3, title: 'Admin Review', desc: 'Approval & commission rate' },
    { num: 4, title: 'Teach & Earn', desc: 'Accept agreement & publish' },
  ]

  return (
    <div className="flex flex-col gap-6">
      <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Tutor onboarding steps">
        {steps.map((s) => {
          const done = s.num < currentStep || (isApproved && s.num === 4)
          const active = s.num === currentStep && !isApproved
          return (
            <li
              key={s.num}
              className={`flex items-start gap-3 rounded-xl border p-4 ${
                done
                  ? 'border-success/40 bg-success/5'
                  : active
                    ? 'border-primary/50 bg-primary/5'
                    : 'bg-card'
              }`}
            >
              <span
                className={`flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                  done
                    ? 'bg-success text-white'
                    : active
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground'
                }`}
              >
                {s.num}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold">{s.title}</p>
                <p className="text-xs text-muted-foreground">{s.desc}</p>
              </div>
            </li>
          )
        })}
      </ol>

      {authReady && !firebaseUser && !isApproved && (
        <div className="flex flex-col justify-between gap-4 rounded-xl border border-brand-royal/30 bg-primary/5 p-4 sm:flex-row sm:items-center">
          <div className="flex flex-col gap-1">
            <p className="text-sm font-semibold">Connect Google to sync with administrators</p>
            <p className="text-xs text-muted-foreground">
              Link your Google account so your verification application is saved to the cloud queue and your Tutor Portal unlocks immediately once approved.
            </p>
          </div>
          <Button type="button" size="sm" className="shrink-0 gap-2" disabled={linkingGoogle} onClick={handleConnectGoogle}>
            <LogIn className="size-3.5" aria-hidden="true" />
            {linkingGoogle ? 'Connecting...' : 'Connect Google'}
          </Button>
        </div>
      )}

      {app && (
        <div className="rounded-xl border bg-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs text-muted-foreground">Verification Status</p>
              <p className="text-lg font-bold capitalize">{statusLabel}</p>
            </div>
            <div className="flex flex-wrap gap-4 text-xs">
              <span className={app.identityVerified ? 'font-semibold text-success' : 'text-muted-foreground'}>
                Identity: {app.identityVerified ? 'Verified' : 'Pending'}
              </span>
              <span className={app.qualificationsVerified ? 'font-semibold text-success' : 'text-muted-foreground'}>
                Qualifications: {app.qualificationsVerified ? 'Verified' : 'Pending'}
              </span>
              <span className={app.safeguardingVerified ? 'font-semibold text-success' : 'text-muted-foreground'}>
                Safeguarding: {app.safeguardingVerified ? 'Verified' : 'Pending'}
              </span>
            </div>
          </div>
          {app.reviewerNotes && (
            <p className="mt-3 rounded-lg bg-muted/50 p-3 text-sm">Admin notes: {app.reviewerNotes}</p>
          )}
        </div>
      )}

      {isApproved && (
        <div className="flex flex-col gap-4 rounded-2xl border border-success/40 bg-success/10 p-6">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 size-6 shrink-0 text-success" aria-hidden="true" />
            <div>
              <h2 className="text-lg font-bold">Your Tutor Account Is Approved!</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Next step: review and accept your revenue-sharing commission agreement, then open your Tutor Workspace to create and publish courses.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href="/tutor/earnings" className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
              Review & Accept Agreement
            </Link>
            <Link href="/tutor/dashboard" className="rounded-lg border bg-card px-4 py-2 text-sm font-medium hover:bg-muted">
              Open Tutor Workspace
            </Link>
          </div>
        </div>
      )}

      {isPendingReview && (
        <div className="flex flex-col gap-4 rounded-2xl border border-primary/30 bg-primary/5 p-6">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-primary" aria-hidden="true" />
            <div>
              <h2 className="text-lg font-bold">
                {status === 'under_review'
                  ? 'Under Administrator Review'
                  : 'Pending Review — Application Submitted'}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Your verification form has been submitted and locked to prevent duplicate submissions. An administrator is reviewing your identity, qualifications, and safeguarding details and will unlock your Tutor Portal once verified.
              </p>
            </div>
          </div>
          <div className="grid gap-3 rounded-xl border bg-card p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <p className="text-xs text-muted-foreground">Legal Name</p>
              <p className="font-medium">{app?.fullLegalName}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Email & Phone</p>
              <p className="font-medium">
                {app?.email}
                {app?.phone ? ` · ${app.phone}` : ''}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Teaching Category</p>
              <p className="font-medium">{app?.teachingType}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Subjects</p>
              <p className="font-medium">{app?.subjects.join(', ') || '—'}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Education Levels</p>
              <p className="font-medium">{app?.levels.join(', ') || '—'}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Uploaded Documents</p>
              <p className="font-medium">{app?.documents.length || 0} file(s) attached</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button type="button" disabled={checkingStatus} onClick={refreshStatus}>
              <RefreshCw className={`size-3.5 ${checkingStatus ? 'animate-spin' : ''}`} aria-hidden="true" />
              {checkingStatus ? 'Checking...' : 'Refresh Verification Status'}
            </Button>
            <Link
              href="/tutor/messages"
              className="inline-flex items-center gap-2 rounded-lg border bg-card px-4 py-2 text-sm font-medium hover:bg-muted"
            >
              <MessageSquare className="size-4" aria-hidden="true" />
              Contact Admin Support
            </Link>
          </div>
        </div>
      )}

      {isInfoRequired && (
        <div className="flex items-start gap-3 rounded-2xl border border-warning/40 bg-warning/10 p-5 text-sm">
          <AlertCircle className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden="true" />
          <div>
            <p className="font-semibold">Additional Information Requested by Administrator</p>
            <p className="mt-1 text-muted-foreground">
              {app?.reviewerNotes || 'Please review your verification details below, update any missing credentials, and resubmit for review.'}
            </p>
          </div>
        </div>
      )}

      {isRejected && !editingSubmitted && (
        <div className="flex flex-col gap-4 rounded-2xl border border-destructive/30 bg-destructive/10 p-6">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 size-6 shrink-0 text-destructive" aria-hidden="true" />
            <div>
              <h2 className="text-lg font-bold">Application Not Approved</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {app?.reviewerNotes || 'Your application was not approved in its current form. Review the feedback and update your verification details to reapply.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button type="button" onClick={() => setEditingSubmitted(true)}>
              Revise & Reapply
            </Button>
          </div>
        </div>
      )}

      {err && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{err}</span>
        </div>
      )}
      {msg && (
        <div role="status" className="flex items-start gap-2 rounded-xl border border-success/30 bg-success/10 p-4 text-sm text-success">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}
      {syncWarning && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-900 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" />
            <span>{syncWarning}</span>
          </div>
          <Button type="button" variant="outline" size="sm" disabled={retryingSync} onClick={retryCloudSync}>
            {retryingSync ? 'Syncing...' : 'Retry Cloud Sync'}
          </Button>
        </div>
      )}

      {showForm && (
        <div className="flex flex-col gap-5 rounded-2xl border bg-card p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium">
                Full legal name <span className="text-destructive">*</span>
              </label>
              <input
                value={fullLegalName}
                onChange={(e) => {
                  setFullLegalName(e.target.value)
                  clearFieldError('fullLegalName')
                }}
                className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
              />
              {fieldErrors.fullLegalName && <p className="text-xs text-destructive">{fieldErrors.fullLegalName}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium">
                Email <span className="text-destructive">*</span>
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value)
                  clearFieldError('email')
                }}
                className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
              />
              {fieldErrors.email && <p className="text-xs text-destructive">{fieldErrors.email}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium">
                Phone number <span className="text-destructive">*</span>
              </label>
              <input
                type="tel"
                placeholder="+254712345678"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value)
                  clearFieldError('phone')
                }}
                className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
              />
              {fieldErrors.phone && <p className="text-xs text-destructive">{fieldErrors.phone}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium">
                National ID / Passport number <span className="text-destructive">*</span>
              </label>
              <input
                value={idNumber}
                onChange={(e) => {
                  setIdNumber(e.target.value)
                  clearFieldError('idNumber')
                }}
                placeholder="e.g. 32456789 or AK123456"
                className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
              />
              {fieldErrors.idNumber && <p className="text-xs text-destructive">{fieldErrors.idNumber}</p>}
            </div>
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <label className="text-sm font-medium">
                Residential address <span className="text-destructive">*</span>
              </label>
              <input
                value={residentialAddress}
                onChange={(e) => {
                  setResidentialAddress(e.target.value)
                  clearFieldError('residentialAddress')
                }}
                placeholder="City, estate/street, county"
                className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
              />
              {fieldErrors.residentialAddress && (
                <p className="text-xs text-destructive">{fieldErrors.residentialAddress}</p>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium">Teaching category</label>
              <select
                value={teachingType}
                onChange={(e) => setTeachingType(e.target.value as TutorApplication['teachingType'])}
                className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
              >
                {['Academic School', 'University / Tertiary', 'Coding / Skills', 'Languages'].map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium">Years of teaching experience</label>
              <input
                type="number"
                min={0}
                max={60}
                value={experienceYears}
                onChange={(e) => {
                  setExperienceYears(Number(e.target.value))
                  clearFieldError('experienceYears')
                }}
                className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
              />
              {fieldErrors.experienceYears && (
                <p className="text-xs text-destructive">{fieldErrors.experienceYears}</p>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium">TSC Number (if applicable)</label>
              <input
                value={tscNumber}
                onChange={(e) => {
                  setTscNumber(e.target.value)
                  clearFieldError('tscNumber')
                }}
                placeholder="Optional"
                className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
              />
              {fieldErrors.tscNumber && <p className="text-xs text-destructive">{fieldErrors.tscNumber}</p>}
            </div>
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input
                type="checkbox"
                checked={teachesMinors}
                onChange={(e) => setTeachesMinors(e.target.checked)}
                className="size-4 accent-[var(--brand-royal)]"
              />
              I plan to teach learners under 18 (Safeguarding check required)
            </label>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium">
              Academic qualifications & institutions <span className="text-destructive">*</span>
            </label>
            <textarea
              rows={3}
              value={qualificationsSummary}
              onChange={(e) => {
                setQualificationsSummary(e.target.value)
                clearFieldError('qualificationsSummary')
              }}
              placeholder="e.g. B.Ed Mathematics & Physics, University of Nairobi (2018)"
              className="rounded-lg border border-input bg-background p-3 text-sm"
            />
            {fieldErrors.qualificationsSummary && (
              <p className="text-xs text-destructive">{fieldErrors.qualificationsSummary}</p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium">
              Professional referees <span className="text-destructive">*</span>
            </label>
            <textarea
              rows={2}
              value={referencesSummary}
              onChange={(e) => {
                setReferencesSummary(e.target.value)
                clearFieldError('referencesSummary')
              }}
              placeholder="Name, institution, role, and contact phone/email"
              className="rounded-lg border border-input bg-background p-3 text-sm"
            />
            {fieldErrors.referencesSummary && (
              <p className="text-xs text-destructive">{fieldErrors.referencesSummary}</p>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="mb-2 text-sm font-medium">
                Subjects <span className="text-destructive">*</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {SUBJECTS_LIST.map((s) => (
                  <label key={s} className="flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs">
                    <input type="checkbox" checked={subjects.includes(s)} onChange={() => toggleSubject(s)} />
                    {s}
                  </label>
                ))}
              </div>
              {fieldErrors.subjects && <p className="mt-1 text-xs text-destructive">{fieldErrors.subjects}</p>}
            </div>
            <div>
              <p className="mb-2 text-sm font-medium">
                Education Levels <span className="text-destructive">*</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {LEVELS_LIST.map((l) => (
                  <label key={l} className="flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs">
                    <input type="checkbox" checked={levels.includes(l)} onChange={() => toggleLevel(l)} />
                    {l}
                  </label>
                ))}
              </div>
              {fieldErrors.levels && <p className="mt-1 text-xs text-destructive">{fieldErrors.levels}</p>}
            </div>
          </div>

          <div className="rounded-xl border bg-muted/30 p-4">
            <p className="text-sm font-semibold">
              Private Verification Documents (Never publicly visible) <span className="text-destructive">*</span>
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Select the document type and upload a PDF, image, or Word file (max 15 MB per file).
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <select
                value={docKind}
                onChange={(e) => setDocKind(e.target.value as TutorApplication['documents'][number]['kind'])}
                className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="national_id">National ID</option>
                <option value="passport">Passport</option>
                <option value="certificate">Academic Certificate</option>
                <option value="transcript">Transcript</option>
                <option value="cv">CV / Resume</option>
                <option value="tsc">TSC Certificate</option>
                <option value="good_conduct">Certificate of Good Conduct</option>
              </select>
              <input
                type="file"
                multiple
                accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx"
                onChange={(e) => {
                  handleFileSelection(e.target.files)
                  e.target.value = ''
                }}
                className="h-9 flex-1 rounded-lg border border-input bg-background px-2 py-1 text-xs file:mr-2 file:rounded file:border-0 file:bg-primary/10 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-primary"
              />
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <input
                value={docFileName}
                onChange={(e) => setDocFileName(e.target.value)}
                placeholder="Or attach a file reference name (e.g. national-id.pdf)"
                className="h-9 flex-1 rounded-lg border border-input bg-background px-3 text-sm"
              />
              <Button type="button" variant="outline" size="sm" onClick={queueDocument}>
                Attach Filename
              </Button>
            </div>
            {fieldErrors.documents && <p className="mt-2 text-xs text-destructive">{fieldErrors.documents}</p>}
            {queuedDocs.length > 0 && (
              <ul className="mt-3 flex flex-col gap-1.5 text-xs">
                {queuedDocs.map((d) => (
                  <li key={d.id} className="flex items-center justify-between rounded-md border bg-background px-3 py-1.5 text-brand-royal">
                    <span>
                      Ready to upload: <strong className="capitalize">{d.kind.replace('_', ' ')}</strong> — {d.fileName} (
                      {Math.max(1, Math.round(d.sizeBytes / 1024))} KB)
                    </span>
                    <button
                      type="button"
                      onClick={() => removeQueuedDoc(d.id)}
                      aria-label={`Remove ${d.fileName}`}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-wrap gap-3">
            <Button type="button" variant="outline" disabled={busy} className="gap-2" onClick={() => submitApplication(false)}>
              {busy && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              Save Draft
            </Button>
            <Button type="button" disabled={busy} className="gap-2" onClick={() => submitApplication(true)}>
              {busy && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              {busy ? 'Uploading & Submitting...' : 'Submit Application'}
            </Button>
            {editingSubmitted && (
              <Button type="button" variant="ghost" disabled={busy} onClick={() => setEditingSubmitted(false)}>
                Cancel Editing
              </Button>
            )}
          </div>
        </div>
      )}

      {app && app.documents.length > 0 && (
        <div className="rounded-xl border bg-card p-5">
          <h2 className="font-semibold">Uploaded Confidential Documents</h2>
          <ul className="mt-3 flex flex-col gap-2">
            {app.documents.map((docItem) => (
              <li key={docItem.id} className="flex items-center justify-between rounded-lg border p-3 text-sm">
                <div className="flex items-center gap-2">
                  <Lock className="size-4 text-muted-foreground" />
                  <span className="capitalize">{docItem.kind.replace('_', ' ')}</span>
                  <span className="font-mono text-xs text-muted-foreground">{docItem.fileName}</span>
                </div>
                {docTokensState[docItem.id] && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setViewingDoc({ token: docTokensState[docItem.id], title: docItem.fileName })}
                  >
                    View Private File
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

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

export function TutorProfileEditorClient({ profile }: { profile: TutorProfile }) {
  const router = useRouter()
  const { scheduleSyncToFirestore } = useFirebase()
  const [title, setTitle] = useState(profile.title)
  const [bio, setBio] = useState(profile.bio)
  const [methodology, setMethodology] = useState(profile.methodology)
  const [qualificationsText, setQualificationsText] = useState(profile.qualifications.join(', '))
  const [subjectsText, setSubjectsText] = useState(profile.subjects.join(', '))
  const [levels, setLevels] = useState<EducationLevel[]>(profile.levels)
  const [availability, setAvailability] = useState(profile.availability)
  const [introVideoUrl, setIntroVideoUrl] = useState(profile.introVideoUrl || '')
  const [msg, setMsg] = useState('')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setMsg('')
    const res = await fetch('/api/tutor/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        bio,
        methodology,
        qualifications: qualificationsText.split(',').map((s) => s.trim()).filter(Boolean),
        subjects: subjectsText.split(',').map((s) => s.trim()).filter(Boolean),
        levels,
        availability,
        introVideoUrl,
      }),
    })
    const data = await res.json()
    setMsg(res.ok ? 'Public tutor profile updated.' : data.error || 'Update failed.')
    if (res.ok) {
      scheduleSyncToFirestore()
      router.refresh()
    }
  }

  return (
    <form onSubmit={save} className="flex max-w-2xl flex-col gap-4 rounded-2xl border bg-card p-6">
      <div className="flex flex-col gap-1.5">
        <label className="text-sm font-medium">Public headline</label>
        <input required value={title} onChange={(e) => setTitle(e.target.value)} className="h-10 rounded-lg border border-input bg-background px-3 text-sm" />
      </div>
      <div className="flex flex-col gap-1.5">
        <label className="text-sm font-medium">Biography</label>
        <textarea required rows={4} value={bio} onChange={(e) => setBio(e.target.value)} className="rounded-lg border border-input bg-background p-3 text-sm" />
      </div>
      <div className="flex flex-col gap-1.5">
        <label className="text-sm font-medium">Teaching methodology</label>
        <textarea required rows={3} value={methodology} onChange={(e) => setMethodology(e.target.value)} className="rounded-lg border border-input bg-background p-3 text-sm" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium">Qualifications (comma separated)</label>
          <input value={qualificationsText} onChange={(e) => setQualificationsText(e.target.value)} className="h-10 rounded-lg border border-input bg-background px-3 text-sm" />
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium">Subjects (comma separated)</label>
          <input value={subjectsText} onChange={(e) => setSubjectsText(e.target.value)} className="h-10 rounded-lg border border-input bg-background px-3 text-sm" />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium">Availability</label>
          <select
            value={availability}
            onChange={(e) => setAvailability(e.target.value as TutorProfile['availability'])}
            className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
          >
            {['Weekdays', 'Weekends', 'Evenings', 'Flexible'].map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium">Intro Video URL (optional)</label>
          <input type="url" value={introVideoUrl} onChange={(e) => setIntroVideoUrl(e.target.value)} placeholder="https://..." className="h-10 rounded-lg border border-input bg-background px-3 text-sm" />
        </div>
      </div>
      <div>
        <p className="mb-1.5 text-sm font-medium">Levels taught</p>
        <div className="flex flex-wrap gap-2">
          {LEVELS_LIST.map((l) => (
            <label key={l} className="flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs">
              <input
                type="checkbox"
                checked={levels.includes(l)}
                onChange={() => setLevels((prev) => (prev.includes(l) ? prev.filter((x) => x !== l) : [...prev, l]))}
              />
              {l}
            </label>
          ))}
        </div>
      </div>
      {msg && <p className="text-sm font-medium text-brand-royal">{msg}</p>}
      <div className="flex items-center gap-4">
        <Button type="submit">Save Public Profile</Button>
        <Link href={`/tutors/${profile.slug}`} className="text-sm font-medium text-brand-royal hover:underline">
          View Public Profile
        </Link>
      </div>
    </form>
  )
}

export function TutorCourseCreatorClient({
  hasActiveAgreement,
  isVerified,
}: {
  hasActiveAgreement: boolean
  isVerified: boolean
}) {
  const router = useRouter()
  const { syncNowToFirestore } = useFirebase()
  const [title, setTitle] = useState('')
  const [subject, setSubject] = useState('Mathematics')
  const [level, setLevel] = useState<EducationLevel>('Senior School')
  const [summary, setSummary] = useState('')
  const [methodology, setMethodology] = useState('Structured live walkthroughs, worked past-paper clinics and weekly rubric-marked assignments.')
  const [objectivesText, setObjectivesText] = useState('Master core syllabus concepts\nSolve exam-style structured problems accurately')
  const [assessmentApproach, setAssessmentApproach] = useState('Weekly objective quizzes plus tutor-marked structured papers.')
  const [liveClassesPerWeek, setLiveClassesPerWeek] = useState(2)
  const [moduleTitle, setModuleTitle] = useState('Module 1: Core Foundations')
  const [lessonsText, setLessonsText] = useState('Lesson 1: Diagnostic Overview & Key Principles\nLesson 2: Guided Problem Solving')
  const [monthlyKes, setMonthlyKes] = useState(2500)
  const [termKes, setTermKes] = useState(6500)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  async function submitCourse(submitForReview: boolean) {
    setErr('')
    setBusy(true)
    try {
      const res = await fetch('/api/tutor/courses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          subject,
          level,
          summary,
          methodology,
          objectives: objectivesText.split('\n').map((s) => s.trim()).filter(Boolean),
          assessmentApproach,
          liveClassesPerWeek: Number(liveClassesPerWeek),
          modules: [
            {
              title: moduleTitle,
              lessons: lessonsText
                .split('\n')
                .map((s) => s.trim())
                .filter(Boolean)
                .map((lTitle, idx) => ({ title: lTitle, isPreview: idx === 0, durationMinutes: 35 })),
            },
          ],
          plans: [
            { label: 'Monthly', durationDays: 30, priceKes: Number(monthlyKes) },
            { label: 'Term (3 Months)', durationDays: 90, priceKes: Number(termKes) },
          ],
          submitForReview,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setErr(data.error || 'Could not create course.')
        return
      }
      await syncNowToFirestore().catch(() => {})
      router.push('/tutor/courses')
      router.refresh()
    } catch {
      setErr('Network error while creating course. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex max-w-3xl flex-col gap-5">
      {(!isVerified || !hasActiveAgreement) && (
        <div className="flex items-start gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-warning" />
          <div>
            <p className="font-semibold">Publication gate active</p>
            <p className="text-muted-foreground">
              {!isVerified
                ? 'Your tutor verification application must be approved before creating courses.'
                : 'You must accept an active revenue-sharing commission agreement on the Earnings & Agreement page before submitting a paid course for publication.'}
            </p>
          </div>
        </div>
      )}

      {err && <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{err}</div>}

      <div className="flex flex-col gap-4 rounded-2xl border bg-card p-6">
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium">Course title</label>
          <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. KCSE Mathematics Intensive Revision" className="h-10 rounded-lg border border-input bg-background px-3 text-sm" />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium">Subject</label>
            <select value={subject} onChange={(e) => setSubject(e.target.value)} className="h-10 rounded-lg border border-input bg-background px-3 text-sm">
              {SUBJECTS_LIST.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium">Education level</label>
            <select value={level} onChange={(e) => setLevel(e.target.value as EducationLevel)} className="h-10 rounded-lg border border-input bg-background px-3 text-sm">
              {LEVELS_LIST.map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium">Live classes / week</label>
            <input type="number" min={0} max={14} value={liveClassesPerWeek} onChange={(e) => setLiveClassesPerWeek(Number(e.target.value))} className="h-10 rounded-lg border border-input bg-background px-3 text-sm" />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium">Course summary</label>
          <textarea rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} className="rounded-lg border border-input bg-background p-3 text-sm" />
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium">Learning objectives (one per line)</label>
          <textarea rows={3} value={objectivesText} onChange={(e) => setObjectivesText(e.target.value)} className="rounded-lg border border-input bg-background p-3 text-sm" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium">First module title</label>
            <input value={moduleTitle} onChange={(e) => setModuleTitle(e.target.value)} className="h-10 rounded-lg border border-input bg-background px-3 text-sm" />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium">Assessment approach</label>
            <input value={assessmentApproach} onChange={(e) => setAssessmentApproach(e.target.value)} className="h-10 rounded-lg border border-input bg-background px-3 text-sm" />
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium">Lessons in first module (one per line)</label>
          <textarea rows={3} value={lessonsText} onChange={(e) => setLessonsText(e.target.value)} className="rounded-lg border border-input bg-background p-3 text-sm" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium">Monthly Subscription (KES)</label>
            <input type="number" min={100} value={monthlyKes} onChange={(e) => setMonthlyKes(Number(e.target.value))} className="h-10 rounded-lg border border-input bg-background px-3 text-sm" />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium">Term 3-Month Subscription (KES)</label>
            <input type="number" min={100} value={termKes} onChange={(e) => setTermKes(Number(e.target.value))} className="h-10 rounded-lg border border-input bg-background px-3 text-sm" />
          </div>
        </div>

        <div className="flex flex-wrap gap-3 pt-2">
          <Button type="button" variant="outline" disabled={busy || !isVerified} onClick={() => submitCourse(false)}>
            Save as Draft
          </Button>
          <Button type="button" disabled={busy || !isVerified || !hasActiveAgreement} onClick={() => submitCourse(true)}>
            {busy ? 'Submitting...' : 'Submit for Admin Publication'}
          </Button>
        </div>
      </div>
    </div>
  )
}

export function TutorClassesClient({
  courses,
  classes: initialClasses,
  enrolledStudentsByCourse = {},
  hasAcceptedAgreement = true,
}: {
  courses: Course[]
  classes: LiveClass[]
  enrolledStudentsByCourse?: Record<
    string,
    { studentId: string; studentName: string; email: string }[]
  >
  hasAcceptedAgreement?: boolean
}) {
  const router = useRouter()
  const { scheduleSyncToFirestore, syncNowToFirestore } = useFirebase()
  const [classes, setClasses] = useState<LiveClass[]>(initialClasses)
  const [courseId, setCourseId] = useState(courses[0]?.id || '')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const tomorrow = new Date(Date.now() + 86_400_000)
  const [classDate, setClassDate] = useState(tomorrow.toISOString().slice(0, 10))
  const [startTime, setStartTime] = useState('10:00')
  const [durationMinutes, setDurationMinutes] = useState(60)
  const [inviteAllEnrolled, setInviteAllEnrolled] = useState(true)
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([])
  const [statusTab, setStatusTab] = useState<'upcoming' | 'live' | 'completed' | 'cancelled' | 'all'>('upcoming')
  const [activeClass, setActiveClass] = useState<{
    id: string
    title: string
    courseTitle: string
    action: 'start' | 'join'
  } | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [msg, setMsg] = useState('')
  const [errMsg, setErrMsg] = useState('')

  useEffect(() => {
    setClasses(initialClasses)
  }, [initialClasses])

  useEffect(() => {
    if (!courseId && courses[0]?.id) {
      setCourseId(courses[0].id)
    }
  }, [courseId, courses])

  const courseStudents = enrolledStudentsByCourse[courseId] || []

  function computeStartIso(): string | null {
    if (!classDate || !startTime) return null
    const parsed = new Date(`${classDate}T${startTime}`)
    return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : null
  }

  const candidateStartIso = computeStartIso()
  const overlappingClass = candidateStartIso
    ? classes.find((existing) => {
        if (existing.status === 'cancelled' || existing.status === 'completed') return false
        const candStart = new Date(candidateStartIso).getTime()
        const candEnd = candStart + Number(durationMinutes || 60) * 60_000
        const exStart = new Date(existing.scheduledStart).getTime()
        const exEnd = existing.scheduledEnd
          ? new Date(existing.scheduledEnd).getTime()
          : exStart + Number(existing.durationMinutes || 60) * 60_000
        return candStart < exEnd && candEnd > exStart
      })
    : undefined

  function toggleStudent(studentId: string) {
    setSelectedStudentIds((prev) =>
      prev.includes(studentId) ? prev.filter((id) => id !== studentId) : [...prev, studentId],
    )
  }

  async function schedule(e: React.FormEvent) {
    e.preventDefault()
    if (submitting) return
    setMsg('')
    setErrMsg('')

    const startIso = computeStartIso()
    if (!startIso) {
      setErrMsg('Please choose a valid class date and start time.')
      return
    }
    if (!inviteAllEnrolled && courseStudents.length > 0 && selectedStudentIds.length === 0) {
      setErrMsg('Select at least one enrolled student or choose "All actively enrolled students".')
      return
    }

    setSubmitting(true)
    try {
      const idToken = await auth.currentUser?.getIdToken().catch(() => null)
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (idToken) headers.Authorization = `Bearer ${idToken}`

      const res = await fetch('/api/classes', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'schedule',
          courseId,
          title,
          description,
          scheduledStart: startIso,
          durationMinutes: Number(durationMinutes),
          ...(!inviteAllEnrolled && selectedStudentIds.length > 0
            ? { authorizedStudentIds: selectedStudentIds }
            : {}),
        }),
      })
      const data = await res.json()
      if (res.ok) {
        setClasses((prev) => [data.liveClass, ...prev])
        setTitle('')
        setDescription('')
        setSelectedStudentIds([])
        setInviteAllEnrolled(true)
        setStatusTab('upcoming')
        setMsg('Live class and Daily.co room created. Enrolled students have been notified.')
        await syncNowToFirestore().catch(() => {})
        scheduleSyncToFirestore()
        router.refresh()
      } else {
        setErrMsg(data.error || 'Could not schedule class.')
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to schedule live class.')
    } finally {
      setSubmitting(false)
    }
  }

  async function updateStatus(classId: string, status: LiveClass['status']) {
    setErrMsg('')
    const idToken = await auth.currentUser?.getIdToken().catch(() => null)
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (idToken) headers.Authorization = `Bearer ${idToken}`

    const res = await fetch('/api/classes', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'status',
        classId,
        status,
        recordingPath: status === 'completed' ? `recordings/${classId}.mp4` : undefined,
      }),
    })
    const data = await res.json()
    if (res.ok && data.liveClass) {
      setClasses((prev) => prev.map((c) => (c.id === classId ? data.liveClass : c)))
      await syncNowToFirestore().catch(() => {})
      router.refresh()
    } else if (data.error) {
      setErrMsg(data.error)
    }
  }

  const upcomingCount = classes.filter((c) => c.status === 'scheduled' || c.status === 'postponed').length
  const liveClasses = classes.filter((c) => c.status === 'live')
  const liveCount = liveClasses.length
  const completedCount = classes.filter((c) => c.status === 'completed').length
  const cancelledCount = classes.filter((c) => c.status === 'cancelled').length

  const filteredClasses = classes.filter((c) => {
    if (statusTab === 'upcoming') return c.status === 'scheduled' || c.status === 'postponed'
    if (statusTab === 'live') return c.status === 'live'
    if (statusTab === 'completed') return c.status === 'completed'
    if (statusTab === 'cancelled') return c.status === 'cancelled'
    return true
  })

  return (
    <div className="flex flex-col gap-4">
      {!hasAcceptedAgreement && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs">
          <Lock className="size-4 text-warning" />
          <span>
            Accept your active Platform Payment Agreement before clicking <strong>Start Class</strong> to open live Daily.co video sessions.
          </span>
        </div>
      )}

      {liveCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm">
          <div className="flex items-center gap-2">
            <span className="inline-block size-2.5 animate-pulse rounded-full bg-emerald-500" />
            <div>
              <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                Active Live Classroom: {liveClasses[0].title}
              </p>
              <p className="text-xs text-muted-foreground">
                Room <span className="font-mono">{liveClasses[0].roomName}</span> · {liveClasses[0].attendees.length} participant(s) joined
              </p>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() =>
              setActiveClass({
                id: liveClasses[0].id,
                title: liveClasses[0].title,
                courseTitle: courses.find((c) => c.id === liveClasses[0].courseId)?.title || liveClasses[0].courseId,
                action: 'join',
              })
            }
          >
            <Video className="size-4" />
            Join Class
          </Button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <form onSubmit={schedule} className="flex flex-col gap-3 rounded-xl border bg-card p-5 lg:col-span-1">
          <h2 className="font-semibold">Schedule a Class</h2>
          <div className="flex flex-col gap-1">
            <label htmlFor="live-course" className="text-xs font-medium text-muted-foreground">
              Course
            </label>
            <select
              id="live-course"
              value={courseId}
              onChange={(e) => {
                setCourseId(e.target.value)
                setSelectedStudentIds([])
              }}
              className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>{c.title}</option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="live-title" className="text-xs font-medium text-muted-foreground">
              Class title
            </label>
            <input
              id="live-title"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Calculus Problem Solving Clinic"
              className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="live-description" className="text-xs font-medium text-muted-foreground">
              Description / Agenda
            </label>
            <textarea
              id="live-description"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Topics covered and student preparation..."
              className="rounded-lg border border-input bg-background p-2.5 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <label htmlFor="live-date" className="text-xs font-medium text-muted-foreground">
                Date
              </label>
              <input
                id="live-date"
                type="date"
                required
                value={classDate}
                onChange={(e) => setClassDate(e.target.value)}
                className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="live-time" className="text-xs font-medium text-muted-foreground">
                Start time
              </label>
              <input
                id="live-time"
                type="time"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="live-duration" className="text-xs font-medium text-muted-foreground">
              Duration (minutes)
            </label>
            <input
              id="live-duration"
              type="number"
              min={10}
              max={300}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value))}
              className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
            />
          </div>

          <div className="flex flex-col gap-2 rounded-lg border bg-muted/20 p-3">
            <p className="text-xs font-medium">Authorized Enrolled Students ({courseStudents.length})</p>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={inviteAllEnrolled}
                onChange={(e) => setInviteAllEnrolled(e.target.checked)}
                className="size-3.5 accent-[var(--brand-royal)]"
              />
              All actively enrolled students in this course
            </label>
            {!inviteAllEnrolled && (
              <div className="mt-1 flex max-h-32 flex-col gap-1.5 overflow-y-auto border-t pt-2">
                {courseStudents.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No active student enrollments for this course yet.</p>
                ) : (
                  courseStudents.map((stu) => (
                    <label key={stu.studentId} className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={selectedStudentIds.includes(stu.studentId)}
                        onChange={() => toggleStudent(stu.studentId)}
                        className="size-3.5 accent-[var(--brand-royal)]"
                      />
                      <span className="truncate">{stu.studentName}{stu.email ? ` (${stu.email})` : ''}</span>
                    </label>
                  ))
                )}
              </div>
            )}
          </div>

          {overlappingClass && (
            <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-200">
              Time conflict with &ldquo;{overlappingClass.title}&rdquo;. Choose another slot to schedule.
            </p>
          )}

          {errMsg && (
            <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-2.5 text-xs text-destructive">
              {errMsg}
            </p>
          )}
          {msg && (
            <p role="status" className="rounded-lg border border-brand-royal/30 bg-brand-royal/10 p-2.5 text-xs text-brand-royal">
              {msg}
            </p>
          )}
          <Button type="submit" disabled={!courses.length || submitting || Boolean(overlappingClass)}>
            {submitting ? 'Provisioning Daily.co Room...' : 'Schedule a Class'}
          </Button>
        </form>

        <div className="flex flex-col gap-4 lg:col-span-2">
          <div className="flex flex-wrap gap-2 border-b pb-3">
            {(
              [
                { id: 'upcoming', label: `Upcoming Classes (${upcomingCount})` },
                { id: 'live', label: `Live Now (${liveCount})` },
                { id: 'completed', label: `Completed Classes (${completedCount})` },
                { id: 'cancelled', label: `Cancelled Classes (${cancelledCount})` },
                { id: 'all', label: `All (${classes.length})` },
              ] as const
            ).map((tab) => (
              <Button
                key={tab.id}
                type="button"
                size="sm"
                variant={statusTab === tab.id ? 'default' : 'outline'}
                onClick={() => setStatusTab(tab.id)}
              >
                {tab.label}
              </Button>
            ))}
          </div>

          {filteredClasses.length === 0 ? (
            <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
              No classes in this view. Schedule a new live class or switch tabs above.
            </div>
          ) : (
            filteredClasses.map((cls) => {
              const courseName = courses.find((c) => c.id === cls.courseId)?.title || cls.courseId
              const isLive = cls.status === 'live'
              const canStart = cls.status === 'scheduled' || cls.status === 'postponed'
              return (
                <div key={cls.id} className="rounded-xl border bg-card p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span>{courseName}</span>
                        <span>·</span>
                        <span
                          className={`rounded px-2 py-0.5 font-semibold capitalize ${
                            isLive
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : cls.status === 'cancelled'
                                ? 'bg-destructive/10 text-destructive'
                                : 'bg-muted text-foreground'
                          }`}
                        >
                          {isLive ? 'Live Now' : cls.status}
                        </span>
                        <span>·</span>
                        <span>{formatDateTime(cls.scheduledStart)} ({cls.durationMinutes} min)</span>
                      </div>
                      <h3 className="mt-1 font-semibold">{cls.title}</h3>
                      {cls.description && (
                        <p className="mt-1 text-xs text-muted-foreground">{cls.description}</p>
                      )}
                      <p className="mt-1.5 text-xs text-muted-foreground">
                        Room: <span className="font-mono">{cls.roomName}</span> ·{' '}
                        {cls.authorizedStudentIds?.length
                          ? `${cls.authorizedStudentIds.length} invited student(s)`
                          : 'All enrolled students'}{' '}
                        · Attendees: {cls.attendees.length}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {canStart && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() =>
                            setActiveClass({
                              id: cls.id,
                              title: cls.title,
                              courseTitle: courseName,
                              action: 'start',
                            })
                          }
                        >
                          <Video className="size-4" />
                          Start Class
                        </Button>
                      )}
                      {isLive && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() =>
                            setActiveClass({
                              id: cls.id,
                              title: cls.title,
                              courseTitle: courseName,
                              action: 'join',
                            })
                          }
                        >
                          <Video className="size-4" />
                          Join Class
                        </Button>
                      )}
                      {(cls.status === 'scheduled' || cls.status === 'live' || cls.status === 'postponed') && (
                        <Button type="button" size="sm" variant="outline" onClick={() => updateStatus(cls.id, 'completed')}>
                          Complete
                        </Button>
                      )}
                      {(cls.status === 'scheduled' || cls.status === 'postponed') && (
                        <Button type="button" size="sm" variant="ghost" onClick={() => updateStatus(cls.id, 'cancelled')}>
                          Cancel
                        </Button>
                      )}
                    </div>
                  </div>
                  {cls.attendees.length > 0 && (
                    <div className="mt-3 border-t pt-2 text-xs text-muted-foreground">
                      Attendance: {cls.attendees.map((a) => `${a.studentName} (${a.status})`).join(', ')}
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      </div>

      {activeClass && (
        <LiveClassroomModal
          key={`${activeClass.id}-${activeClass.action}`}
          classId={activeClass.id}
          classTitle={activeClass.title}
          courseTitle={activeClass.courseTitle}
          action={activeClass.action}
          onStatusUpdated={(updated) =>
            setClasses((prev) => prev.map((c) => (c.id === updated.id ? updated : c)))
          }
          onClose={() => setActiveClass(null)}
        />
      )}
    </div>
  )
}

export function TutorContentClient({
  courses,
  resources: initialResources,
  tokens,
}: {
  courses: Course[]
  resources: CourseResource[]
  tokens: Record<string, string>
}) {
  const router = useRouter()
  const { scheduleSyncToFirestore } = useFirebase()
  const [resources, setResources] = useState(initialResources)
  const [courseId, setCourseId] = useState(courses[0]?.id || '')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [kind, setKind] = useState<ResourceKind>('pdf')
  const [fileName, setFileName] = useState('lesson-notes.pdf')
  const [contentPreviewText, setContentPreviewText] = useState('')
  const [isPreview, setIsPreview] = useState(false)
  const [activeDoc, setActiveDoc] = useState<{ token: string; title: string } | null>(null)
  const [msg, setMsg] = useState('')

  async function addMaterial(e: React.FormEvent) {
    e.preventDefault()
    setMsg('')
    const res = await fetch('/api/tutor/resources', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        courseId,
        title,
        description,
        kind,
        fileName,
        mimeType: kind === 'video' ? 'video/mp4' : 'application/pdf',
        sizeBytes: 512000,
        contentPreviewText: contentPreviewText || `${title} — ${description}`,
        isPublished: true,
        isPreview,
      }),
    })
    const data = await res.json()
    if (res.ok) {
      setResources((prev) => [data.resource, ...prev])
      setTitle('')
      setDescription('')
      setContentPreviewText('')
      setMsg('Resource uploaded & protected.')
      scheduleSyncToFirestore()
      router.refresh()
    } else {
      setMsg(data.error || 'Upload failed.')
    }
  }

  async function toggle(resourceId: string, field: 'isPublished' | 'isPreview', val: boolean) {
    const res = await fetch('/api/tutor/resources', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resourceId, [field]: val }),
    })
    const data = await res.json()
    if (res.ok) {
      setResources((prev) => prev.map((r) => (r.id === resourceId ? data.resource : r)))
      scheduleSyncToFirestore()
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <form onSubmit={addMaterial} className="flex flex-col gap-3 rounded-xl border bg-card p-5 lg:col-span-1">
        <h2 className="font-semibold">Upload Course Material / Video</h2>
        <select value={courseId} onChange={(e) => setCourseId(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-3 text-sm">
          {courses.map((c) => (
            <option key={c.id} value={c.id}>{c.title}</option>
          ))}
        </select>
        <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Material title" className="h-9 rounded-lg border border-input bg-background px-3 text-sm" />
        <select value={kind} onChange={(e) => setKind(e.target.value as ResourceKind)} className="h-9 rounded-lg border border-input bg-background px-3 text-sm">
          {['pdf', 'document', 'presentation', 'worksheet', 'revision', 'image', 'video'].map((k) => (
            <option key={k} value={k}>{k.toUpperCase()}</option>
          ))}
        </select>
        <input required value={fileName} onChange={(e) => setFileName(e.target.value)} placeholder="Filename" className="h-9 rounded-lg border border-input bg-background px-3 text-sm" />
        <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Summary description" className="rounded-lg border border-input bg-background p-2.5 text-sm" />
        <textarea rows={4} value={contentPreviewText} onChange={(e) => setContentPreviewText(e.target.value)} placeholder="Lesson text / study notes / transcript for secure reader" className="rounded-lg border border-input bg-background p-2.5 text-sm" />
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={isPreview} onChange={(e) => setIsPreview(e.target.checked)} />
          Allow free preview before enrollment
        </label>
        {msg && <p className="text-xs text-brand-royal">{msg}</p>}
        <Button type="submit" disabled={!courses.length}>Upload Protected Resource</Button>
      </form>

      <div className="flex flex-col gap-3 lg:col-span-2">
        {resources.map((r) => {
          const courseName = courses.find((c) => c.id === r.courseId)?.title || r.courseId
          return (
            <div key={r.id} className="flex flex-col justify-between gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-center">
              <div>
                <p className="text-xs text-muted-foreground">{courseName} · {r.kind.toUpperCase()} · {r.fileName}</p>
                <p className="font-semibold">{r.title}</p>
                <p className="text-xs text-muted-foreground">{r.description}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => toggle(r.id, 'isPublished', !r.isPublished)}>
                  {r.isPublished ? 'Published' : 'Hidden'}
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => toggle(r.id, 'isPreview', !r.isPreview)}>
                  {r.isPreview ? 'Free Preview' : 'Enrolled Only'}
                </Button>
                {tokens[r.id] && (
                  <Button type="button" size="sm" onClick={() => setActiveDoc({ token: tokens[r.id], title: r.title })}>
                    Preview
                  </Button>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {activeDoc && (
        <SignedMaterialModal
          key={activeDoc.token}
          signedToken={activeDoc.token}
          title={activeDoc.title}
          onClose={() => setActiveDoc(null)}
        />
      )}
    </div>
  )
}

type DraftQuestion = {
  topic: string
  kind: QuestionKind
  difficulty: DifficultyLevel
  prompt: string
  options: { label: string; isCorrect: boolean }[]
  modelAnswer: string
  rubric: string
  explanation: string
  marks: number
  aiGenerated: boolean
  tutorApproved: boolean
}

export function TutorAssessmentsClient({
  courses,
  assessments: initialAssessments,
  aiConfigured,
}: {
  courses: Course[]
  assessments: Assessment[]
  aiConfigured: boolean
}) {
  const router = useRouter()
  const { scheduleSyncToFirestore } = useFirebase()
  const [assessments, setAssessments] = useState(initialAssessments)
  const [courseId, setCourseId] = useState(courses[0]?.id || '')
  const [title, setTitle] = useState('')
  const [topic, setTopic] = useState('')
  const [kind, setKind] = useState<Assessment['kind']>('mixed')
  const [instructions, setInstructions] = useState('Read each question carefully. Show all steps for structured answers.')
  const [passMark, setPassMark] = useState(5)
  const [isTimed, setIsTimed] = useState(true)
  const [timeLimitMinutes, setTimeLimitMinutes] = useState(30)

  const [aiNotes, setAiNotes] = useState('')
  const [aiDifficulty, setAiDifficulty] = useState<DifficultyLevel>('intermediate')
  const [aiCount, setAiCount] = useState(3)
  const [aiTypes, setAiTypes] = useState<('mcq' | 'short_answer' | 'essay')[]>(['mcq', 'short_answer'])
  const [aiLoading, setAiLoading] = useState(false)
  const [aiError, setAiError] = useState('')

  const [questions, setQuestions] = useState<DraftQuestion[]>([
    {
      topic: 'Core Concepts',
      kind: 'mcq',
      difficulty: 'intermediate',
      prompt: 'Which step should be verified first before solving a quadratic equation by factorization?',
      options: [
        { label: 'Write the equation in standard form ax^2 + bx + c = 0', isCorrect: true },
        { label: 'Divide both sides by x immediately', isCorrect: false },
        { label: 'Ignore the constant term c', isCorrect: false },
        { label: 'Assume x is always positive', isCorrect: false },
      ],
      modelAnswer: '',
      rubric: '',
      explanation: 'Standard form ensures both factors multiply cleanly to zero.',
      marks: 2,
      aiGenerated: false,
      tutorApproved: true,
    },
  ])
  const [saveMsg, setSaveMsg] = useState('')

  async function generateWithAi() {
    setAiError('')
    setAiLoading(true)
    try {
      const res = await fetch('/api/tutor/assessments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'generate_ai',
          courseId,
          topic: topic || 'Core Topic',
          sourceNotes: aiNotes || undefined,
          questionTypes: aiTypes.length ? aiTypes : ['mcq'],
          difficulty: aiDifficulty,
          count: Number(aiCount),
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setAiError(data.error || 'AI generation failed.')
        return
      }
      const mapped: DraftQuestion[] = (data.drafts || []).map((d: Omit<DraftQuestion, 'topic' | 'aiGenerated' | 'tutorApproved'>) => ({
        ...d,
        topic: topic || 'Generated Topic',
        aiGenerated: true,
        tutorApproved: false, // Mandatory human review before publication!
      }))
      setQuestions((prev) => [...prev, ...mapped])
    } finally {
      setAiLoading(false)
    }
  }

  function addManualQuestion() {
    setQuestions((prev) => [
      ...prev,
      {
        topic: topic || 'Course Topic',
        kind: 'short_answer',
        difficulty: 'intermediate',
        prompt: '',
        options: [],
        modelAnswer: '',
        rubric: 'Award full marks for accurate explanation and step-by-step reasoning.',
        explanation: '',
        marks: 4,
        aiGenerated: false,
        tutorApproved: true,
      },
    ])
  }

  async function createAssessmentSubmit(publishNow: boolean) {
    setSaveMsg('')
    const totalMarks = questions.reduce((s, q) => s + Number(q.marks), 0)
    const res = await fetch('/api/tutor/assessments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create_assessment',
        courseId,
        title,
        description: `${topic} assessment`,
        instructions,
        topic: topic || 'General',
        kind,
        totalMarks,
        passMark: Number(passMark),
        isTimed,
        timeLimitMinutes: isTimed ? Number(timeLimitMinutes) : undefined,
        maxAttempts: 2,
        isPublished: publishNow,
        questions,
      }),
    })
    const data = await res.json()
    if (!res.ok) {
      setSaveMsg(data.error || 'Unable to save assessment.')
      return
    }
    setAssessments((prev) => [data.assessment, ...prev])
    setTitle('')
    setSaveMsg(publishNow ? 'Assessment created & published to enrolled students!' : 'Assessment saved as draft.')
    scheduleSyncToFirestore()
    router.refresh()
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-4 rounded-xl border bg-card p-5 lg:col-span-2">
          <h2 className="font-semibold">Create New Assessment or Exam</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <select value={courseId} onChange={(e) => setCourseId(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-3 text-sm">
              {courses.map((c) => (
                <option key={c.id} value={c.id}>{c.title}</option>
              ))}
            </select>
            <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Assessment title" className="h-9 rounded-lg border border-input bg-background px-3 text-sm" />
            <input required value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Topic (e.g. Quadratic Equations)" className="h-9 rounded-lg border border-input bg-background px-3 text-sm" />
            <select value={kind} onChange={(e) => setKind(e.target.value as Assessment['kind'])} className="h-9 rounded-lg border border-input bg-background px-3 text-sm">
              {['mixed', 'mcq', 'true_false', 'short_answer', 'essay', 'assignment', 'file_submission'].map((k) => (
                <option key={k} value={k}>{k.replace('_', ' ').toUpperCase()}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={isTimed} onChange={(e) => setIsTimed(e.target.checked)} />
              Timed Exam
            </label>
            {isTimed && (
              <label className="flex items-center gap-2 text-xs">
                Minutes:
                <input type="number" min={5} value={timeLimitMinutes} onChange={(e) => setTimeLimitMinutes(Number(e.target.value))} className="h-8 w-20 rounded border px-2" />
              </label>
            )}
            <label className="flex items-center gap-2 text-xs">
              Pass mark:
              <input type="number" min={1} value={passMark} onChange={(e) => setPassMark(Number(e.target.value))} className="h-8 w-20 rounded border px-2" />
            </label>
          </div>

          <div className="flex flex-col gap-3 border-t pt-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Questions ({questions.length})</h3>
              <Button type="button" size="sm" variant="outline" onClick={addManualQuestion}>
                <Plus className="size-4" />
                Add Question
              </Button>
            </div>
            {questions.map((q, idx) => (
              <div key={idx} className="rounded-xl border bg-muted/20 p-4 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase text-brand-royal">
                    Q{idx + 1} · {q.kind} {q.aiGenerated ? '· AI Draft (Review Required)' : ''}
                  </span>
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1.5 text-xs font-medium">
                      <input
                        type="checkbox"
                        checked={q.tutorApproved}
                        onChange={(e) =>
                          setQuestions((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, tutorApproved: e.target.checked } : item)),
                          )
                        }
                      />
                      Tutor Approved
                    </label>
                    <button
                      type="button"
                      onClick={() => setQuestions((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-muted-foreground hover:text-destructive"
                      aria-label="Remove question"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={q.prompt}
                  onChange={(e) =>
                    setQuestions((prev) => prev.map((item, i) => (i === idx ? { ...item, prompt: e.target.value } : item)))
                  }
                  placeholder="Enter question prompt..."
                  className="mt-2 w-full rounded-lg border border-input bg-background p-2 text-sm"
                />
                {q.rubric && <p className="mt-1 text-xs text-muted-foreground">Rubric: {q.rubric}</p>}
              </div>
            ))}
          </div>

          {saveMsg && <p className="text-sm font-medium text-brand-royal">{saveMsg}</p>}
          <div className="flex flex-wrap gap-3">
            <Button type="button" variant="outline" onClick={() => createAssessmentSubmit(false)}>
              Save Draft
            </Button>
            <Button type="button" onClick={() => createAssessmentSubmit(true)}>
              Publish Assessment
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-4 rounded-xl border bg-card p-5">
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 text-brand-royal" />
            <h2 className="font-semibold">AI Question Generator</h2>
          </div>
          <p className="text-xs text-muted-foreground">
            {aiConfigured
              ? 'Powered by Gemini. Generated drafts always require tutor verification and approval before publication.'
              : 'GEMINI_API_KEY is not configured in environment secrets; configure it to generate AI question drafts.'}
          </p>
          <select value={aiDifficulty} onChange={(e) => setAiDifficulty(e.target.value as DifficultyLevel)} className="h-9 rounded-lg border border-input bg-background px-3 text-sm">
            <option value="beginner">Beginner</option>
            <option value="intermediate">Intermediate</option>
            <option value="advanced">Advanced</option>
          </select>
          <input type="number" min={1} max={10} value={aiCount} onChange={(e) => setAiCount(Number(e.target.value))} className="h-9 rounded-lg border border-input bg-background px-3 text-sm" />
          <div className="flex flex-wrap gap-2 text-xs">
            {(['mcq', 'short_answer', 'essay'] as const).map((t) => (
              <label key={t} className="flex items-center gap-1 rounded border px-2 py-1">
                <input
                  type="checkbox"
                  checked={aiTypes.includes(t)}
                  onChange={() => setAiTypes((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]))}
                />
                {t.replace('_', ' ')}
              </label>
            ))}
          </div>
          <textarea
            rows={4}
            value={aiNotes}
            onChange={(e) => setAiNotes(e.target.value)}
            placeholder="Paste optional lesson notes to ground AI question generation..."
            className="rounded-lg border border-input bg-background p-2.5 text-xs"
          />
          {aiError && <p className="text-xs text-destructive">{aiError}</p>}
          <Button type="button" variant="outline" disabled={aiLoading || !courses.length} onClick={generateWithAi}>
            {aiLoading ? 'Generating...' : 'Generate Draft Questions'}
          </Button>
        </div>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="font-semibold">Existing Assessments ({assessments.length})</h2>
        <div className="grid gap-3 md:grid-cols-2">
          {assessments.map((a) => (
            <div key={a.id} className="rounded-xl border bg-card p-4 text-sm">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>{courses.find((c) => c.id === a.courseId)?.title}</span>
                <span>{a.isPublished ? 'Published' : 'Draft'}</span>
              </div>
              <p className="mt-1 font-semibold">{a.title}</p>
              <p className="text-xs text-muted-foreground tabular-nums">
                {a.questionIds.length} questions · {a.totalMarks} marks · Pass {a.passMark}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

export function TutorQuestionBankClient({
  courses,
  questions: initialQuestions,
}: {
  courses: Course[]
  questions: Question[]
}) {
  const [questions, setQuestions] = useState(initialQuestions)
  const [topic, setTopic] = useState('')
  const [kind, setKind] = useState<QuestionKind>('mcq')
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('intermediate')
  const [prompt, setPrompt] = useState('')
  const [correctOpt, setCorrectOpt] = useState('')
  const [wrongOpt, setWrongOpt] = useState('')
  const [rubric, setRubric] = useState('')
  const [marks, setMarks] = useState(2)
  const [msg, setMsg] = useState('')

  async function addQuestion(e: React.FormEvent) {
    e.preventDefault()
    setMsg('')
    const options =
      kind === 'mcq' || kind === 'true_false'
        ? [
            { label: correctOpt || 'True', isCorrect: true },
            { label: wrongOpt || 'False', isCorrect: false },
          ]
        : []
    const res = await fetch('/api/tutor/assessments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'add_bank_question',
        courseId: courses[0]?.id,
        topic,
        kind,
        difficulty,
        prompt,
        options,
        rubric,
        marks: Number(marks),
      }),
    })
    const data = await res.json()
    if (res.ok) {
      setQuestions((prev) => [data.question, ...prev])
      setPrompt('')
      setCorrectOpt('')
      setWrongOpt('')
      setMsg('Saved to question bank.')
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <form onSubmit={addQuestion} className="flex flex-col gap-3 rounded-xl border bg-card p-5 lg:col-span-1">
        <h2 className="font-semibold">Add Question Bank Item</h2>
        <input required value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Topic" className="h-9 rounded-lg border border-input bg-background px-3 text-sm" />
        <div className="grid grid-cols-2 gap-2">
          <select value={kind} onChange={(e) => setKind(e.target.value as QuestionKind)} className="h-9 rounded-lg border border-input bg-background px-3 text-sm">
            {['mcq', 'true_false', 'short_answer', 'essay', 'application'].map((k) => (
              <option key={k} value={k}>{k}</option>
            ))}
          </select>
          <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)} className="h-9 rounded-lg border border-input bg-background px-3 text-sm">
            <option value="beginner">Beginner</option>
            <option value="intermediate">Intermediate</option>
            <option value="advanced">Advanced</option>
          </select>
        </div>
        <textarea required rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Question text..." className="rounded-lg border border-input bg-background p-2.5 text-sm" />
        {(kind === 'mcq' || kind === 'true_false') ? (
          <>
            <input value={correctOpt} onChange={(e) => setCorrectOpt(e.target.value)} placeholder="Correct answer option" className="h-9 rounded-lg border border-input bg-background px-3 text-sm" />
            <input value={wrongOpt} onChange={(e) => setWrongOpt(e.target.value)} placeholder="Distractor option" className="h-9 rounded-lg border border-input bg-background px-3 text-sm" />
          </>
        ) : (
          <textarea rows={2} value={rubric} onChange={(e) => setRubric(e.target.value)} placeholder="Marking rubric" className="rounded-lg border border-input bg-background p-2.5 text-sm" />
        )}
        <input type="number" min={1} value={marks} onChange={(e) => setMarks(Number(e.target.value))} className="h-9 rounded-lg border border-input bg-background px-3 text-sm" />
        {msg && <p className="text-xs text-brand-royal">{msg}</p>}
        <Button type="submit">Save Question</Button>
      </form>

      <div className="flex flex-col gap-3 lg:col-span-2">
        {questions.map((q) => (
          <div key={q.id} className="rounded-xl border bg-card p-4 text-sm">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>{q.topic} · {q.kind.toUpperCase()} · {q.difficulty}</span>
              <span className="tabular-nums">{q.marks} marks</span>
            </div>
            <p className="mt-1 font-medium">{q.prompt}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

export function TutorMarkingClient({
  attempts: initialAttempts,
  assessmentsById,
  questionsById,
  studentNamesById,
}: {
  attempts: AssessmentAttempt[]
  assessmentsById: Record<string, Assessment>
  questionsById: Record<string, Question>
  studentNamesById: Record<string, string>
}) {
  const router = useRouter()
  const { scheduleSyncToFirestore } = useFirebase()
  const [attempts, setAttempts] = useState(initialAttempts)
  const [edits, setEdits] = useState<
    Record<string, Record<string, { finalMarks: number; tutorFeedback: string; mode: 'accept' | 'override' }>>
  >({})
  const [commentsByAttempt, setCommentsByAttempt] = useState<Record<string, string>>({})
  const [statusMsg, setStatusMsg] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  function getField(attempt: AssessmentAttempt, questionId: string, fallbackMarks: number, fallbackFeedback: string) {
    return (
      edits[attempt.id]?.[questionId] || {
        finalMarks: fallbackMarks,
        tutorFeedback: fallbackFeedback,
        mode: 'accept' as const,
      }
    )
  }

  function updateField(
    attemptId: string,
    questionId: string,
    patch: Partial<{ finalMarks: number; tutorFeedback: string; mode: 'accept' | 'override' }>,
    current: { finalMarks: number; tutorFeedback: string; mode: 'accept' | 'override' },
  ) {
    setEdits((prev) => ({
      ...prev,
      [attemptId]: {
        ...(prev[attemptId] || {}),
        [questionId]: { ...current, ...patch },
      },
    }))
  }

  async function runAiAssist(attemptId: string, questionId: string) {
    setStatusMsg('')
    setBusyId(`${attemptId}:${questionId}`)
    try {
      const res = await fetch('/api/tutor/marking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ai_assist', attemptId, questionId }),
      })
      const data = await res.json()
      if (!res.ok) {
        setStatusMsg(data.error || 'AI marking assist unavailable.')
        return
      }
      setAttempts((prev) => prev.map((a) => (a.id === attemptId ? data.attempt : a)))
      scheduleSyncToFirestore()
      setStatusMsg('AI marking suggestion generated — please review and approve or override.')
    } finally {
      setBusyId(null)
    }
  }

  async function submitReview(attempt: AssessmentAttempt, publishNow: boolean) {
    setBusyId(attempt.id)
    setStatusMsg('')
    try {
      const overrides = attempt.answers.map((ans) => {
        const cur = getField(
          attempt,
          ans.questionId,
          ans.finalMarks ?? ans.aiSuggestedMarks ?? ans.autoMarks ?? 0,
          ans.tutorFeedback || ans.aiExplanation || '',
        )
        return {
          questionId: ans.questionId,
          finalMarks: Number(cur.finalMarks),
          tutorFeedback: cur.tutorFeedback,
          mode: cur.mode,
        }
      })

      const res = await fetch('/api/tutor/marking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'review',
          attemptId: attempt.id,
          overrides,
          tutorComments: commentsByAttempt[attempt.id] ?? attempt.tutorComments ?? '',
          publishNow,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setStatusMsg(data.error || 'Could not save marking review.')
        return
      }
      setAttempts((prev) => prev.map((a) => (a.id === attempt.id ? data.attempt : a)))
      scheduleSyncToFirestore()
      setStatusMsg(publishNow ? 'Result slip published to student!' : 'Tutor marking review saved.')
      router.refresh()
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {statusMsg && (
        <div role="status" className="rounded-xl border border-brand-royal/30 bg-primary/5 p-3 text-sm font-medium">
          {statusMsg}
        </div>
      )}

      {attempts.map((attempt) => {
        const asm = assessmentsById[attempt.assessmentId]
        const studentName = studentNamesById[attempt.studentId] || attempt.studentId
        return (
          <div key={attempt.id} className="rounded-2xl border bg-card p-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
              <div>
                <p className="text-xs text-muted-foreground">
                  {studentName} · Attempt #{attempt.attemptNumber} · Status: <span className="capitalize font-semibold text-foreground">{attempt.status}</span>
                </p>
                <h2 className="text-lg font-bold">{asm?.title || attempt.assessmentId}</h2>
              </div>
              <div className="text-right text-sm tabular-nums">
                <p>Objective: {attempt.autoScore} · AI Suggested: {attempt.aiSuggestedScore ?? '—'}</p>
                <p className="font-bold text-brand-royal">
                  Final: {attempt.finalScore ?? 'Pending approval'}/{asm?.totalMarks}
                </p>
              </div>
            </div>

            <div className="mt-4 flex flex-col gap-4">
              {attempt.answers.map((ans, idx) => {
                const q = questionsById[ans.questionId]
                if (!q) return null
                const fallbackMarks = ans.finalMarks ?? ans.aiSuggestedMarks ?? ans.autoMarks ?? 0
                const fallbackFeedback = ans.tutorFeedback || ans.aiExplanation || ''
                const cur = getField(attempt, ans.questionId, fallbackMarks, fallbackFeedback)
                const isObjective = q.kind === 'mcq' || q.kind === 'true_false'

                return (
                  <div key={ans.questionId} className="rounded-xl border bg-muted/20 p-4 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold uppercase text-brand-royal">
                        Q{idx + 1} · {q.kind.replace('_', ' ')} ({q.marks} marks)
                      </span>
                      <div className="flex items-center gap-2 text-xs">
                        {ans.flaggedUncertain && (
                          <span className="font-semibold text-warning">Flagged Uncertain — Manual Review</span>
                        )}
                        {ans.aiConfidence !== undefined && (
                          <span className="text-muted-foreground tabular-nums">
                            AI confidence: {Math.round(ans.aiConfidence * 100)}%
                          </span>
                        )}
                        {!isObjective && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busyId === `${attempt.id}:${ans.questionId}`}
                            onClick={() => runAiAssist(attempt.id, ans.questionId)}
                          >
                            <Sparkles className="size-3.5" />
                            Run AI Assist
                          </Button>
                        )}
                      </div>
                    </div>

                    <p className="mt-2 font-medium">{q.prompt}</p>
                    <p className="mt-1 rounded bg-background p-2.5 text-xs">
                      <span className="font-semibold">Student answer:</span>{' '}
                      {isObjective
                        ? q.options.find((o) => o.id === ans.selectedOptionId)?.label || '(No selection)'
                        : ans.textResponse || ans.fileName || '(No response)'}
                    </p>
                    {ans.aiExplanation && (
                      <p className="mt-1 text-xs text-muted-foreground">AI note: {ans.aiExplanation}</p>
                    )}

                    <div className="mt-3 grid gap-3 sm:grid-cols-3">
                      <div className="flex flex-col gap-1">
                        <label className="text-xs font-medium">Final Marks (0 – {q.marks})</label>
                        <input
                          type="number"
                          min={0}
                          max={q.marks}
                          step={0.5}
                          value={cur.finalMarks}
                          onChange={(e) =>
                            updateField(
                              attempt.id,
                              ans.questionId,
                              { finalMarks: Number(e.target.value), mode: 'override' },
                              cur,
                            )
                          }
                          className="h-9 rounded border border-input bg-background px-2.5 text-sm tabular-nums"
                        />
                      </div>
                      <div className="flex flex-col gap-1 sm:col-span-2">
                        <label className="text-xs font-medium">Tutor Feedback</label>
                        <input
                          value={cur.tutorFeedback}
                          onChange={(e) =>
                            updateField(
                              attempt.id,
                              ans.questionId,
                              { tutorFeedback: e.target.value, mode: 'override' },
                              cur,
                            )
                          }
                          className="h-9 rounded border border-input bg-background px-2.5 text-sm"
                        />
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="mt-4 flex flex-col gap-3 border-t pt-4">
              <textarea
                rows={2}
                value={commentsByAttempt[attempt.id] ?? attempt.tutorComments ?? ''}
                onChange={(e) => setCommentsByAttempt((prev) => ({ ...prev, [attempt.id]: e.target.value }))}
                placeholder="Overall result slip comment from tutor..."
                className="rounded-lg border border-input bg-background p-2.5 text-sm"
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-muted-foreground">
                  Audit entries: {attempt.markingHistory.length}
                </span>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" disabled={busyId === attempt.id} onClick={() => submitReview(attempt, false)}>
                    Save Tutor Review
                  </Button>
                  <Button type="button" disabled={busyId === attempt.id} onClick={() => submitReview(attempt, true)}>
                    Approve & Publish Result Slip
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function TutorPaymentAgreementPanel({
  agreements: initialAgreements,
  acceptances: initialAcceptances = [],
  payoutSchedule = 'weekly',
  minPayoutKes = 500,
}: {
  agreements: CommissionAgreement[]
  acceptances?: PaymentAgreementAcceptance[]
  payoutSchedule?: 'weekly' | 'biweekly'
  minPayoutKes?: number
}) {
  const router = useRouter()
  const { syncNowToFirestore } = useFirebase()
  const [agreements, setAgreements] = useState<CommissionAgreement[]>(initialAgreements)
  const [acceptances, setAcceptances] = useState<PaymentAgreementAcceptance[]>(initialAcceptances)
  const [schedule, setSchedule] = useState<'weekly' | 'biweekly'>(payoutSchedule)
  const [minPayout, setMinPayout] = useState(minPayoutKes)
  const [agreedChecked, setAgreedChecked] = useState(false)
  const [showFullAgreement, setShowFullAgreement] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => {
    setAgreements(initialAgreements)
  }, [initialAgreements])

  useEffect(() => {
    setAcceptances(initialAcceptances)
  }, [initialAcceptances])

  useEffect(() => {
    let active = true
    async function loadLatest() {
      try {
        const idToken = await auth.currentUser?.getIdToken().catch(() => null)
        const headers: Record<string, string> = {}
        if (idToken) headers.Authorization = `Bearer ${idToken}`
        const res = await fetch('/api/tutor/agreements', { headers, cache: 'no-store' })
        if (!res.ok || !active) return
        const data = (await res.json()) as {
          agreements?: CommissionAgreement[]
          acceptances?: PaymentAgreementAcceptance[]
          settings?: { payoutSchedule?: 'weekly' | 'biweekly'; minPayoutKes?: number }
        }
        if (!active) return
        if (Array.isArray(data.agreements)) setAgreements(data.agreements)
        if (Array.isArray(data.acceptances)) setAcceptances(data.acceptances)
        if (data.settings?.payoutSchedule) setSchedule(data.settings.payoutSchedule)
        if (typeof data.settings?.minPayoutKes === 'number') setMinPayout(data.settings.minPayoutKes)
      } catch {
        // Keep SSR hydrated props on transient failure
      }
    }
    void loadLatest()
    return () => {
      active = false
    }
  }, [])

  const sortedAgreements = [...agreements].sort((a, b) => b.version - a.version)
  const latestAgreement = sortedAgreements[0]
  const pendingAgreement = sortedAgreements.find((a) => a.status === 'pending_acceptance')
  const activeAgreement =
    latestAgreement && latestAgreement.status === 'active' && !pendingAgreement
      ? latestAgreement
      : undefined
  const activeAcceptance = activeAgreement
    ? acceptances.find((acc) => acc.agreementId === activeAgreement.id && acc.status === 'active') ||
      acceptances.find(
        (acc) => acc.agreementVersion === activeAgreement.version && acc.status === 'active',
      )
    : undefined

  async function acceptAgreement(agreementId: string) {
    if (!agreedChecked) {
      setErr('Please tick the confirmation checkbox after reviewing the terms.')
      return
    }
    setBusyId(agreementId)
    setMsg('')
    setErr('')
    try {
      const idToken = await auth.currentUser?.getIdToken().catch(() => null)
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (idToken) headers.Authorization = `Bearer ${idToken}`

      const res = await fetch('/api/tutor/agreements', {
        method: 'POST',
        headers,
        body: JSON.stringify({ agreementId, acceptedCheckbox: true }),
      })
      const data = await res.json()
      if (res.ok && data.agreement) {
        setAgreements((prev) =>
          prev.map((a) =>
            a.id === agreementId ? data.agreement : a.status === 'active' ? { ...a, status: 'superseded' } : a,
          ),
        )
        if (data.acceptance) {
          setAcceptances((prev) => [
            data.acceptance,
            ...prev.map((acc) =>
              acc.status === 'active' ? { ...acc, status: 'superseded' as const } : acc,
            ),
          ])
        }
        setAgreedChecked(false)
        await syncNowToFirestore().catch(() => {})
        setMsg('Platform Payment Agreement accepted and activated. Course publication and live classes are now unlocked.')
        router.refresh()
      } else {
        setErr(data.error || 'Could not accept agreement.')
      }
    } catch {
      setErr('Network error while recording agreement acceptance.')
    } finally {
      setBusyId(null)
    }
  }

  if (!latestAgreement) {
    return (
      <div className="rounded-xl border border-warning/40 bg-warning/10 p-5 text-sm">
        <p className="font-semibold">Platform Payment Agreement</p>
        <p className="mt-1 text-xs text-muted-foreground">
          No commission agreement has been issued to your account yet. Contact an administrator via Messages to issue your revenue-sharing terms before publishing courses or starting live classes.
        </p>
      </div>
    )
  }

  const displayAgreement = pendingAgreement || activeAgreement || latestAgreement
  const payoutFrequencyLabel = schedule === 'biweekly' ? 'Bi-weekly' : 'Weekly (Every Friday)'

  return (
    <div className="flex flex-col gap-4 rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Handshake className="size-4 text-brand-royal" />
            <span className="font-semibold text-foreground">
              {displayAgreement.title || 'Nexus E-Learning Tutor Revenue-Sharing & Payout Agreement'}
            </span>
            <span>·</span>
            <span>Version {displayAgreement.version}</span>
            <span>·</span>
            <span>Effective {displayAgreement.effectiveFrom}</span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {activeAgreement && !pendingAgreement ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="size-3.5" />
                Accepted & Active
                {(activeAcceptance?.acceptedAt || activeAgreement.acceptedAt) &&
                  ` · ${formatDateTime(activeAcceptance?.acceptedAt || activeAgreement.acceptedAt!)}`}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-md bg-warning/15 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:text-amber-300">
                <AlertCircle className="size-3.5" />
                Action Required — Course publication & Live Class Start locked until accepted
              </span>
            )}
          </div>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setShowFullAgreement((v) => !v)}
        >
          <FileText className="size-4" />
          {showFullAgreement ? 'Hide Agreement' : 'View Agreement'}
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border bg-muted/20 p-3">
          <p className="text-[11px] uppercase text-muted-foreground">Tutor Revenue Share</p>
          <p className="mt-1 text-lg font-bold text-brand-royal tabular-nums">{displayAgreement.tutorPercent}%</p>
        </div>
        <div className="rounded-lg border bg-muted/20 p-3">
          <p className="text-[11px] uppercase text-muted-foreground">Platform Commission</p>
          <p className="mt-1 text-lg font-bold tabular-nums">{displayAgreement.platformPercent}%</p>
        </div>
        <div className="rounded-lg border bg-muted/20 p-3">
          <p className="text-[11px] uppercase text-muted-foreground">Payout Frequency</p>
          <p className="mt-1 text-sm font-semibold">{payoutFrequencyLabel}</p>
          <p className="text-[11px] text-muted-foreground tabular-nums">Min threshold: {formatKes(minPayout)}</p>
        </div>
        <div className="rounded-lg border bg-muted/20 p-3">
          <p className="text-[11px] uppercase text-muted-foreground">Covered Scope</p>
          <p className="mt-1 text-xs font-medium">{displayAgreement.applicableServices}</p>
        </div>
      </div>

      <div className="rounded-lg border bg-muted/15 p-3 text-xs text-muted-foreground">
        <p>
          <strong className="text-foreground">Payment Calculation Method:</strong> Gross Student Payment minus Payment Gateway Processing Fee equals Net Distributable Revenue. Net Revenue is split {displayAgreement.tutorPercent}% to Tutor and {displayAgreement.platformPercent}% to Nexus E-Learning.
        </p>
        <p className="mt-1">
          <strong className="text-foreground">Deductions & Refund Conditions:</strong> Gateway processing charges are deducted before revenue sharing. Approved student refunds or chargebacks reverse both tutor and platform credits for the affected enrollment prior to settlement.
        </p>
      </div>

      {showFullAgreement && (
        <div className="rounded-lg border bg-background p-4 text-xs leading-relaxed text-muted-foreground">
          <p className="font-semibold text-foreground">
            Full Platform Payment & Revenue-Sharing Agreement (v{displayAgreement.version})
          </p>
          <ol className="mt-2 list-decimal space-y-1.5 pl-4">
            <li>
              <strong>Central Payment Collection:</strong> All student course subscriptions and live tutorial fees are collected centrally through authorized Nexus E-Learning payment channels. Off-platform payment solicitation is prohibited.
            </li>
            <li>
              <strong>Revenue Split:</strong> Under Version {displayAgreement.version} (effective {displayAgreement.effectiveFrom}), applicable to {displayAgreement.applicableServices}, net collected revenue after gateway transaction fees is allocated {displayAgreement.tutorPercent}% to the Tutor and {displayAgreement.platformPercent}% as Platform Commission.
            </li>
            <li>
              <strong>Payout Schedule & Threshold:</strong> Settled balances meeting the {formatKes(minPayout)} minimum threshold are disbursed on a {payoutFrequencyLabel.toLowerCase()} schedule.
            </li>
            <li>
              <strong>Refunds & Deductions:</strong> When a verified refund, dispute, or gateway reversal occurs, the corresponding tutor credit is deducted or reversed before payout batching.
            </li>
            <li>
              <strong>Agreement Versioning:</strong> Administrators may issue updated commercial terms as a new version. Continued paid course publication and live class hosting require explicit acceptance of the latest issued version.
            </li>
          </ol>
        </div>
      )}

      {pendingAgreement && (
        <div className="flex flex-col gap-3 rounded-lg border border-brand-royal/30 bg-brand-royal/5 p-4">
          <label className="flex items-start gap-2.5 text-xs">
            <input
              type="checkbox"
              checked={agreedChecked}
              onChange={(e) => setAgreedChecked(e.target.checked)}
              className="mt-0.5 size-4 accent-[var(--brand-royal)]"
            />
            <span>
              I confirm that I have read, understood, and agree to the <strong>Platform Payment Agreement v{pendingAgreement.version}</strong> ({pendingAgreement.tutorPercent}% tutor revenue share / {pendingAgreement.platformPercent}% platform commission, payout frequency, gateway deductions, and refund reversal rules).
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              disabled={!agreedChecked || busyId === pendingAgreement.id}
              onClick={() => acceptAgreement(pendingAgreement.id)}
            >
              {busyId === pendingAgreement.id ? 'Recording Acceptance...' : 'Accept Payment Terms'}
            </Button>
          </div>
        </div>
      )}

      {err && <p role="alert" className="text-xs font-medium text-destructive">{err}</p>}
      {msg && <p role="status" className="text-xs font-medium text-brand-royal">{msg}</p>}

      {sortedAgreements.length > 1 && (
        <div className="border-t pt-3">
          <p className="text-xs font-medium text-muted-foreground">Version History</p>
          <div className="mt-2 flex flex-col gap-1.5 text-xs">
            {sortedAgreements.map((ag) => (
              <div key={ag.id} className="flex flex-wrap items-center justify-between gap-2 rounded bg-muted/30 px-3 py-1.5">
                <span>
                  v{ag.version} · {ag.tutorPercent}% tutor / {ag.platformPercent}% platform · Effective {ag.effectiveFrom}
                </span>
                <span className="capitalize font-medium">
                  {ag.status.replace('_', ' ')}{ag.acceptedAt ? ` (${formatDateShort(ag.acceptedAt)})` : ''}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export function TutorEarningsClient({
  agreements,
  acceptances = [],
  payoutSchedule = 'weekly',
  minPayoutKes = 500,
}: {
  agreements: CommissionAgreement[]
  acceptances?: PaymentAgreementAcceptance[]
  payoutSchedule?: 'weekly' | 'biweekly'
  minPayoutKes?: number
}) {
  return (
    <TutorPaymentAgreementPanel
      agreements={agreements}
      acceptances={acceptances}
      payoutSchedule={payoutSchedule}
      minPayoutKes={minPayoutKes}
    />
  )
}

export function TutorAnnouncementsClient({
  courses,
  announcements: initialAnnouncements,
}: {
  courses: Course[]
  announcements: Announcement[]
}) {
  const { scheduleSyncToFirestore } = useFirebase()
  const [announcements, setAnnouncements] = useState(initialAnnouncements)
  const [courseId, setCourseId] = useState(courses[0]?.id || '')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [msg, setMsg] = useState('')

  async function publish(e: React.FormEvent) {
    e.preventDefault()
    setMsg('')
    const res = await fetch('/api/tutor/announcements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ courseId, title, body }),
    })
    const data = await res.json()
    if (res.ok) {
      setAnnouncements((prev) => [data.announcement, ...prev])
      setTitle('')
      setBody('')
      setMsg('Announcement sent to all active course students.')
      scheduleSyncToFirestore()
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <form onSubmit={publish} className="flex flex-col gap-3 rounded-xl border bg-card p-5 lg:col-span-1">
        <h2 className="flex items-center gap-2 font-semibold">
          <Megaphone className="size-4 text-brand-royal" />
          New Course Announcement
        </h2>
        <select value={courseId} onChange={(e) => setCourseId(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-3 text-sm">
          {courses.map((c) => (
            <option key={c.id} value={c.id}>{c.title}</option>
          ))}
        </select>
        <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Notice title" className="h-9 rounded-lg border border-input bg-background px-3 text-sm" />
        <textarea required rows={4} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write announcement..." className="rounded-lg border border-input bg-background p-2.5 text-sm" />
        {msg && <p className="text-xs text-brand-royal">{msg}</p>}
        <Button type="submit" disabled={!courses.length}>Broadcast Announcement</Button>
      </form>

      <div className="flex flex-col gap-3 lg:col-span-2">
        {announcements.map((a) => (
          <div key={a.id} className="rounded-xl border bg-card p-4">
            <p className="text-xs text-muted-foreground">{a.courseTitle} · {formatDateTime(a.createdAt)}</p>
            <p className="mt-1 font-semibold">{a.title}</p>
            <p className="mt-1 text-sm text-muted-foreground">{a.body}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

export function TutorMessagesClient({
  questions: initialQuestions,
  conversations: initialConvs,
  courseTitlesById,
  applicantOnlySupport = false,
}: {
  questions: CourseQuestion[]
  conversations: Conversation[]
  courseTitlesById: Record<string, string>
  applicantOnlySupport?: boolean
}) {
  const { scheduleSyncToFirestore, syncNowToFirestore } = useFirebase()
  const [questions, setQuestions] = useState(initialQuestions)
  const [convs, setConvs] = useState(initialConvs)
  const [qReplies, setQReplies] = useState<Record<string, string>>({})
  const [qPrivate, setQPrivate] = useState<Record<string, boolean>>({})
  const [chatReplies, setChatReplies] = useState<Record<string, string>>({})
  const [adminSubject, setAdminSubject] = useState('')
  const [adminBody, setAdminBody] = useState('')
  const [startingThread, setStartingThread] = useState(false)
  const [sendingConvId, setSendingConvId] = useState<string | null>(null)
  const [msgErr, setMsgErr] = useState('')
  const [failedReplyConvId, setFailedReplyConvId] = useState<string | null>(null)
  const [failedStart, setFailedStart] = useState(false)

  useEffect(() => {
    setConvs(initialConvs)
  }, [initialConvs])

  useEffect(() => {
    let active = true
    async function refreshMessages() {
      try {
        const idToken = await auth.currentUser?.getIdToken().catch(() => null)
        const headers: Record<string, string> = {}
        if (idToken) headers.Authorization = `Bearer ${idToken}`
        const res = await fetch('/api/messages', { headers, cache: 'no-store' })
        if (!res.ok || !active) return
        const data = (await res.json()) as { conversations?: Conversation[] }
        if (active && Array.isArray(data.conversations)) {
          setConvs(data.conversations)
        }
      } catch {
        // Keep initial SSR conversations if offline
      }
    }
    void refreshMessages()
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

  async function replyQuestion(questionId: string) {
    const body = (qReplies[questionId] || '').trim()
    if (!body) return
    const isPrivate = Boolean(qPrivate[questionId])
    const res = await fetch('/api/student/questions', {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: JSON.stringify({ action: 'reply', questionId, body, isPrivate, shareWithClass: !isPrivate }),
    })
    const data = await res.json()
    if (res.ok) {
      setQuestions((prev) => prev.map((q) => (q.id === questionId ? data.question : q)))
      setQReplies((prev) => ({ ...prev, [questionId]: '' }))
      scheduleSyncToFirestore()
    }
  }

  async function markConversationRead(conversationId: string) {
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
      // ignore non-critical read marker failure
    }
  }

  async function sendConvMessage(conversationId: string) {
    const body = (chatReplies[conversationId] || '').trim()
    if (!body || sendingConvId) return
    setMsgErr('')
    setFailedReplyConvId(null)
    setSendingConvId(conversationId)
    try {
      const res = await fetch('/api/messages', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({ action: 'send', conversationId, body }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.conversation) {
        setConvs((prev) => prev.map((c) => (c.id === conversationId ? data.conversation : c)))
        setChatReplies((prev) => ({ ...prev, [conversationId]: '' }))
        await syncNowToFirestore().catch(() => {})
      } else {
        setMsgErr(data.error || 'Failed to save your message. Please retry.')
        setFailedReplyConvId(conversationId)
      }
    } catch {
      setMsgErr('Network error saving your message. Your draft is preserved—please retry.')
      setFailedReplyConvId(conversationId)
    } finally {
      setSendingConvId(null)
    }
  }

  async function submitNewAdminThread() {
    if (startingThread || !adminSubject.trim() || !adminBody.trim()) return
    setMsgErr('')
    setFailedStart(false)
    setStartingThread(true)
    try {
      const res = await fetch('/api/messages', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({
          action: 'start',
          kind: 'tutor_admin',
          subject: adminSubject,
          body: adminBody,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.conversation) {
        setConvs((prev) => [data.conversation, ...prev])
        setAdminSubject('')
        setAdminBody('')
        await syncNowToFirestore().catch(() => {})
      } else {
        setMsgErr(data.error || 'Could not send message to Admin Support. Your draft is saved.')
        setFailedStart(true)
      }
    } catch {
      setMsgErr('Network error contacting Admin Support. Your draft is preserved—please retry.')
      setFailedStart(true)
    } finally {
      setStartingThread(false)
    }
  }

  async function startAdminThread(e: React.FormEvent) {
    e.preventDefault()
    await submitNewAdminThread()
  }

  return (
    <div className={applicantOnlySupport ? 'flex max-w-2xl flex-col gap-4' : 'grid gap-6 lg:grid-cols-2'}>
      {!applicantOnlySupport && (
      <div className="flex flex-col gap-4">
        <h2 className="font-semibold">Student Course Q&A</h2>
        {questions.map((q) => (
          <div key={q.id} className="rounded-xl border bg-card p-5 text-sm">
            <p className="text-xs text-muted-foreground">
              {courseTitlesById[q.courseId]} · Asked by {q.studentName} · {formatDateShort(q.createdAt)}
            </p>
            <h3 className="mt-1 font-semibold">{q.title}</h3>
            <p className="mt-1 text-muted-foreground">{q.body}</p>
            {q.replies.map((r) => (
              <div key={r.id} className="mt-2 rounded bg-muted/40 p-2.5 text-xs">
                <span className="font-semibold">{r.authorName}</span>: {r.body}
              </div>
            ))}
            <div className="mt-3 flex flex-col gap-2">
              <div className="flex gap-2">
                <input
                  value={qReplies[q.id] || ''}
                  onChange={(e) => setQReplies((prev) => ({ ...prev, [q.id]: e.target.value }))}
                  placeholder="Write explanation..."
                  className="h-9 flex-1 rounded-lg border border-input bg-background px-3 text-sm"
                />
                <Button type="button" size="sm" onClick={() => replyQuestion(q.id)}>
                  Reply
                </Button>
              </div>
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={Boolean(qPrivate[q.id])}
                  onChange={(e) => setQPrivate((prev) => ({ ...prev, [q.id]: e.target.checked }))}
                />
                Send as private reply (hide from rest of class)
              </label>
            </div>
          </div>
        ))}
      </div>
      )}

      <div className="flex flex-col gap-4">
        <h2 className="flex items-center gap-2 font-semibold">
          <MessageSquare className="size-4 text-brand-royal" />
          Tutor – Admin Support Channel
        </h2>
        <form onSubmit={startAdminThread} className="flex flex-col gap-2 rounded-xl border bg-card p-4">
          <input
            required
            value={adminSubject}
            onChange={(e) => setAdminSubject(e.target.value)}
            placeholder="Subject for Admin team"
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
          />
          <textarea
            required
            rows={2}
            value={adminBody}
            onChange={(e) => setAdminBody(e.target.value)}
            placeholder="Message Nexus E-Learning administration..."
            className="rounded-lg border border-input bg-background p-2.5 text-sm"
          />
          {msgErr && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-2.5 text-xs text-destructive">
              <span>{msgErr}</span>
              {failedStart && (
                <Button type="button" size="sm" variant="outline" onClick={submitNewAdminThread}>
                  Retry
                </Button>
              )}
            </div>
          )}
          <Button type="submit" size="sm" disabled={startingThread}>
            {startingThread ? 'Saving Message...' : 'Message Admin Support'}
          </Button>
        </form>

        {convs.map((c) => {
          const unreadAdminMsgs = c.messages.filter(
            (m) => m.senderRole === 'admin' && m.isRead !== true,
          ).length
          return (
            <div key={c.id} className="rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">{c.subject}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {c.kind === 'tutor_admin' ? 'Tutor–Admin Channel' : c.kind.replace('_', ' ')} ·{' '}
                    {c.status || 'open'}
                  </p>
                </div>
                {unreadAdminMsgs > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => markConversationRead(c.id)}
                  >
                    {unreadAdminMsgs} Unread · Mark Read
                  </Button>
                )}
              </div>
              <div className="mt-2 flex flex-col gap-2">
                {c.messages.map((m) => (
                  <div key={m.id} className="rounded bg-muted/40 p-2.5 text-xs">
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
              <div className="mt-2 flex gap-2">
                <input
                  value={chatReplies[c.id] || ''}
                  onChange={(e) => setChatReplies((prev) => ({ ...prev, [c.id]: e.target.value }))}
                  placeholder="Write reply..."
                  className="h-9 flex-1 rounded-lg border border-input bg-background px-3 text-sm"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={sendingConvId === c.id}
                  onClick={() => sendConvMessage(c.id)}
                >
                  <Send className="size-4" />
                </Button>
              </div>
              {failedReplyConvId === c.id && (
                <div className="mt-2 flex items-center justify-between text-xs text-destructive">
                  <span>Failed to send reply.</span>
                  <Button type="button" size="sm" variant="outline" onClick={() => sendConvMessage(c.id)}>
                    Retry Send
                  </Button>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function TutorSubmitDraftButton({
  courseId,
  disabled,
}: {
  courseId: string
  disabled?: boolean
}) {
  const router = useRouter()
  const { syncNowToFirestore } = useFirebase()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function submitDraft() {
    setBusy(true)
    setErr('')
    try {
      const res = await fetch('/api/tutor/courses', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ courseId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setErr(data.error || 'Could not submit draft for review.')
        return
      }
      await syncNowToFirestore().catch(() => {})
      router.refresh()
    } catch {
      setErr('Network error submitting course.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button type="button" size="sm" variant="outline" disabled={busy || disabled} onClick={submitDraft}>
        {busy ? 'Submitting...' : 'Submit for Admin Approval'}
      </Button>
      {err && <span className="text-[11px] text-destructive">{err}</span>}
    </div>
  )
}
