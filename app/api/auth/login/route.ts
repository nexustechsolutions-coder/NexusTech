import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { buildSessionCookieHeader, checkRateLimit, sanitizeUser, signSessionToken } from '@/lib/server/auth'
import { authenticateUser, getAuthenticatedUser, isAdminClaimed } from '@/lib/server/domain'

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
})

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  return NextResponse.json({
    user: user ? sanitizeUser(user) : null,
    adminClaimed: isAdminClaimed(),
  })
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for') || 'local'
  if (!checkRateLimit(`login:${ip}`, 25, 60_000)) {
    return NextResponse.json({ error: 'Too many login attempts. Please wait a minute.' }, { status: 429 })
  }

  let loginEmail = ''
  try {
    const body = await req.json()
    const parsed = loginSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: 'Please enter a valid email and password.' }, { status: 400 })
    }
    loginEmail = parsed.data.email.trim().toLowerCase()
    if (process.env.VERCEL && !process.env.SESSION_SECRET?.trim()) {
      return NextResponse.json(
        {
          error:
            'Password sign-in on Vercel requires SESSION_SECRET in Vercel Environment Variables (then Redeploy). Use "Continue with Google" to sign in immediately.',
        },
        { status: 400 },
      )
    }
    const user = authenticateUser(parsed.data.email, parsed.data.password)
    const token = signSessionToken(user.id, user.activeRole)
    const res = NextResponse.json({ user: sanitizeUser(user), token })
    res.headers.set('Set-Cookie', buildSessionCookieHeader(token, req))
    return res
  } catch (err) {
    if (
      process.env.VERCEL &&
      loginEmail === 'nexustech8601@gmail.com' &&
      !process.env.ADMIN_BOOTSTRAP_PASSWORD?.trim()
    ) {
      return NextResponse.json(
        {
          error:
            'Admin password is not active on this Vercel deployment yet. Use "Continue with Google" with nexustech8601@gmail.com, or set ADMIN_BOOTSTRAP_PASSWORD + SESSION_SECRET in Vercel and redeploy.',
        },
        { status: 401 },
      )
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to sign in.' },
      { status: 401 },
    )
  }
}
