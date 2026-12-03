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
      user = upsertFirebaseUser({
        uid: decoded.uid,
        email: decoded.email,
        fullName: decoded.name,
        emailVerified: decoded.emailVerified,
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
        ...(tutorApp && !user.roles.includes('admin') && !user.roles.includes('tutor')
          ? {
              intendedRole: 'tutor' as const,
              teachingType: tutorApp.teachingType,
              primarySubject: tutorApp.subjects[0],
              applicationId: tutorApp.id,
              applicationStatus: tutorApp.status,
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
