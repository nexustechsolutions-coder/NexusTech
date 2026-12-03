import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { isEmailVerifiedOrAdmin } from '@/lib/server/auth'
import { getAuthenticatedUser } from '@/lib/server/domain'
import { getStore, persistStore } from '@/lib/server/store'

const schema = z.object({
  fullName: z.string().min(2).max(120),
  phone: z.string().max(30).optional(),
  educationLevel: z.enum(['Primary', 'Junior School', 'Senior School', 'University', 'Professional']),
  learningInterests: z.array(z.string()).default([]),
  academicNotes: z.string().max(500).optional(),
  isMinor: z.boolean().optional(),
  guardianName: z.string().max(120).optional(),
  guardianRelationship: z.string().max(60).optional(),
  guardianPhone: z.string().max(30).optional(),
  guardianEmail: z.string().email().optional().or(z.literal('')),
  guardianConsent: z.boolean().optional(),
})

export async function PATCH(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isEmailVerifiedOrAdmin(user)) {
    return NextResponse.json(
      { error: 'Please verify your email address before updating your profile.', code: 'EMAIL_NOT_VERIFIED' },
      { status: 403 },
    )
  }

  try {
    const body = await req.json()
    const parsed = schema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid profile details.' }, { status: 400 })
    }

    const store = getStore()
    const targetUser = store.users.find((u) => u.id === user.id)
    if (!targetUser) return NextResponse.json({ error: 'User not found.' }, { status: 404 })

    targetUser.fullName = parsed.data.fullName.trim()
    targetUser.phone = parsed.data.phone?.trim()

    let sp = store.studentProfiles.find((s) => s.userId === user.id)
    if (!sp) {
      sp = {
        userId: user.id,
        educationLevel: parsed.data.educationLevel,
        learningInterests: parsed.data.learningInterests,
        academicNotes: parsed.data.academicNotes,
        isMinor: Boolean(parsed.data.isMinor),
      }
      store.studentProfiles.push(sp)
    } else {
      sp.educationLevel = parsed.data.educationLevel
      sp.learningInterests = parsed.data.learningInterests
      sp.academicNotes = parsed.data.academicNotes
      sp.isMinor = Boolean(parsed.data.isMinor)
    }

    if (parsed.data.isMinor) {
      sp.guardian = {
        fullName: parsed.data.guardianName || '',
        relationship: parsed.data.guardianRelationship || 'Parent / Guardian',
        phone: parsed.data.guardianPhone || '',
        email: parsed.data.guardianEmail || '',
        consentGranted: Boolean(parsed.data.guardianConsent),
        consentTimestamp: parsed.data.guardianConsent ? new Date().toISOString() : undefined,
      }
    }

    persistStore()
    return NextResponse.json({ ok: true, studentProfile: sp })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to update profile.' },
      { status: 400 },
    )
  }
}
