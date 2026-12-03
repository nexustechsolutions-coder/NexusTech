import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { buildSessionCookieHeader, checkRateLimit, sanitizeUser, signSessionToken } from '@/lib/server/auth'
import { getTutorApplicationForUser, registerTutorApplicantAccount } from '@/lib/server/domain'

const tutorRegisterSchema = z.object({
  fullName: z.string().min(2, 'Please enter your full legal name.').max(120),
  email: z.string().email('Please enter a valid email address.'),
  phone: z.string().min(5, 'Please enter a valid contact phone number.').max(30),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
  teachingType: z.enum(['Academic School', 'University / Tertiary', 'Coding / Skills', 'Languages']).optional(),
  primarySubject: z.string().max(80).optional(),
})

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for') || 'local'
  if (!checkRateLimit(`register-tutor:${ip}`, 15, 60_000)) {
    return NextResponse.json({ error: 'Too many registration requests. Try again shortly.' }, { status: 429 })
  }

  try {
    const body = await req.json()
    const parsed = tutorRegisterSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Please check your tutor account details.' },
        { status: 400 },
      )
    }

    const user = registerTutorApplicantAccount(parsed.data)
    const draftApp = getTutorApplicationForUser(user.id)
    const token = signSessionToken(user.id, user.activeRole, undefined, {
      email: user.email,
      fullName: user.fullName,
      phone: user.phone,
      roles: user.roles,
      emailVerified: user.emailVerified,
      intendedRole: 'tutor',
      teachingType: parsed.data.teachingType || 'Academic School',
      primarySubject: parsed.data.primarySubject,
      ...(draftApp ? { applicationId: draftApp.id, applicationStatus: draftApp.status } : {}),
    })
    const res = NextResponse.json({ user: sanitizeUser(user), token }, { status: 201 })
    res.headers.set('Set-Cookie', buildSessionCookieHeader(token, req))
    return res
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to create tutor account.'
    const isConflict = message.includes('already exists') || message.includes('already registered')
    return NextResponse.json(
      { error: message },
      { status: isConflict ? 409 : 400 },
    )
  }
}
