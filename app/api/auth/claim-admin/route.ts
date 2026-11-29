import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { buildSessionCookieHeader, checkRateLimit, sanitizeUser, signSessionToken } from '@/lib/server/auth'
import { claimInitialAdmin } from '@/lib/server/domain'

const schema = z.object({
  password: z.string().min(8).max(128),
})

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for') || 'local'
  if (!checkRateLimit(`claim-admin:${ip}`, 10, 60_000)) {
    return NextResponse.json({ error: 'Too many requests.' }, { status: 429 })
  }
  try {
    const body = await req.json()
    const parsed = schema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: 'Password must be at least 8 characters.' }, { status: 400 })
    }
    const admin = claimInitialAdmin(parsed.data.password)
    const token = signSessionToken(admin.id, 'admin', undefined, {
      email: admin.email,
      fullName: admin.fullName,
      roles: admin.roles,
    })
    const res = NextResponse.json({ user: sanitizeUser(admin), token }, { status: 201 })
    res.headers.set('Set-Cookie', buildSessionCookieHeader(token, req))
    return res
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to claim administrator account.' },
      { status: 400 },
    )
  }
}
