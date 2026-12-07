import { NextRequest, NextResponse } from 'next/server'
import { isTrustedAdminIdentity } from '@/lib/auth/admin-config'
import {
  buildSessionCookieHeader,
  getRawFirebaseToken,
  getSessionCookieToken,
  sanitizeUser,
  signSessionToken,
  verifySessionToken,
} from '@/lib/server/auth'
import {
  getAuthenticatedUser,
  getTutorApplicationForUser,
  getUserIdsSet,
  hydrateStoreFromFirestore,
  isAdminUser,
  isVerifiedTutorAccount,
  upsertFirebaseUser,
} from '@/lib/server/domain'
import { verifyFirebaseIdToken } from '@/lib/server/firebase-token'
import {
  fetchAuthoritativeUserDataFromFirestore,
  fetchPublicCatalogFromFirestoreRest,
} from '@/lib/server/firestore-rest'
import { getStore } from '@/lib/server/store'
import type { User } from '@/lib/types'

function detectUntrustedEscalationAttempt(
  payload: Record<string, unknown>,
  user: User | null,
): string | null {
  if (isAdminUser(user)) return null

  const store = getStore()
  const uidSet = getUserIdsSet(user)

  if (payload.settings && typeof payload.settings === 'object' && Object.keys(payload.settings).length > 0) {
    return 'Platform settings cannot be modified from client sync payloads.'
  }
  if (Array.isArray(payload.users) && payload.users.length > 0) {
    return 'User directory cannot be injected from client sync payloads.'
  }

  const protectedCollections = [
    'enrollments',
    'payments',
    'tutorEarnings',
    'commissionAgreements',
    'paymentAgreementAcceptances',
    'assessments',
    'assessmentAttempts',
    'certificates',
  ] as const
  for (const key of protectedCollections) {
    const val = payload[key]
    if (Array.isArray(val) && val.length > 0) {
      return `Protected ${key} records cannot be forged via client sync.`
    }
  }

  if (payload.userPublic && typeof payload.userPublic === 'object') {
    const pub = payload.userPublic as { roles?: unknown; isSuspended?: unknown }
    if (Array.isArray(pub.roles)) {
      if (pub.roles.includes('admin')) {
        return 'Administrator role cannot be self-assigned via client sync.'
      }
      if (pub.roles.includes('tutor')) {
        const priv =
          payload.userPrivate && typeof payload.userPrivate === 'object'
            ? (payload.userPrivate as { intendedRole?: string })
            : undefined
        const hasTutorEvidence = Boolean(
          user &&
            (user.roles.includes('tutor') ||
              user.activeRole === 'tutor' ||
              priv?.intendedRole === 'tutor' ||
              store.tutorApplications.some((a) => uidSet.has(a.userId)) ||
              store.tutorProfiles.some((t) => uidSet.has(t.userId))),
        )
        if (!hasTutorEvidence) {
          return 'Tutor role cannot be self-assigned without an existing tutor application.'
        }
      }
    }
    if (user?.isSuspended && pub.isSuspended === false) {
      return 'Suspended accounts cannot self-reinstate via client sync.'
    }
  }

  if (Array.isArray(payload.tutorApplications)) {
    for (const raw of payload.tutorApplications as Array<Record<string, unknown>>) {
      if (
        raw.status === 'approved' ||
        raw.identityVerified === true ||
        raw.qualificationsVerified === true
      ) {
        return 'Tutor verification approval cannot be self-asserted via client sync.'
      }
    }
  }

  if (Array.isArray(payload.tutorProfiles)) {
    for (const raw of payload.tutorProfiles as Array<Record<string, unknown>>) {
      if (raw.verified === true) {
        return 'Verified tutor profiles cannot be self-asserted via client sync.'
      }
    }
  }

  if (!user) {
    for (const pubKey of ['courses', 'tutorProfiles', 'tutorReviews', 'tutorApplications'] as const) {
      const arr = payload[pubKey]
      if (Array.isArray(arr) && arr.length > 0) {
        return `Unauthenticated ${pubKey} injection is not permitted.`
      }
    }
  }

  return null
}

export async function POST(req: NextRequest) {
  try {
    const payload = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const rawCookie = await getSessionCookieToken(req)
    const prevSession = rawCookie ? verifySessionToken(rawCookie) : null
    let user = await getAuthenticatedUser(req)

    const authHeader = req.headers.get('authorization') || ''
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
    const headerFbToken = bearer && bearer.split('.').length === 3 ? bearer : ''
    const cookieFbToken = !headerFbToken ? (await getRawFirebaseToken(req)) || '' : ''
    const idToken = headerFbToken || cookieFbToken

    let decodedFirebase: Awaited<ReturnType<typeof verifyFirebaseIdToken>> | null = null
    if (headerFbToken) {
      try {
        decodedFirebase = await verifyFirebaseIdToken(headerFbToken, { allowUnverified: true })
      } catch {
        if (!user) {
          return NextResponse.json({ error: 'Invalid Firebase authentication token.' }, { status: 401 })
        }
        decodedFirebase = null
      }
    } else if (cookieFbToken) {
      try {
        decodedFirebase = await verifyFirebaseIdToken(cookieFbToken, { allowUnverified: true })
      } catch {
        decodedFirebase = null
      }
    }

    if (!user && decodedFirebase) {
      const priv =
        payload.userPrivate && typeof payload.userPrivate === 'object'
          ? (payload.userPrivate as {
              intendedRole?: 'student' | 'tutor'
              teachingType?: 'Academic School' | 'University / Tertiary' | 'Coding / Skills' | 'Languages'
              primarySubject?: string
              phone?: string
            })
          : undefined
      const pub =
        payload.userPublic && typeof payload.userPublic === 'object'
          ? (payload.userPublic as { fullName?: string })
          : undefined
      const inferredIntendedRole =
        priv?.intendedRole === 'tutor' ||
        (Array.isArray(payload.tutorApplications) && payload.tutorApplications.length > 0)
          ? ('tutor' as const)
          : priv?.intendedRole
      user = upsertFirebaseUser({
        uid: decodedFirebase.uid,
        email: decodedFirebase.email,
        fullName: pub?.fullName || decodedFirebase.name,
        phone: priv?.phone,
        emailVerified: decodedFirebase.emailVerified,
        intendedRole: inferredIntendedRole,
        teachingType: priv?.teachingType,
        primarySubject: priv?.primarySubject,
      })
    }

    const escalationReason = detectUntrustedEscalationAttempt(payload, user)
    if (escalationReason) {
      return NextResponse.json({ error: escalationReason }, { status: 403 })
    }

    const storeBefore = getStore()
    const beforeCoursesCount = storeBefore.courses.length
    const beforeTutorsCount = storeBefore.tutorProfiles.length
    const beforeReviewsCount = storeBefore.tutorReviews.length

    let catalogChanged = false
    if (payload.syncPublicCatalog === true || (!user && Object.keys(payload).length === 0)) {
      const publicCatalog = await fetchPublicCatalogFromFirestoreRest()
      if (publicCatalog) {
        hydrateStoreFromFirestore({ payload: publicCatalog, user, trustedServerSync: true })
        const storeAfter = getStore()
        catalogChanged =
          storeAfter.courses.length !== beforeCoursesCount ||
          storeAfter.tutorProfiles.length !== beforeTutorsCount ||
          storeAfter.tutorReviews.length !== beforeReviewsCount
      }
    }

    if (user && idToken && decodedFirebase) {
      const isAdminEmail = isTrustedAdminIdentity({
        email: decodedFirebase.email,
        uid: decodedFirebase.uid,
        emailVerified: decodedFirebase.emailVerified,
      })
      if (isAdminEmail && !user.roles.includes('admin')) {
        user.roles = Array.from(new Set([...user.roles.filter((r) => r !== 'student'), 'admin']))
        if (user.activeRole === 'student') user.activeRole = 'admin'
      }
      const authoritative = await fetchAuthoritativeUserDataFromFirestore({
        uid: decodedFirebase.uid,
        idToken,
        isAdminEmail,
        emailVerified: decodedFirebase.emailVerified,
      })
      if (authoritative) {
        if (authoritative.isFirestoreAdmin && decodedFirebase.emailVerified) {
          user.roles = Array.from(
            new Set([...user.roles.filter((r) => r !== 'student'), 'admin']),
          )
          if (user.activeRole === 'student') user.activeRole = 'admin'
        }
        hydrateStoreFromFirestore({
          payload: authoritative.payload,
          user,
          trustedServerSync: true,
        })
      }
    }

    // Apply safe client hints / admin payloads after Firestore REST authoritative sync
    const hasClientHintFields = Object.keys(payload).some(
      (k) => k !== 'syncPublicCatalog' && k !== 'syncFromFirestore',
    )
    if (hasClientHintFields) {
      hydrateStoreFromFirestore({
        payload,
        user,
        trustedServerSync: isAdminUser(user),
      })
    }

    if (user) {
      const tutorApp = getTutorApplicationForUser(user.id, user.firebaseUid)
      const isVerifiedTutor = isVerifiedTutorAccount(user)
      const hasTutorApplication = Boolean(
        !user.roles.includes('admin') &&
          (tutorApp || ((user.roles.includes('tutor') || user.activeRole === 'tutor') && !isVerifiedTutor)),
      )
      const refreshedToken = signSessionToken(user.id, user.activeRole, undefined, {
        email: user.email,
        fullName: user.fullName,
        phone: user.phone || tutorApp?.phone,
        roles: user.roles,
        emailVerified: user.emailVerified,
        isVerifiedTutor,
        ...(hasTutorApplication && !user.roles.includes('admin') && !user.roles.includes('tutor')
          ? {
              intendedRole: 'tutor' as const,
              teachingType: tutorApp?.teachingType,
              primarySubject: tutorApp?.subjects[0],
              applicationId: tutorApp?.id,
              applicationStatus: tutorApp?.status,
            }
          : {}),
      })
      const sessionChanged =
        !prevSession ||
        prevSession.userId !== user.id ||
        prevSession.activeRole !== user.activeRole ||
        Boolean(prevSession.emailVerified) !== Boolean(user.emailVerified) ||
        Boolean(prevSession.isVerifiedTutor) !== isVerifiedTutor ||
        (prevSession.roles || []).join(',') !== user.roles.join(',') ||
        prevSession.applicationStatus !== tutorApp?.status

      const res = NextResponse.json({
        ok: true,
        user: sanitizeUser(user),
        isAdminEmail: isAdminUser(user),
        hasTutorApplication,
        isVerifiedTutor,
        sessionChanged,
        catalogChanged,
      })
      res.headers.set('Set-Cookie', buildSessionCookieHeader(refreshedToken, req))
      return res
    }

    return NextResponse.json({ ok: true, catalogChanged, sessionChanged: false })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to hydrate store.' },
      { status: 400 },
    )
  }
}
