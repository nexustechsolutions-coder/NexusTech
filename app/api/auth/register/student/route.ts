import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { buildSessionCookieHeader, checkRateLimit, sanitizeUser, signSessionToken } from '@/lib/server/auth'
import { registerStudentAccount } from '@/lib/server/domain'

const studentRegisterSchema = z.object({
  fullName: z.string().min(2, 'Please enter your full name.').max(120),
  email: z.string().email('Please enter a valid email address.'),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
  phone: z.string().max(30).optional(),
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
  if (!checkRateLimit(`register-student:${ip}`, 15, 60_000)) {
    return NextResponse.json({ error: 'Too many registration requests. Try again shortly.' }, { status: 429 })
  }

  try {
    const body = await req.json()
    const parsed = studentRegisterSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Please check your student registration details.' },
        { status: 400 },
      )
    }

    const user = registerStudentAccount(parsed.data)
    const token = signSessionToken(user.id, user.activeRole, undefined, {
      email: user.email,
      fullName: user.fullName,
      roles: user.roles,
      emailVerified: user.emailVerified,
    })
    const res = NextResponse.json({ user: sanitizeUser(user), token }, { status: 201 })
    res.headers.set('Set-Cookie', buildSessionCookieHeader(token, req))
    return res
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to create student account.'
    const isConflict = message.includes('already exists') || message.includes('already registered')
    return NextResponse.json(
      { error: message },
      { status: isConflict ? 409 : 400 },
    )
  }
}
