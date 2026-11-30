'use client'

import { useRouter } from 'next/navigation'
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { onIdTokenChanged, signInWithPopup, signOut, type User as FirebaseUser } from 'firebase/auth'
import { auth, googleProvider, testConnection } from '@/lib/firebase/client'
import {
  checkExistingFirebaseAccountRole,
  ensureFirebaseUserDocs,
  fetchPublicCatalogFromFirestore,
  fetchUserScopedFromFirestore,
  purgeLegacyDemoDocsFromFirestore,
  syncExportedSnapshotToFirestore,
  type SyncExportPayload,
} from '@/lib/firebase/repository'
import type { TutorApplication, User } from '@/lib/types'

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

interface FirebaseContextValue {
  firebaseUser: FirebaseUser | null
  authReady: boolean
  signInWithGoogle: (
    intendedRole?: 'student' | 'tutor',
    hints?: GoogleSignupHints,
  ) => Promise<{
    user: User
    isAdminEmail: boolean
    hasTutorApplication: boolean
    isVerifiedTutor: boolean
  }>
  signOutFirebase: () => Promise<void>
  syncNowToFirestore: () => Promise<void>
  refreshFromFirestore: () => Promise<(User & { isVerifiedTutor?: boolean }) | null>
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null)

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
  const [authReady, setAuthReady] = useState(false)
  const syncedUidRef = useRef<string | null>(null)
  const lastSyncedTokenRef = useRef<string | null>(null)
  const popupAuthInFlightRef = useRef(false)
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const rawFetchRef = useRef<typeof window.fetch | null>(null)

  const syncNowToFirestore = useCallback(async () => {
    const fbUser = auth.currentUser
    if (!fbUser || !fbUser.emailVerified) return
    const nativeFetch = rawFetchRef.current || window.fetch.bind(window)
    const idToken = await fbUser.getIdToken()
    const exportRes = await nativeFetch('/api/sync/export', {
      method: 'GET',
      cache: 'no-store',
      headers: { Authorization: `Bearer ${idToken}` },
    })
    if (!exportRes.ok) return
    const snapshot = (await exportRes.json()) as SyncExportPayload
    const isAdminUser =
      fbUser.email?.toLowerCase() === 'nexustech8601@gmail.com' ||
      snapshot.currentUser.roles.includes('admin')
    await syncExportedSnapshotToFirestore(snapshot, fbUser.uid, isAdminUser)
  }, [])

  const hydrateForUser = useCallback(
    async (
      fbUser: FirebaseUser,
      intendedRole?: 'student' | 'tutor',
      hints?: GoogleSignupHints,
    ) => {
      const nativeFetch = rawFetchRef.current || window.fetch.bind(window)
      const idToken = await fbUser.getIdToken()
      lastSyncedTokenRef.current = idToken
      const sessionPayload: Record<string, unknown> = {}
      if (intendedRole) sessionPayload.intendedRole = intendedRole
      if (hints?.fullName?.trim()) sessionPayload.fullName = hints.fullName.trim()
      if (hints?.phone?.trim()) sessionPayload.phone = hints.phone.trim()
      if (hints?.teachingType) sessionPayload.teachingType = hints.teachingType
      if (hints?.primarySubject?.trim()) sessionPayload.primarySubject = hints.primarySubject.trim()

      const sessionRes = await nativeFetch('/api/auth/firebase-session', {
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

      const exportRes = await nativeFetch('/api/sync/export', {
        method: 'GET',
        cache: 'no-store',
        headers: { Authorization: `Bearer ${idToken}` },
      })
      const exportPayload = exportRes.ok ? ((await exportRes.json()) as SyncExportPayload) : null

      await ensureFirebaseUserDocs({
        uid: fbUser.uid,
        user: sessionData.user,
        studentProfile: exportPayload?.studentProfile,
        isAdminEmail: sessionData.isAdminEmail,
      })

      const scoped = await fetchUserScopedFromFirestore(fbUser.uid, sessionData.isAdminEmail)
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

      // If this user has a newly created or more advanced local tutor application not yet saved in Firestore,
      // write it to Firestore right away before hydrating so Firestore stays the source of truth.
      if (exportPayload && hasNewerLocalTutorApp) {
        await syncExportedSnapshotToFirestore(exportPayload, fbUser.uid, sessionData.isAdminEmail)
      }

      const hasScopedDocs =
        Boolean(scoped.userPublic) ||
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

      const hydratePayload =
        exportPayload && hasNewerLocalTutorApp
          ? {
              ...scoped,
              tutorApplications: [
                ...(scoped.tutorApplications || []).filter(
                  (r) => !exportPayload.tutorApplications.some((l) => l.id === r.id),
                ),
                ...exportPayload.tutorApplications,
              ],
            }
          : scoped

      let hydratedUser: User | undefined
      let hydratedHasTutorApplication: boolean | undefined
      let hydratedIsVerifiedTutor: boolean | undefined
      if (hasScopedDocs) {
        const hydrateRes = await nativeFetch('/api/sync/hydrate', {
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
          }
          if (hydrateJson.user) hydratedUser = hydrateJson.user
          if (typeof hydrateJson.hasTutorApplication === 'boolean') {
            hydratedHasTutorApplication = hydrateJson.hasTutorApplication
          }
          if (typeof hydrateJson.isVerifiedTutor === 'boolean') {
            hydratedIsVerifiedTutor = hydrateJson.isVerifiedTutor
          }
        }
      } else if (exportPayload) {
        // Persist initial settings/user docs when Firestore has no records yet
        await syncExportedSnapshotToFirestore(exportPayload, fbUser.uid, sessionData.isAdminEmail)
      }

      const resolvedUser = hydratedUser || sessionData.user
      const isVerifiedTutor = hydratedIsVerifiedTutor ?? sessionData.isVerifiedTutor ?? false

      return {
        user: resolvedUser,
        isAdminEmail: sessionData.isAdminEmail,
        hasTutorApplication: Boolean(
          hydratedHasTutorApplication ||
            sessionData.hasTutorApplication ||
            resolvedUser.roles.includes('tutor') ||
            (exportPayload && exportPayload.tutorApplications.length > 0) ||
            (scoped.tutorApplications && scoped.tutorApplications.length > 0),
        ),
        isVerifiedTutor,
      }
    },
    [],
  )

  const refreshFromFirestore = useCallback(async (): Promise<
    (User & { isVerifiedTutor?: boolean }) | null
  > => {
    const fbUser = auth.currentUser
    if (!fbUser || !fbUser.emailVerified) return null
    const isAdminEmail = fbUser.email?.toLowerCase() === 'nexustech8601@gmail.com'
    const nativeFetch = rawFetchRef.current || window.fetch.bind(window)
    const idToken = await fbUser.getIdToken()
    const scoped = await fetchUserScopedFromFirestore(fbUser.uid, isAdminEmail)
    const hydrateRes = await nativeFetch('/api/sync/hydrate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(scoped),
    })
    let updatedUser: (User & { isVerifiedTutor?: boolean }) | null = null
    if (hydrateRes.ok) {
      const hydrateJson = (await hydrateRes.json().catch(() => ({}))) as {
        user?: User
        isVerifiedTutor?: boolean
      }
      if (hydrateJson.user) {
        updatedUser = {
          ...hydrateJson.user,
          isVerifiedTutor: Boolean(hydrateJson.isVerifiedTutor),
        }
      }
    }
    routerRef.current.refresh()
    return updatedUser
  }, [])

  const signInWithGoogle = useCallback(
    async (intendedRole?: 'student' | 'tutor', hints?: GoogleSignupHints) => {
      popupAuthInFlightRef.current = true
      try {
        const cred = await signInWithPopup(auth, googleProvider)
        const isAdminEmail = cred.user.email?.toLowerCase() === 'nexustech8601@gmail.com'

        if (!isAdminEmail && (intendedRole === 'student' || intendedRole === 'tutor')) {
          const existing = await checkExistingFirebaseAccountRole(cred.user.uid)
          if (existing.exists && !existing.roles.includes('admin')) {
            if (intendedRole === 'tutor' && !existing.hasTutorRecord) {
              syncedUidRef.current = null
              await signOut(auth).catch(() => {})
              throw new AccountRoleConflictError(
                'This Google email is already registered as a student account. Student and tutor accounts must use separate email addresses.',
              )
            }
            if (intendedRole === 'student' && existing.hasTutorRecord) {
              syncedUidRef.current = null
              await signOut(auth).catch(() => {})
              throw new AccountRoleConflictError(
                'This Google email is already registered as a tutor account. Student and tutor accounts must use separate email addresses.',
              )
            }
          }
        }

        syncedUidRef.current = cred.user.uid
        try {
          return await hydrateForUser(cred.user, intendedRole, hints)
        } catch (err) {
          syncedUidRef.current = null
          lastSyncedTokenRef.current = null
          await signOut(auth).catch(() => {})
          throw err
        }
      } finally {
        popupAuthInFlightRef.current = false
      }
    },
    [hydrateForUser],
  )

  const signOutFirebase = useCallback(async () => {
    syncedUidRef.current = null
    lastSyncedTokenRef.current = null
    await signOut(auth)
  }, [])

  useEffect(() => {
    void testConnection()

    // Hydrate public catalog on boot
    void (async () => {
      try {
        const publicData = await fetchPublicCatalogFromFirestore()
        if (
          (publicData.courses && publicData.courses.length > 0) ||
          (publicData.tutorProfiles && publicData.tutorProfiles.length > 0) ||
          publicData.settings
        ) {
          const nativeFetch = rawFetchRef.current || window.fetch.bind(window)
          const res = await nativeFetch('/api/sync/hydrate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(publicData),
          })
          if (res.ok) {
            routerRef.current.refresh()
          }
        }
      } catch {
        // Non-fatal on initial boot before data is seeded
      }
    })()

    const unsubscribe = onIdTokenChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser)
      setAuthReady(true)
      if (!fbUser) {
        syncedUidRef.current = null
        lastSyncedTokenRef.current = null
        return
      }
      if (!fbUser.emailVerified) return
      if (popupAuthInFlightRef.current) return
      if (syncedUidRef.current !== fbUser.uid) {
        syncedUidRef.current = fbUser.uid
        try {
          const hydrated = await hydrateForUser(fbUser)
          routerRef.current.refresh()
          if (typeof window !== 'undefined' && !hydrated.user.roles.includes('admin')) {
            if (
              window.location.pathname.startsWith('/student') &&
              (hydrated.isVerifiedTutor ||
                hydrated.hasTutorApplication ||
                hydrated.user.roles.includes('tutor') ||
                hydrated.user.activeRole === 'tutor')
            ) {
              window.location.replace(
                hydrated.isVerifiedTutor ? '/tutor/dashboard' : '/tutor/application',
              )
            } else if (
              window.location.pathname.startsWith('/tutor/application') &&
              hydrated.isVerifiedTutor
            ) {
              window.location.replace('/tutor/dashboard')
            }
          }
        } catch (err) {
          console.error('Firebase session sync error:', err)
        }
      } else {
        try {
          const freshToken = await fbUser.getIdToken()
          if (freshToken && freshToken !== lastSyncedTokenRef.current) {
            lastSyncedTokenRef.current = freshToken
            const nativeFetch = rawFetchRef.current || window.fetch.bind(window)
            await nativeFetch('/api/auth/firebase-session', {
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
    })

    return () => unsubscribe()
  }, [hydrateForUser])

  useEffect(() => {
    if (typeof window === 'undefined') return
    if (!rawFetchRef.current) {
      rawFetchRef.current = window.fetch.bind(window)
    }
    const originalFetch = rawFetchRef.current

    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await originalFetch(input, init)
      try {
        const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
        const method = (init?.method || 'GET').toUpperCase()
        const isApiMutation =
          urlStr.startsWith('/api/') &&
          !urlStr.startsWith('/api/sync/') &&
          urlStr !== '/api/auth/logout' &&
          ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)

        if (isApiMutation && response.ok && auth.currentUser?.emailVerified) {
          if (syncTimerRef.current) clearTimeout(syncTimerRef.current)
          syncTimerRef.current = setTimeout(() => {
            void syncNowToFirestore().catch((err) => {
              console.error('Firestore write-through sync failed:', err)
            })
          }, 250)
        }
      } catch {
        // Ignore fetch hook inspection errors
      }
      return response
    }

    return () => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current)
      window.fetch = originalFetch
    }
  }, [syncNowToFirestore])

  return (
    <FirebaseContext.Provider
      value={{
        firebaseUser,
        authReady,
        signInWithGoogle,
        signOutFirebase,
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
