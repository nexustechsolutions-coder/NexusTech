import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import {
  buildFirebaseTokenCookieHeader,
  buildSessionCookieHeader,
  getSessionCookieToken,
  sanitizeUser,
  signSessionToken,
  verifySessionToken,
} from '@/lib/server/auth'
import {
  getAuthenticatedUser,
  getTutorApplicationForUser,
  isVerifiedTutorAccount,
  upsertFirebaseUser,
} from '@/lib/server/domain'
import { verifyFirebaseIdToken } from '@/lib/server/firebase-token'
import { getStore } from '@/lib/server/store'
import type { TutorApplication } from '@/lib/types'

const BodySchema = z
  .object({
    intendedRole: z.enum(['student', 'tutor']).optional(),
    fullName: z.string().max(120).optional(),
    phone: z.string().max(30).optional(),
    teachingType: z
      .enum(['Academic School', 'University / Tertiary', 'Coding / Skills', 'Languages'])
      .optional(),
    primarySubject: z.string().max(80).optional(),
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
    let fullNameHint: string | undefined
    let phoneHint: string | undefined
    let teachingTypeHint: TutorApplication['teachingType'] | undefined
    let primarySubjectHint: string | undefined
    try {
      const json = await req.json()
      const parsed = BodySchema.safeParse(json)
      if (parsed.success && parsed.data) {
        intendedRole = parsed.data.intendedRole
        if (parsed.data.fullName?.trim()) fullNameHint = parsed.data.fullName.trim()
        if (parsed.data.phone?.trim()) phoneHint = parsed.data.phone.trim()
        if (parsed.data.teachingType) teachingTypeHint = parsed.data.teachingType
        if (parsed.data.primarySubject?.trim()) primarySubjectHint = parsed.data.primarySubject.trim()
      }
    } catch {
      // Optional body
    }

    const rawExistingCookie = await getSessionCookieToken(req)
    const existingSession = rawExistingCookie ? verifySessionToken(rawExistingCookie) : null
    let linkFromUserId =
      existingSession?.userId?.startsWith('usr-') && existingSession.activeRole !== 'admin'
        ? existingSession.userId
        : undefined

    if (linkFromUserId) {
      // Ensure local password account & draft tutor application exist in this runtime before linking
      const existingUser = await getAuthenticatedUser(req)
      const existingStore = getStore()
      const existingHasTutor = Boolean(
        existingUser &&
          (existingUser.roles.includes('tutor') ||
            existingStore.tutorApplications.some((a) => a.userId === existingUser.id) ||
            existingStore.tutorProfiles.some((t) => t.userId === existingUser.id)),
      )
      if (intendedRole === 'tutor' && !existingHasTutor) {
        linkFromUserId = undefined
      }
    }

    if (!intendedRole && existingSession?.intendedRole === 'tutor') {
      intendedRole = 'tutor'
    }

    const user = upsertFirebaseUser({
      uid: decoded.uid,
      email: decoded.email,
      fullName: fullNameHint || decoded.name,
      phone: phoneHint,
      intendedRole,
      teachingType: teachingTypeHint,
      primarySubject: primarySubjectHint,
      linkFromUserId,
    })

    const tutorApp = getTutorApplicationForUser(user.id)
    const isVerifiedTutor = isVerifiedTutorAccount(user)
    const hasTutorApplication = Boolean(tutorApp || (user.roles.includes('tutor') && !isVerifiedTutor))

    const sessionToken = signSessionToken(user.id, user.activeRole, undefined, {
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
    const res = NextResponse.json({
      user: sanitizeUser(user),
      isAdminEmail: decoded.email === 'nexustech8601@gmail.com',
      hasTutorApplication,
      isVerifiedTutor,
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
