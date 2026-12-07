import { isTrustedAdminIdentity } from '@/lib/auth/admin-config'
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
    educationLevel: z
      .enum(['Primary', 'Junior School', 'Senior School', 'University', 'Professional'])
      .optional(),
    isMinor: z.boolean().optional(),
    guardianName: z.string().max(120).optional(),
    guardianRelationship: z.string().max(60).optional(),
    guardianPhone: z.string().max(30).optional(),
    guardianEmail: z.string().email().optional().or(z.literal('')),
    guardianConsent: z.boolean().optional(),
  })
  .optional()

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization') || ''
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
    if (!idToken) {
      return NextResponse.json({ error: 'Missing Firebase ID token.' }, { status: 401 })
    }

    const decoded = await verifyFirebaseIdToken(idToken, { allowUnverified: true })
    let bodyHints: {
      intendedRole?: 'student' | 'tutor'
      fullName?: string
      phone?: string
      teachingType?: TutorApplication['teachingType']
      primarySubject?: string
      educationLevel?: 'Primary' | 'Junior School' | 'Senior School' | 'University' | 'Professional'
      isMinor?: boolean
      guardianName?: string
      guardianRelationship?: string
      guardianPhone?: string
      guardianEmail?: string
      guardianConsent?: boolean
    } = {}
    try {
      const json = await req.json()
      const parsed = BodySchema.safeParse(json)
      if (parsed.success && parsed.data) {
        bodyHints = {
          intendedRole: parsed.data.intendedRole,
          fullName: parsed.data.fullName?.trim() || undefined,
          phone: parsed.data.phone?.trim() || undefined,
          teachingType: parsed.data.teachingType,
          primarySubject: parsed.data.primarySubject?.trim() || undefined,
          educationLevel: parsed.data.educationLevel,
          isMinor: parsed.data.isMinor,
          guardianName: parsed.data.guardianName?.trim() || undefined,
          guardianRelationship: parsed.data.guardianRelationship?.trim() || undefined,
          guardianPhone: parsed.data.guardianPhone?.trim() || undefined,
          guardianEmail: parsed.data.guardianEmail?.trim() || undefined,
          guardianConsent: parsed.data.guardianConsent,
        }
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
      if (bodyHints.intendedRole === 'tutor' && !existingHasTutor) {
        linkFromUserId = undefined
      }
    }

    const intendedRole =
      bodyHints.intendedRole || (existingSession?.intendedRole === 'tutor' ? 'tutor' : undefined)

    const user = upsertFirebaseUser({
      uid: decoded.uid,
      email: decoded.email,
      fullName: bodyHints.fullName || decoded.name,
      phone: bodyHints.phone,
      emailVerified: decoded.emailVerified,
      intendedRole,
      teachingType: bodyHints.teachingType,
      primarySubject: bodyHints.primarySubject,
      educationLevel: bodyHints.educationLevel,
      isMinor: bodyHints.isMinor,
      guardianName: bodyHints.guardianName,
      guardianRelationship: bodyHints.guardianRelationship,
      guardianPhone: bodyHints.guardianPhone,
      guardianEmail: bodyHints.guardianEmail,
      guardianConsent: bodyHints.guardianConsent,
      linkFromUserId,
    })

    const isAdminIdentity = isTrustedAdminIdentity({
      email: decoded.email,
      uid: decoded.uid,
      emailVerified: decoded.emailVerified,
    })
    const tutorApp = getTutorApplicationForUser(user.id, user.firebaseUid)
    const isVerifiedTutor = isVerifiedTutorAccount(user)
    const hasTutorApplication = Boolean(
      !user.roles.includes('admin') &&
        (tutorApp ||
          intendedRole === 'tutor' ||
          ((user.roles.includes('tutor') || user.activeRole === 'tutor') && !isVerifiedTutor)),
    )

    const sessionToken = signSessionToken(user.id, user.activeRole, undefined, {
      email: user.email,
      fullName: user.fullName,
      phone: user.phone || tutorApp?.phone,
      roles: user.roles,
      emailVerified: user.emailVerified,
      isVerifiedTutor,
      ...(hasTutorApplication && !user.roles.includes('admin') && !user.roles.includes('tutor')
        ? {
            intendedRole: 'tutor' as const,
            teachingType: tutorApp?.teachingType || bodyHints.teachingType,
            primarySubject: tutorApp?.subjects[0] || bodyHints.primarySubject,
            applicationId: tutorApp?.id,
            applicationStatus: tutorApp?.status,
          }
        : {}),
    })
    const res = NextResponse.json({
      user: sanitizeUser(user),
      isAdminEmail: isAdminIdentity || user.roles.includes('admin'),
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
