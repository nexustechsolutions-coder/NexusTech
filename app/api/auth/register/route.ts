import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { buildSessionCookieHeader, checkRateLimit, sanitizeUser, signSessionToken } from '@/lib/server/auth'
import { registerAccount } from '@/lib/server/domain'

const registerSchema = z.object({
  fullName: z.string().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  phone: z.string().max(30).optional(),
  intendedRole: z.enum(['student', 'tutor']).optional(),
  educationLevel: z.enum(['Primary', 'Junior School', 'Senior School', 'University', 'Professional']).optional(),
  isMinor: z.boolean().optional(),
  guardianName: z.string().max(120).optional(),
  guardianRelationship: z.string().max(60).optional(),
  guardianPhone: z.string().max(30).optional(),
  guardianEmail: z.string().email().optional().or(z.literal('')),
  guardianConsent: z.boolean().optional(),
})

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for') || 'local'
  if (!checkRateLimit(`register:${ip}`, 15, 60_000)) {
    return NextResponse.json({ error: 'Too many registration requests. Try again shortly.' }, { status: 429 })
  }

  try {
    if (process.env.VERCEL && !process.env.SESSION_SECRET?.trim()) {
      return NextResponse.json(
        {
          error:
            'Password-based registration on Vercel requires SESSION_SECRET in Vercel Environment Variables (then Redeploy). Click "Continue with Google" below to register and sign in immediately.',
        },
        { status: 400 },
      )
    }
    const body = await req.json()
    const parsed = registerSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid registration fields.' },
        { status: 400 },
      )
    }

    const user = registerAccount(parsed.data)
    const token = signSessionToken(user.id, user.activeRole)
    const res = NextResponse.json({ user: sanitizeUser(user), token }, { status: 201 })
    res.headers.set('Set-Cookie', buildSessionCookieHeader(token, req))
    return res
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Registration failed.' },
      { status: 400 },
    )
  }
}
