import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { buildSessionCookieHeader, isEmailVerifiedOrAdmin, signSessionToken } from '@/lib/server/auth'
import { getAuthenticatedUser, upsertTutorApplication } from '@/lib/server/domain'
import { createSignedFileToken } from '@/lib/server/signed-url'
import { getStore } from '@/lib/server/store'

const docSchema = z.object({
  kind: z.enum(['national_id', 'passport', 'certificate', 'transcript', 'cv', 'tsc', 'good_conduct', 'other']),
  fileName: z.string().min(1).max(180),
  mimeType: z.string().min(3).max(100),
  sizeBytes: z.number().int().positive().max(15_000_000),
  storagePath: z.string().min(1).max(300).optional(),
})

const draftSchema = z.object({
  fullLegalName: z.string().max(120).optional().default(''),
  email: z.string().max(254).optional().default(''),
  phone: z.string().max(30).optional().default(''),
  residentialAddress: z.string().max(200).optional().default(''),
  idNumber: z.string().max(60).optional().default(''),
  teachingType: z
    .enum(['Academic School', 'University / Tertiary', 'Coding / Skills', 'Languages'])
    .optional()
    .default('Academic School'),
  teachesMinors: z.boolean().optional().default(false),
  tscNumber: z.string().max(60).optional(),
  experienceYears: z.number().int().min(0).max(60).optional().default(0),
  qualificationsSummary: z.string().max(1000).optional().default(''),
  referencesSummary: z.string().max(600).optional().default(''),
  subjects: z.array(z.string()).optional().default([]),
  levels: z
    .array(z.enum(['Primary', 'Junior School', 'Senior School', 'University', 'Professional']))
    .optional()
    .default([]),
  submitNow: z.boolean().optional().default(false),
  newDocuments: z.array(docSchema).optional(),
})

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!user) return NextResponse.json({ error: 'Please sign in to continue your application.' }, { status: 401 })
  if (!isEmailVerifiedOrAdmin(user)) {
    return NextResponse.json(
      { error: 'Please verify your email address before submitting your tutor application.', code: 'EMAIL_NOT_VERIFIED' },
      { status: 403 },
    )
  }

  const store = getStore()
  const userIds = new Set([user.id, ...(user.firebaseUid ? [user.firebaseUid] : [])])
  const isTutorEligible =
    user.roles.includes('admin') ||
    user.roles.includes('tutor') ||
    user.activeRole === 'tutor' ||
    store.tutorApplications.some((a) => userIds.has(a.userId)) ||
    store.tutorProfiles.some((t) => userIds.has(t.userId))

  if (!isTutorEligible) {
    return NextResponse.json(
      {
        error:
          'Student accounts cannot be used for tutor verification. Please register a dedicated tutor account with a separate email address.',
      },
      { status: 403 },
    )
  }

  try {
    const body = await req.json()
    const parsed = draftSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Please check your application details.' },
        { status: 400 },
      )
    }

    const input = {
      ...parsed.data,
      fullLegalName: parsed.data.fullLegalName.trim() || user.fullName,
      email: parsed.data.email.trim() || user.email,
    }

    const application = upsertTutorApplication(user.id, input, user.firebaseUid)
    const docTokens: Record<string, string> = {}
    for (const d of application.documents) {
      docTokens[d.id] = createSignedFileToken('tutor_document', d.id, user.id, 600)
    }

    const res = NextResponse.json({ application, docTokens })
    if (!user.roles.includes('admin')) {
      const updatedToken = signSessionToken(user.id, user.activeRole, undefined, {
        email: user.email,
        fullName: user.fullName,
        phone: application.phone || user.phone,
        roles: user.roles,
        ...(!user.roles.includes('tutor') ? { intendedRole: 'tutor' as const } : {}),
        teachingType: application.teachingType,
        primarySubject: application.subjects[0],
        applicationId: application.id,
        applicationStatus: application.status,
      })
      res.headers.set('Set-Cookie', buildSessionCookieHeader(updatedToken, req))
    }
    return res
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to save tutor application.' },
      { status: 400 },
    )
  }
}
