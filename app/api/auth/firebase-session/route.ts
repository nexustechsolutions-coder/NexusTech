import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import {
  buildFirebaseTokenCookieHeader,
  buildSessionCookieHeader,
  getRawSessionToken,
  sanitizeUser,
  signSessionToken,
  verifySessionToken,
} from '@/lib/server/auth'
import { upsertFirebaseUser } from '@/lib/server/domain'
import { verifyFirebaseIdToken } from '@/lib/server/firebase-token'
import { getStore } from '@/lib/server/store'

const BodySchema = z
  .object({
    intendedRole: z.enum(['student', 'tutor']).optional(),
  })
  .optional()

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization') || ''
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
    if (!idToken) {
      return NextResponse.json({ error: 'Missing Firebase ID token.' }, { status: 401 })
    }

    const decoded = await verifyFirebaseIdToken(idToken)
    let intendedRole: 'student' | 'tutor' | undefined
    try {
      const json = await req.json()
      const parsed = BodySchema.safeParse(json)
      if (parsed.success && parsed.data?.intendedRole) {
        intendedRole = parsed.data.intendedRole
      }
    } catch {
      // Optional body
    }

    const rawExistingSession = await getRawSessionToken(req)
    const existingSession = rawExistingSession ? verifySessionToken(rawExistingSession) : null
    const linkFromUserId =
      existingSession?.userId?.startsWith('usr-') && existingSession.activeRole !== 'admin'
        ? existingSession.userId
        : undefined

    const user = upsertFirebaseUser({
      uid: decoded.uid,
      email: decoded.email,
      fullName: decoded.name,
      intendedRole,
      linkFromUserId,
    })

    const store = getStore()
    const hasTutorApplication = store.tutorApplications.some((a) => a.userId === user.id)

    const sessionToken = signSessionToken(user.id, user.activeRole, undefined, {
      email: user.email,
      fullName: user.fullName,
      phone: user.phone,
      roles: user.roles,
    })
    const res = NextResponse.json({
      user: sanitizeUser(user),
      isAdminEmail: decoded.email === 'nexustech8601@gmail.com',
      hasTutorApplication,
    })
    res.headers.append('Set-Cookie', buildSessionCookieHeader(sessionToken, req))
    res.headers.append('Set-Cookie', buildFirebaseTokenCookieHeader(idToken, req))
    return res
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to verify Google session.'
    const isConflict =
      message.includes('separate email') || message.includes('already registered')
    return NextResponse.json(
      { error: message },
      { status: isConflict ? 409 : 401 },
    )
  }
}
