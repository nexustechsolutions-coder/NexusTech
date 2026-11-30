import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { buildSessionCookieHeader, checkRateLimit, sanitizeUser, signSessionToken } from '@/lib/server/auth'
import {
  authenticateUser,
  getAuthenticatedUser,
  getTutorApplicationForUser,
  isVerifiedTutorAccount,
} from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
})

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  const store = getStore()
  return NextResponse.json({
    user: user ? sanitizeUser(user) : null,
    hasTutorApplication: user ? store.tutorApplications.some((a) => a.userId === user.id) : false,
    isVerifiedTutor: user ? isVerifiedTutorAccount(user, store) : false,
  })
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for') || 'local'
  if (!checkRateLimit(`login:${ip}`, 25, 60_000)) {
    return NextResponse.json({ error: 'Too many login attempts. Please wait a minute.' }, { status: 429 })
  }

  try {
    const body = await req.json()
    const parsed = loginSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: 'Please enter a valid email and password.' }, { status: 400 })
    }
    const user = authenticateUser(parsed.data.email, parsed.data.password)
    const tutorApp = getTutorApplicationForUser(user.id)
    const hasTutorApplication = Boolean(tutorApp)
    const token = signSessionToken(user.id, user.activeRole, undefined, {
      email: user.email,
      fullName: user.fullName,
      phone: user.phone || tutorApp?.phone,
      roles: user.roles,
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
    const res = NextResponse.json({ user: sanitizeUser(user), hasTutorApplication, token })
    res.headers.set('Set-Cookie', buildSessionCookieHeader(token, req))
    return res
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Invalid email or password.' },
      { status: 401 },
    )
  }
}
