import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import {
  buildSessionCookieHeader,
  checkRateLimit,
  isEmailVerifiedOrAdmin,
  sanitizeUser,
  signSessionToken,
} from '@/lib/server/auth'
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
  const isVerifiedTutor = user ? isVerifiedTutorAccount(user, store) : false
  const userIds = user ? new Set([user.id, ...(user.firebaseUid ? [user.firebaseUid] : [])]) : null
  return NextResponse.json({
    user: user ? sanitizeUser(user) : null,
    hasTutorApplication: Boolean(
      user &&
        userIds &&
        (store.tutorApplications.some((a) => userIds.has(a.userId)) ||
          ((user.roles.includes('tutor') || user.activeRole === 'tutor') && !isVerifiedTutor)),
    ),
    isVerifiedTutor,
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
    if (!isEmailVerifiedOrAdmin(user)) {
      return NextResponse.json(
        {
          error:
            'Please verify your email address before signing in. Check your inbox for the verification link.',
          code: 'EMAIL_NOT_VERIFIED',
        },
        { status: 403 },
      )
    }
    const tutorApp = getTutorApplicationForUser(user.id, user.firebaseUid)
    const isVerifiedTutor = isVerifiedTutorAccount(user)
    const hasTutorApplication = Boolean(
      tutorApp || ((user.roles.includes('tutor') || user.activeRole === 'tutor') && !isVerifiedTutor),
    )
    const token = signSessionToken(user.id, user.activeRole, undefined, {
      email: user.email,
      fullName: user.fullName,
      phone: user.phone || tutorApp?.phone,
      roles: user.roles,
      emailVerified: user.emailVerified,
      isVerifiedTutor,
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
    const res = NextResponse.json({
      user: sanitizeUser(user),
      hasTutorApplication,
      isVerifiedTutor,
      token,
    })
    res.headers.set('Set-Cookie', buildSessionCookieHeader(token, req))
    return res
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Invalid email or password.' },
      { status: 401 },
    )
  }
}
