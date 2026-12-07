'use client'

import { useRouter } from 'next/navigation'
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import {
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  onIdTokenChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  verifyPasswordResetCode,
  type User as FirebaseUser,
} from 'firebase/auth'
import { isConfiguredAdminEmail } from '@/lib/auth/admin-config'
import { auth, googleProvider, testConnection } from '@/lib/firebase/client'
import type { UserPrivateOnboardingHints } from '@/lib/firebase/mappers'
import {
  checkExistingFirebaseAccountRole,
  ensureFirebaseUserDocs,
  fetchPublicCatalogFromFirestore,
  fetchUserScopedFromFirestore,
  purgeLegacyDemoDocsFromFirestore,
  syncExportedSnapshotToFirestore,
  type SyncExportPayload,
} from '@/lib/firebase/repository'
import type { EducationLevel, StudentProfile, TutorApplication, User } from '@/lib/types'

export class AccountRoleConflictError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AccountRoleConflictError'
  }
}

export interface GoogleSignupHints {
  fullName?: string
  phone?: string
  teachingType?: TutorApplication['teachingType']
  primarySubject?: string
}

export interface EmailRegistrationInput {
  intendedRole: 'student' | 'tutor'
  fullName: string
  email: string
  password: string
  phone?: string
  educationLevel?: EducationLevel
  isMinor?: boolean
  guardianName?: string
  guardianRelationship?: string
  guardianPhone?: string
  guardianEmail?: string
  guardianConsent?: boolean
  teachingType?: TutorApplication['teachingType']
  primarySubject?: string
}

export type AuthStatus =
  | 'loading'
  | 'authenticated'
  | 'profileLoading'
  | 'ready'
  | 'unauthenticated'
  | 'error'

export interface AuthSessionResult {
  user: User
  isAdminEmail: boolean
  hasTutorApplication: boolean
  isVerifiedTutor: boolean
  sessionChanged?: boolean
}

export interface EmailRegistrationResult {
  needsEmailVerification: boolean
  profileSynced: boolean
  profileError?: string
  session?: AuthSessionResult
}

export interface EmailLoginResult {
  needsEmailVerification: boolean
  session?: AuthSessionResult
}

interface PendingOnboardingProfile {
  intendedRole: 'student' | 'tutor'
  fullName: string
  phone?: string
  educationLevel?: EducationLevel
  isMinor?: boolean
  guardianName?: string
  guardianRelationship?: string
  guardianPhone?: string
  guardianEmail?: string
  guardianConsent?: boolean
  teachingType?: TutorApplication['teachingType']
  primarySubject?: string
  createdAt: number
}

interface FirebaseContextValue {
  firebaseUser: FirebaseUser | null
  authStatus: AuthStatus
  authReady: boolean
  profileSyncing: boolean
  profileError: string | null
  resolvedSession: AuthSessionResult | null
  clearProfileError: () => void
  signInWithGoogle: (
    intendedRole?: 'student' | 'tutor',
    hints?: GoogleSignupHints,
  ) => Promise<AuthSessionResult>
  registerWithEmailPassword: (input: EmailRegistrationInput) => Promise<EmailRegistrationResult>
  loginWithEmailPassword: (email: string, password: string) => Promise<EmailLoginResult>
  resendVerificationEmail: () => Promise<void>
  refreshVerificationAndSync: () => Promise<{
    verified: boolean
    session?: AuthSessionResult
  }>
  retryProfileSync: () => Promise<AuthSessionResult | null>
  sendPasswordReset: (email: string) => Promise<void>
  confirmPasswordResetCode: (oobCode: string, newPassword: string) => Promise<void>
  signOutFirebase: () => Promise<void>
  scheduleSyncToFirestore: () => void
  syncNowToFirestore: () => Promise<void>
  refreshFromFirestore: (options?: { silent?: boolean }) => Promise<
    (User & { isVerifiedTutor?: boolean; hasTutorApplication?: boolean }) | null
  >
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null)

const PENDING_PROFILE_PREFIX = 'nexus_pending_profile_'

function getPendingProfile(uid: string): PendingOnboardingProfile | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.sessionStorage.getItem(`${PENDING_PROFILE_PREFIX}${uid}`)
    if (!raw) return null
    const parsed = JSON.parse(raw) as PendingOnboardingProfile
    if (!parsed || (parsed.intendedRole !== 'student' && parsed.intendedRole !== 'tutor')) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

function savePendingProfile(uid: string, profile: PendingOnboardingProfile): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(`${PENDING_PROFILE_PREFIX}${uid}`, JSON.stringify(profile))
  } catch {
    // Ignore storage quota issues
  }
}

function clearPendingProfile(uid: string): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.removeItem(`${PENDING_PROFILE_PREFIX}${uid}`)
  } catch {
    // Ignore storage removal errors
  }
}

function getFirebaseErrorCode(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    return String((err as { code?: unknown }).code || '')
  }
  return ''
}

export function getFriendlyFirebaseAuthMessage(
  err: unknown,
  context: 'login' | 'register' | 'reset' | 'verify' | 'google' = 'login',
): string | null {
  const code = getFirebaseErrorCode(err)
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
    if (typeof window !== 'undefined') {
      console.warn('[Auth] Domain is not in Firebase Authorized Domains:', window.location.hostname)
    }
    return 'This preview domain is not yet authorized in Firebase Authentication. Open our main site or ask an administrator to authorize this domain.'
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account with this email already exists. Please sign in to continue, or use Forgot Password if needed.'
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return 'Incorrect email or password. Please check your credentials and try again.'
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid email address.'
  }
  if (code === 'auth/weak-password') {
    return 'Password is too weak. Use at least 8 characters with uppercase, lowercase, and a number.'
  }
  if (code === 'auth/user-disabled') {
    return 'This account has been suspended or disabled. Please contact support.'
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts. Please wait a few minutes before trying again.'
  }
  if (code === 'auth/network-request-failed' || message.includes('network-request-failed')) {
    return 'Unable to reach the authentication service. Check your internet connection and try again.'
  }
  if (code === 'auth/expired-action-code') {
    return 'This verification or reset link has expired. Please request a fresh one.'
  }
  if (code === 'auth/invalid-action-code') {
    return 'This link is invalid or has already been used. Please request a new link.'
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Email/password sign-in is not yet enabled in Firebase Authentication. Continue with Google or enable Email/Password in Firebase Console.'
  }
  if (
    err instanceof AccountRoleConflictError ||
    message.includes('already registered') ||
    message.includes('separate email') ||
    message.includes('suspended') ||
    message.includes('Guardian consent') ||
    message.includes('verify your email')
  ) {
    return message
  }

  console.error(`[Auth:${context}] Error:`, err)
  if (context === 'register') {
    return 'Unable to create your account right now. Please try again.'
  }
  if (context === 'reset') {
    return 'Unable to complete password recovery right now. Please try again.'
  }
  if (context === 'verify') {
    return 'Unable to send or check email verification right now. Please try again.'
  }
  if (context === 'google') {
    return 'Unable to complete Google sign-in right now. Please try again or use your email and password.'
  }
  return 'Unable to sign in right now. Please verify your details and try again.'
}

function buildStudentProfileFromHints(
  uid: string,
  hints?: PendingOnboardingProfile | null,
): StudentProfile | undefined {
  if (!hints || hints.intendedRole === 'tutor') return undefined
  return {
    userId: uid,
    educationLevel: hints.educationLevel || 'Senior School',
    learningInterests: ['Mathematics'],
    isMinor: Boolean(hints.isMinor),
    guardian: hints.isMinor
      ? {
          fullName: hints.guardianName || '',
          relationship: hints.guardianRelationship || 'Parent / Guardian',
          phone: hints.guardianPhone || '',
          email: hints.guardianEmail || '',
          consentGranted: Boolean(hints.guardianConsent),
          consentTimestamp: new Date().toISOString(),
        }
      : undefined,
  }
}

export class FirebaseErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false, message: '' }
  }

  static getDerivedStateFromError(error: Error) {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-background px-4 text-center">
          <h2 className="text-xl font-bold">Something went wrong</h2>
          <p className="max-w-md text-sm text-muted-foreground">
            We encountered an unexpected data sync error. Please reload to continue.
          </p>
          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false, message: '' })
              window.location.reload()
            }}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
          >
            Reload page
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const routerRef = useRef(router)
  routerRef.current = router

  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null)
  const [authStatus, setAuthStatus] = useState<AuthStatus>('loading')
  const [authReady, setAuthReady] = useState(false)
  const [profileSyncing, setProfileSyncing] = useState(false)
  const [profileError, setProfileError] = useState<string | null>(null)
  const [resolvedSession, setResolvedSession] = useState<AuthSessionResult | null>(null)

  const syncedUidRef = useRef<string | null>(null)
  const lastSyncedTokenRef = useRef<string | null>(null)
  const resolvedSessionRef = useRef<AuthSessionResult | null>(null)
  const explicitAuthInFlightRef = useRef(false)
  const bootCatalogHydratedRef = useRef(false)
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  resolvedSessionRef.current = resolvedSession

  const clearProfileError = useCallback(() => setProfileError(null), [])

  const syncNowToFirestore = useCallback(async () => {
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current)
      syncTimerRef.current = null
    }
    const fbUser = auth.currentUser
    if (!fbUser || !fbUser.emailVerified) return
    const idToken = await fbUser.getIdToken()
    const exportRes = await fetch('/api/sync/export', {
      method: 'GET',
      cache: 'no-store',
      headers: { Authorization: `Bearer ${idToken}` },
    })
    if (!exportRes.ok) {
      throw new Error('Unable to export session data for cloud sync.')
    }
    const snapshot = (await exportRes.json()) as SyncExportPayload
    const isAdminUser =
      (fbUser.emailVerified && isConfiguredAdminEmail(fbUser.email)) ||
      snapshot.currentUser.roles.includes('admin')
    await syncExportedSnapshotToFirestore(snapshot, fbUser.uid, isAdminUser)
  }, [])

  const scheduleSyncToFirestore = useCallback(() => {
    if (typeof window === 'undefined') return
    if (!auth.currentUser?.emailVerified) return
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current)
    }
    syncTimerRef.current = setTimeout(() => {
      void syncNowToFirestore().catch((err) => {
        console.error('Firestore write-through sync failed:', err)
      })
    }, 250)
  }, [syncNowToFirestore])

  useEffect(() => {
    return () => {
      if (syncTimerRef.current) {
        clearTimeout(syncTimerRef.current)
        syncTimerRef.current = null
      }
    }
  }, [])

  const hydrateForUser = useCallback(
    async (
      fbUser: FirebaseUser,
      intendedRole?: 'student' | 'tutor',
      hints?: GoogleSignupHints,
      pendingOverride?: PendingOnboardingProfile | null,
    ): Promise<AuthSessionResult> => {
      setAuthStatus('profileLoading')
      setProfileSyncing(true)
      try {
        const idToken = await fbUser.getIdToken()
        lastSyncedTokenRef.current = idToken

        const isAdminEmail = isConfiguredAdminEmail(fbUser.email) && fbUser.emailVerified === true
        const isEmailVerified = fbUser.emailVerified === true
        const pendingProfile = pendingOverride ?? getPendingProfile(fbUser.uid)

        // Step 1: Read the user's authoritative Firestore profile and scoped tutor/student docs FIRST
        // before assigning any role or issuing a session cookie.
        const scoped = await fetchUserScopedFromFirestore(fbUser.uid, isAdminEmail)
        const firestorePublicRoles = Array.isArray(scoped.userPublic?.roles)
          ? scoped.userPublic.roles
          : []
        const firestoreHasTutor =
          firestorePublicRoles.includes('tutor') ||
          scoped.userPublic?.activeRole === 'tutor' ||
          scoped.userPrivate?.intendedRole === 'tutor' ||
          (scoped.tutorApplications?.length ?? 0) > 0 ||
          (scoped.tutorProfiles?.length ?? 0) > 0

        const effectiveIntendedRole =
          intendedRole ||
          pendingProfile?.intendedRole ||
          (firestoreHasTutor && !isAdminEmail && !firestorePublicRoles.includes('admin')
            ? ('tutor' as const)
            : undefined)

        const fullNameHint =
          hints?.fullName?.trim() ||
          pendingProfile?.fullName?.trim() ||
          (typeof scoped.userPublic?.fullName === 'string' ? scoped.userPublic.fullName.trim() : '')
        const phoneHint =
          hints?.phone?.trim() ||
          pendingProfile?.phone?.trim() ||
          (typeof scoped.userPrivate?.phone === 'string' ? scoped.userPrivate.phone.trim() : '')
        const teachingTypeHint =
          hints?.teachingType || pendingProfile?.teachingType || scoped.userPrivate?.teachingType
        const primarySubjectHint =
          hints?.primarySubject?.trim() ||
          pendingProfile?.primarySubject?.trim() ||
          (typeof scoped.userPrivate?.primarySubject === 'string'
            ? scoped.userPrivate.primarySubject.trim()
            : '')

        const sessionPayload: Record<string, unknown> = {}
        if (effectiveIntendedRole) sessionPayload.intendedRole = effectiveIntendedRole
        if (fullNameHint) sessionPayload.fullName = fullNameHint
        if (phoneHint) sessionPayload.phone = phoneHint
        if (teachingTypeHint) sessionPayload.teachingType = teachingTypeHint
        if (primarySubjectHint) sessionPayload.primarySubject = primarySubjectHint
        if (pendingProfile?.educationLevel || scoped.userPrivate?.educationLevel) {
          sessionPayload.educationLevel =
            pendingProfile?.educationLevel || scoped.userPrivate?.educationLevel
        }
        if (typeof pendingProfile?.isMinor === 'boolean') {
          sessionPayload.isMinor = pendingProfile.isMinor
        } else if (typeof scoped.userPrivate?.isMinor === 'boolean') {
          sessionPayload.isMinor = scoped.userPrivate.isMinor
        }
        if (pendingProfile?.guardianName) sessionPayload.guardianName = pendingProfile.guardianName
        if (pendingProfile?.guardianRelationship) {
          sessionPayload.guardianRelationship = pendingProfile.guardianRelationship
        }
        if (pendingProfile?.guardianPhone) sessionPayload.guardianPhone = pendingProfile.guardianPhone
        if (pendingProfile?.guardianEmail) sessionPayload.guardianEmail = pendingProfile.guardianEmail
        if (typeof pendingProfile?.guardianConsent === 'boolean') {
          sessionPayload.guardianConsent = pendingProfile.guardianConsent
        }

        // Step 2: Establish server session with Firestore-informed onboarding hints
        const sessionRes = await fetch('/api/auth/firebase-session', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify(sessionPayload),
        })
        if (!sessionRes.ok) {
          const errData = (await sessionRes.json().catch(() => ({}))) as { error?: string }
          throw new Error(errData.error || 'Unable to establish authenticated session.')
        }
        const sessionData = (await sessionRes.json()) as {
          user: User
          isAdminEmail: boolean
          hasTutorApplication?: boolean
          isVerifiedTutor?: boolean
        }

        const isTutorApplicantOrRole =
          effectiveIntendedRole === 'tutor' ||
          firestoreHasTutor ||
          Boolean(sessionData.hasTutorApplication)

        const exportRes = await fetch('/api/sync/export', {
          method: 'GET',
          cache: 'no-store',
          headers: { Authorization: `Bearer ${idToken}` },
        })
        const exportPayload = exportRes.ok ? ((await exportRes.json()) as SyncExportPayload) : null

        const onboardingHints: UserPrivateOnboardingHints | undefined = effectiveIntendedRole
          ? {
              intendedRole: effectiveIntendedRole,
              teachingType: teachingTypeHint,
              primarySubject: primarySubjectHint,
            }
          : undefined

        // Step 3: Ensure Firestore profile documents exist (preserving existing roles and tutor intent)
        await ensureFirebaseUserDocs({
          uid: fbUser.uid,
          user: {
            ...sessionData.user,
            emailVerified: isEmailVerified,
          },
          studentProfile: isTutorApplicantOrRole
            ? undefined
            : exportPayload?.studentProfile || buildStudentProfileFromHints(fbUser.uid, pendingProfile),
          isAdminEmail: sessionData.isAdminEmail,
          onboardingHints,
        })

        clearPendingProfile(fbUser.uid)
        setProfileError(null)

        if (!isEmailVerified) {
          let unverifiedHasApp = Boolean(
            sessionData.hasTutorApplication ||
              effectiveIntendedRole === 'tutor' ||
              firestoreHasTutor,
          )
          if (scoped.userPublic || scoped.userPrivate) {
            const hydrateRes = await fetch('/api/sync/hydrate', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({
                ...(scoped.userPublic?.fullName
                  ? { userPublic: { fullName: scoped.userPublic.fullName } }
                  : {}),
                ...(scoped.userPrivate ? { userPrivate: scoped.userPrivate } : {}),
              }),
            }).catch(() => null)
            if (hydrateRes?.ok) {
              const hydrateJson = (await hydrateRes.json().catch(() => ({}))) as {
                hasTutorApplication?: boolean
              }
              if (typeof hydrateJson.hasTutorApplication === 'boolean') {
                unverifiedHasApp = unverifiedHasApp || hydrateJson.hasTutorApplication
              }
            }
          }
          const unverifiedSession: AuthSessionResult = {
            user: {
              ...sessionData.user,
              emailVerified: false,
              accountStatus: 'pending_verification',
            },
            isAdminEmail: sessionData.isAdminEmail,
            hasTutorApplication: unverifiedHasApp,
            isVerifiedTutor: false,
            sessionChanged: false,
          }
          setResolvedSession(unverifiedSession)
          setAuthStatus('ready')
          return unverifiedSession
        }

        if (sessionData.isAdminEmail) {
          const publicForCleanup = await fetchPublicCatalogFromFirestore(true)
          await purgeLegacyDemoDocsFromFirestore({
            ...scoped,
            tutorReviews: publicForCleanup.tutorReviews,
            certificates: publicForCleanup.certificates,
          })
        }

        const APP_RANK: Record<string, number> = {
          draft: 1,
          info_required: 2,
          rejected: 2,
          submitted: 3,
          under_review: 4,
          approved: 5,
        }
        const hasNewerLocalTutorApp = Boolean(
          exportPayload &&
            exportPayload.tutorApplications.some((localApp) => {
              const isBlankDraft =
                localApp.status === 'draft' &&
                !localApp.idNumber?.trim() &&
                !localApp.residentialAddress?.trim() &&
                !localApp.qualificationsSummary?.trim() &&
                (!localApp.documents || localApp.documents.length === 0)
              if (isBlankDraft && (scoped.tutorApplications?.length || 0) > 0) {
                return false
              }
              const remote =
                scoped.tutorApplications?.find((r) => r.id === localApp.id) ||
                scoped.tutorApplications?.[0]
              if (!remote) return !isBlankDraft
              return (APP_RANK[localApp.status] ?? 0) > (APP_RANK[String(remote.status || 'draft')] ?? 0)
            }),
        )

        if (exportPayload && hasNewerLocalTutorApp) {
          await syncExportedSnapshotToFirestore(exportPayload, fbUser.uid, sessionData.isAdminEmail)
        }

        const hasScopedDocs =
          Boolean(scoped.userPublic) ||
          Boolean(scoped.userPrivate) ||
          Boolean(scoped.users && scoped.users.length > 0) ||
          (scoped.courses && scoped.courses.length > 0) ||
          (scoped.tutorProfiles && scoped.tutorProfiles.length > 0) ||
          (scoped.tutorApplications && scoped.tutorApplications.length > 0) ||
          (scoped.enrollments && scoped.enrollments.length > 0) ||
          (scoped.payments && scoped.payments.length > 0) ||
          (scoped.commissionAgreements && scoped.commissionAgreements.length > 0) ||
          (scoped.tutorEarnings && scoped.tutorEarnings.length > 0) ||
          (scoped.assessments && scoped.assessments.length > 0) ||
          (scoped.notifications && scoped.notifications.length > 0) ||
          (scoped.conversations && scoped.conversations.length > 0)

        const hydratePayload: Record<string, unknown> = {
          syncFromFirestore: true,
          ...(scoped.userPublic?.fullName ? { userPublic: { fullName: scoped.userPublic.fullName } } : {}),
          ...(scoped.userPrivate ? { userPrivate: scoped.userPrivate } : {}),
          ...(exportPayload && hasNewerLocalTutorApp
            ? {
                tutorApplications: exportPayload.tutorApplications.filter(
                  (a) => a.status !== 'approved' && !a.identityVerified && !a.qualificationsVerified,
                ),
              }
            : {}),
        }

        // Step 4: Hydrate server store authoritatively from Firestore REST & re-issue session cookie
        let hydratedUser: User | undefined
        let hydratedHasTutorApplication: boolean | undefined
        let hydratedIsVerifiedTutor: boolean | undefined
        let hydratedSessionChanged = false
        if (hasScopedDocs || isAdminEmail) {
          const hydrateRes = await fetch('/api/sync/hydrate', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify(hydratePayload),
          })
          if (hydrateRes.ok) {
            const hydrateJson = (await hydrateRes.json().catch(() => ({}))) as {
              user?: User
              hasTutorApplication?: boolean
              isVerifiedTutor?: boolean
              sessionChanged?: boolean
            }
            if (hydrateJson.user) hydratedUser = hydrateJson.user
            if (typeof hydrateJson.hasTutorApplication === 'boolean') {
              hydratedHasTutorApplication = hydrateJson.hasTutorApplication
            }
            if (typeof hydrateJson.isVerifiedTutor === 'boolean') {
              hydratedIsVerifiedTutor = hydrateJson.isVerifiedTutor
            }
            if (typeof hydrateJson.sessionChanged === 'boolean') {
              hydratedSessionChanged = hydrateJson.sessionChanged
            }
          }
        } else if (exportPayload) {
          await syncExportedSnapshotToFirestore(exportPayload, fbUser.uid, sessionData.isAdminEmail)
        }

        const resolvedUser = hydratedUser || sessionData.user
        const isVerifiedTutor = hydratedIsVerifiedTutor ?? sessionData.isVerifiedTutor ?? false

        const finalSession: AuthSessionResult = {
          user: resolvedUser,
          isAdminEmail: sessionData.isAdminEmail,
          hasTutorApplication: Boolean(
            hydratedHasTutorApplication ||
              sessionData.hasTutorApplication ||
              effectiveIntendedRole === 'tutor' ||
              firestoreHasTutor ||
              resolvedUser.roles.includes('tutor') ||
              (exportPayload && exportPayload.tutorApplications.length > 0) ||
              (scoped.tutorApplications && scoped.tutorApplications.length > 0),
          ),
          isVerifiedTutor,
          sessionChanged: hydratedSessionChanged,
        }
        setResolvedSession(finalSession)
        setAuthStatus('ready')
        return finalSession
      } catch (err) {
        setAuthStatus('error')
        throw err
      } finally {
        setProfileSyncing(false)
      }
    },
    [],
  )

  const refreshFromFirestore = useCallback(
    async (options?: {
      silent?: boolean
    }): Promise<(User & { isVerifiedTutor?: boolean; hasTutorApplication?: boolean }) | null> => {
      const fbUser = auth.currentUser
      if (!fbUser || !fbUser.emailVerified) return null
      const isAdminEmail = isConfiguredAdminEmail(fbUser.email) && fbUser.emailVerified === true
      const idToken = await fbUser.getIdToken()
      const hydrateRes = await fetch('/api/sync/hydrate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ syncFromFirestore: true }),
      })
      let updatedUser:
        | (User & { isVerifiedTutor?: boolean; hasTutorApplication?: boolean })
        | null = null
      let sessionChanged = false
      if (hydrateRes.ok) {
        const hydrateJson = (await hydrateRes.json().catch(() => ({}))) as {
          user?: User
          isVerifiedTutor?: boolean
          hasTutorApplication?: boolean
          sessionChanged?: boolean
        }
        sessionChanged = Boolean(hydrateJson.sessionChanged)
        if (hydrateJson.user) {
          updatedUser = {
            ...hydrateJson.user,
            isVerifiedTutor: Boolean(hydrateJson.isVerifiedTutor),
            hasTutorApplication: Boolean(hydrateJson.hasTutorApplication),
          }
          setResolvedSession({
            user: hydrateJson.user,
            isAdminEmail: isAdminEmail || hydrateJson.user.roles.includes('admin'),
            hasTutorApplication: Boolean(hydrateJson.hasTutorApplication),
            isVerifiedTutor: Boolean(hydrateJson.isVerifiedTutor),
            sessionChanged,
          })
        }
      }
      if (!options?.silent && sessionChanged) {
        routerRef.current.refresh()
      }
      return updatedUser
    },
    [],
  )

  const signInWithGoogle = useCallback(
    async (intendedRole?: 'student' | 'tutor', hints?: GoogleSignupHints) => {
      explicitAuthInFlightRef.current = true
      setProfileError(null)
      try {
        const cred = await signInWithPopup(auth, googleProvider)
        const isAdminEmail = isConfiguredAdminEmail(cred.user.email) && cred.user.emailVerified === true

        if (!isAdminEmail && (intendedRole === 'student' || intendedRole === 'tutor')) {
          const existing = await checkExistingFirebaseAccountRole(
            cred.user.uid,
            cred.user.emailVerified,
          )
          if (existing.exists && !existing.roles.includes('admin')) {
            if (intendedRole === 'tutor' && !existing.hasTutorRecord) {
              syncedUidRef.current = null
              setResolvedSession(null)
              setAuthStatus('unauthenticated')
              await signOut(auth).catch(() => {})
              throw new AccountRoleConflictError(
                'This Google email is already registered as a student account. Student and tutor accounts must use separate email addresses.',
              )
            }
            if (intendedRole === 'student' && existing.hasTutorRecord) {
              syncedUidRef.current = null
              setResolvedSession(null)
              setAuthStatus('unauthenticated')
              await signOut(auth).catch(() => {})
              throw new AccountRoleConflictError(
                'This Google email is already registered as a tutor account. Student and tutor accounts must use separate email addresses.',
              )
            }
          }
        }

        syncedUidRef.current = cred.user.uid
        try {
          const session = await hydrateForUser(cred.user, intendedRole, hints)
          setAuthReady(true)
          return session
        } catch (err) {
          syncedUidRef.current = null
          lastSyncedTokenRef.current = null
          setResolvedSession(null)
          await signOut(auth).catch(() => {})
          setAuthStatus('unauthenticated')
          throw err
        }
      } finally {
        explicitAuthInFlightRef.current = false
      }
    },
    [hydrateForUser],
  )

  const registerWithEmailPassword = useCallback(
    async (input: EmailRegistrationInput): Promise<EmailRegistrationResult> => {
      explicitAuthInFlightRef.current = true
      setProfileError(null)
      try {
        const cred = await createUserWithEmailAndPassword(
          auth,
          input.email.trim(),
          input.password,
        )
        const pendingProfile: PendingOnboardingProfile = {
          intendedRole: input.intendedRole,
          fullName: input.fullName.trim(),
          phone: input.phone?.trim() || undefined,
          educationLevel: input.educationLevel,
          isMinor: input.isMinor,
          guardianName: input.guardianName?.trim() || undefined,
          guardianRelationship: input.guardianRelationship?.trim() || undefined,
          guardianPhone: input.guardianPhone?.trim() || undefined,
          guardianEmail: input.guardianEmail?.trim() || undefined,
          guardianConsent: input.guardianConsent,
          teachingType: input.teachingType,
          primarySubject: input.primarySubject?.trim() || undefined,
          createdAt: Date.now(),
        }
        savePendingProfile(cred.user.uid, pendingProfile)

        await updateProfile(cred.user, { displayName: input.fullName.trim() }).catch(() => {})
        await sendEmailVerification(cred.user, {
          url: `${window.location.origin}/verify-email`,
        }).catch((verifyErr) => {
          console.warn('[Auth] Initial verification email warning:', verifyErr)
        })

        syncedUidRef.current = cred.user.uid
        try {
          const session = await hydrateForUser(
            cred.user,
            input.intendedRole,
            {
              fullName: input.fullName,
              phone: input.phone,
              teachingType: input.teachingType,
              primarySubject: input.primarySubject,
            },
            pendingProfile,
          )
          setAuthReady(true)
          return {
            needsEmailVerification: !cred.user.emailVerified,
            profileSynced: true,
            session,
          }
        } catch (syncErr) {
          const errMsg =
            syncErr instanceof Error && syncErr.message
              ? syncErr.message
              : 'Your account was created, but we could not finish saving your profile yet. Please retry setup.'
          setProfileError(errMsg)
          setAuthStatus('error')
          setAuthReady(true)
          return {
            needsEmailVerification: !cred.user.emailVerified,
            profileSynced: false,
            profileError: errMsg,
          }
        }
      } finally {
        explicitAuthInFlightRef.current = false
      }
    },
    [hydrateForUser],
  )

  const loginWithEmailPassword = useCallback(
    async (email: string, password: string): Promise<EmailLoginResult> => {
      explicitAuthInFlightRef.current = true
      setProfileError(null)
      const trimmedEmail = email.trim()
      try {
        try {
          const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password)
          await cred.user.reload().catch(() => {})
          syncedUidRef.current = cred.user.uid
          const session = await hydrateForUser(cred.user)
          setAuthReady(true)
          const needsVerify = !cred.user.emailVerified
          return {
            needsEmailVerification: needsVerify,
            session,
          }
        } catch (fbErr) {
          const code = getFirebaseErrorCode(fbErr)
          if (
            code === 'auth/user-not-found' ||
            code === 'auth/invalid-credential' ||
            code === 'auth/wrong-password'
          ) {
            const legacyRes = await fetch('/api/auth/login', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ email: trimmedEmail, password }),
            })
            const legacyData = (await legacyRes.json().catch(() => ({}))) as {
              error?: string
              code?: string
              user?: User
              hasTutorApplication?: boolean
              isVerifiedTutor?: boolean
            }
            if (legacyRes.status === 403 && legacyData.code === 'EMAIL_NOT_VERIFIED') {
              throw new Error(
                legacyData.error ||
                  'Please verify your email address before signing in. Check your inbox for the verification link.',
              )
            }
            if (!legacyRes.ok || !legacyData.user) {
              throw new Error('Incorrect email or password. Please check your credentials and try again.')
            }
            const legacySession: AuthSessionResult = {
              user: legacyData.user,
              isAdminEmail: legacyData.user.roles.includes('admin'),
              hasTutorApplication: Boolean(legacyData.hasTutorApplication),
              isVerifiedTutor: Boolean(legacyData.isVerifiedTutor),
            }
            setResolvedSession(legacySession)
            setAuthStatus('ready')
            setAuthReady(true)
            return {
              needsEmailVerification: false,
              session: legacySession,
            }
          }
          throw fbErr
        }
      } finally {
        explicitAuthInFlightRef.current = false
      }
    },
    [hydrateForUser],
  )

  const resendVerificationEmail = useCallback(async () => {
    const fbUser = auth.currentUser
    if (!fbUser) {
      throw new Error('Please sign in first to resend the verification email.')
    }
    await fbUser.reload().catch(() => {})
    if (fbUser.emailVerified) return
    await sendEmailVerification(fbUser, {
      url: `${window.location.origin}/verify-email`,
    })
  }, [])

  const retryProfileSync = useCallback(async (): Promise<AuthSessionResult | null> => {
    const fbUser = auth.currentUser
    if (!fbUser) return null
    await fbUser.reload().catch(() => {})
    syncedUidRef.current = fbUser.uid
    const session = await hydrateForUser(fbUser)
    routerRef.current.refresh()
    return session
  }, [hydrateForUser])

  const refreshVerificationAndSync = useCallback(async () => {
    const fbUser = auth.currentUser
    if (!fbUser) {
      throw new Error('Please sign in to verify your account status.')
    }
    await fbUser.reload()
    await fbUser.getIdToken(true)
    setFirebaseUser(auth.currentUser)
    if (!fbUser.emailVerified) {
      return { verified: false }
    }
    syncedUidRef.current = fbUser.uid
    const session = await hydrateForUser(fbUser)
    return {
      verified: true,
      session,
    }
  }, [hydrateForUser])

  const sendPasswordReset = useCallback(async (email: string) => {
    const trimmed = email.trim()
    await sendPasswordResetEmail(auth, trimmed, {
      url: `${window.location.origin}/login`,
    })
  }, [])

  const confirmPasswordResetCode = useCallback(async (oobCode: string, newPassword: string) => {
    await verifyPasswordResetCode(auth, oobCode)
    await confirmPasswordReset(auth, oobCode, newPassword)
  }, [])

  const signOutFirebase = useCallback(async () => {
    syncedUidRef.current = null
    lastSyncedTokenRef.current = null
    setResolvedSession(null)
    setProfileError(null)
    setAuthStatus('unauthenticated')
    await signOut(auth)
  }, [])

  useEffect(() => {
    void testConnection()

    const isAuthFormRoute = (pathname: string) =>
      pathname === '/login' ||
      pathname.startsWith('/register') ||
      pathname === '/forgot-password' ||
      pathname === '/reset-password' ||
      pathname === '/verify-email'

    const isPublicCatalogRoute = (pathname: string) =>
      pathname === '/' ||
      pathname.startsWith('/explore') ||
      pathname.startsWith('/tutors') ||
      pathname.startsWith('/courses')

    // Hydrate public catalog once on boot via server-side Firestore REST (only refresh UI if catalog changed)
    if (
      !bootCatalogHydratedRef.current &&
      typeof window !== 'undefined' &&
      isPublicCatalogRoute(window.location.pathname)
    ) {
      bootCatalogHydratedRef.current = true
      void (async () => {
        try {
          const res = await fetch('/api/sync/hydrate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ syncPublicCatalog: true }),
          })
          if (res.ok && isPublicCatalogRoute(window.location.pathname)) {
            const data = (await res.json().catch(() => ({}))) as { catalogChanged?: boolean }
            if (data.catalogChanged) {
              routerRef.current.refresh()
            }
          }
        } catch {
          // Non-fatal on initial boot before data is seeded
        }
      })()
    }

    const unsubscribe = onIdTokenChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser)
      try {
        if (!fbUser) {
          syncedUidRef.current = null
          lastSyncedTokenRef.current = null
          setResolvedSession(null)
          setProfileError(null)
          setAuthStatus('unauthenticated')
          return
        }
        if (explicitAuthInFlightRef.current) return

        if (!fbUser.emailVerified) {
          if (syncedUidRef.current !== fbUser.uid) {
            syncedUidRef.current = fbUser.uid
            setAuthStatus('authenticated')
            try {
              await hydrateForUser(fbUser)
            } catch (err) {
              console.error('Unverified Firebase profile recovery check error:', err)
              setAuthStatus('error')
              setProfileError(
                'We could not complete your profile setup yet. Use Retry Profile Setup below.',
              )
            }
          }
          return
        }

        if (syncedUidRef.current !== fbUser.uid) {
          syncedUidRef.current = fbUser.uid
          setAuthStatus('authenticated')
          try {
            const prevSession = resolvedSessionRef.current
            const hydrated = await hydrateForUser(fbUser)
            const currentPath = typeof window !== 'undefined' ? window.location.pathname : ''
            if (currentPath && hydrated.user.roles.includes('admin')) {
              if (currentPath.startsWith('/student')) {
                routerRef.current.replace('/admin/dashboard')
                return
              }
            } else if (currentPath && !hydrated.user.roles.includes('admin')) {
              const isTutorAccount =
                hydrated.isVerifiedTutor ||
                hydrated.hasTutorApplication ||
                hydrated.user.roles.includes('tutor') ||
                hydrated.user.activeRole === 'tutor'
              if (currentPath.startsWith('/student') && isTutorAccount) {
                routerRef.current.replace(
                  hydrated.isVerifiedTutor ? '/tutor/dashboard' : '/tutor/application',
                )
                return
              }
              if (currentPath.startsWith('/tutor/application') && hydrated.isVerifiedTutor) {
                routerRef.current.replace('/tutor/dashboard')
                return
              }
            }
            const roleChanged =
              Boolean(prevSession) &&
              (prevSession!.user.id !== hydrated.user.id ||
                prevSession!.user.activeRole !== hydrated.user.activeRole ||
                prevSession!.isVerifiedTutor !== hydrated.isVerifiedTutor ||
                prevSession!.hasTutorApplication !== hydrated.hasTutorApplication)
            if (
              (hydrated.sessionChanged || roleChanged) &&
              (!currentPath || !isAuthFormRoute(currentPath))
            ) {
              routerRef.current.refresh()
            }
          } catch (err) {
            console.error('Firebase session sync error:', err)
            setAuthStatus('error')
            setProfileError(
              err instanceof Error
                ? err.message
                : 'Unable to sync your profile with Cloud Firestore.',
            )
          }
        } else {
          try {
            const freshToken = await fbUser.getIdToken()
            if (freshToken && freshToken !== lastSyncedTokenRef.current) {
              lastSyncedTokenRef.current = freshToken
              await fetch('/api/auth/firebase-session', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${freshToken}`,
                },
                body: '{}',
              })
            }
          } catch (err) {
            console.error('Firebase token refresh sync error:', err)
          }
        }
      } finally {
        if (!explicitAuthInFlightRef.current) {
          setAuthReady(true)
        }
      }
    })

    return () => unsubscribe()
  }, [hydrateForUser])

  return (
    <FirebaseContext.Provider
      value={{
        firebaseUser,
        authStatus,
        authReady,
        profileSyncing,
        profileError,
        resolvedSession,
        clearProfileError,
        signInWithGoogle,
        registerWithEmailPassword,
        loginWithEmailPassword,
        resendVerificationEmail,
        refreshVerificationAndSync,
        retryProfileSync,
        sendPasswordReset,
        confirmPasswordResetCode,
        signOutFirebase,
        scheduleSyncToFirestore,
        syncNowToFirestore,
        refreshFromFirestore,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  )
}

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext)
  if (!ctx) {
    throw new Error('useFirebase must be used inside FirebaseProvider.')
  }
  return ctx
}
