import { NextRequest, NextResponse } from 'next/server'
import { buildSessionCookieHeader, sanitizeUser, signSessionToken } from '@/lib/server/auth'
import {
  getAuthenticatedUser,
  getTutorApplicationForUser,
  hydrateStoreFromFirestore,
  isVerifiedTutorAccount,
  upsertFirebaseUser,
} from '@/lib/server/domain'
import { verifyFirebaseIdToken } from '@/lib/server/firebase-token'

export async function POST(req: NextRequest) {
  try {
    const payload = (await req.json()) as Record<string, unknown>
    let user = await getAuthenticatedUser(req)

    const authHeader = req.headers.get('authorization') || ''
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
    if (!user && idToken) {
      const decoded = await verifyFirebaseIdToken(idToken, { allowUnverified: true })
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
          ? (payload.userPublic as { fullName?: string; roles?: string[] })
          : undefined
      const inferredIntendedRole =
        priv?.intendedRole === 'tutor' ||
        (Array.isArray(pub?.roles) && pub.roles.includes('tutor')) ||
        (Array.isArray(payload.tutorApplications) && payload.tutorApplications.length > 0) ||
        (Array.isArray(payload.tutorProfiles) && payload.tutorProfiles.length > 0)
          ? ('tutor' as const)
          : priv?.intendedRole
      user = upsertFirebaseUser({
        uid: decoded.uid,
        email: decoded.email,
        fullName: pub?.fullName || decoded.name,
        phone: priv?.phone,
        emailVerified: decoded.emailVerified,
        intendedRole: inferredIntendedRole,
        teachingType: priv?.teachingType,
        primarySubject: priv?.primarySubject,
      })
    }

    hydrateStoreFromFirestore({ payload, user })

    if (user) {
      const tutorApp = getTutorApplicationForUser(user.id, user.firebaseUid)
      const isVerifiedTutor = isVerifiedTutorAccount(user)
      const hasTutorApplication = Boolean(
        tutorApp || ((user.roles.includes('tutor') || user.activeRole === 'tutor') && !isVerifiedTutor),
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
      const res = NextResponse.json({
        ok: true,
        user: sanitizeUser(user),
        hasTutorApplication,
        isVerifiedTutor,
      })
      res.headers.set('Set-Cookie', buildSessionCookieHeader(refreshedToken, req))
      return res
    }

    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to hydrate store.' },
      { status: 400 },
    )
  }
}
