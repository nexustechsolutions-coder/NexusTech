import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { buildSessionCookieHeader, sanitizeUser, signSessionToken } from '@/lib/server/auth'
import {
  getAuthenticatedUser,
  isVerifiedTutorAccount,
  switchUserActiveRole,
} from '@/lib/server/domain'

const schema = z.object({
  role: z.enum(['student', 'tutor', 'admin']),
})

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!user) {
    return NextResponse.json({ error: 'Please sign in first.' }, { status: 401 })
  }

  try {
    const body = await req.json()
    const parsed = schema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid portal role selected.' }, { status: 400 })
    }

    const updated = switchUserActiveRole(user.id, parsed.data.role)
    const token = signSessionToken(updated.id, updated.activeRole, undefined, {
      email: updated.email,
      fullName: updated.fullName,
      phone: updated.phone,
      roles: updated.roles,
      emailVerified: updated.emailVerified,
      isVerifiedTutor: isVerifiedTutorAccount(updated),
    })

    const res = NextResponse.json({ user: sanitizeUser(updated) })
    res.headers.set('Set-Cookie', buildSessionCookieHeader(token, req))
    return res
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to switch portal.' },
      { status: 403 },
    )
  }
}
