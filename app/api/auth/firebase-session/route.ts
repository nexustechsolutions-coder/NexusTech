import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import {
  buildFirebaseTokenCookieHeader,
  buildSessionCookieHeader,
  sanitizeUser,
  signSessionToken,
} from '@/lib/server/auth'
import { upsertFirebaseUser } from '@/lib/server/domain'
import { verifyFirebaseIdToken } from '@/lib/server/firebase-token'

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

    const user = upsertFirebaseUser({
      uid: decoded.uid,
      email: decoded.email,
      fullName: decoded.name,
      intendedRole,
    })

    const sessionToken = signSessionToken(user.id, user.activeRole, undefined, {
      email: user.email,
      fullName: user.fullName,
      roles: user.roles,
    })
    const res = NextResponse.json({
      user: sanitizeUser(user),
      isAdminEmail: decoded.email === 'nexustech8601@gmail.com',
    })
    res.headers.append('Set-Cookie', buildSessionCookieHeader(sessionToken, req))
    res.headers.append('Set-Cookie', buildFirebaseTokenCookieHeader(idToken, req))
    return res
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to verify Google session.' },
      { status: 401 },
    )
  }
}
