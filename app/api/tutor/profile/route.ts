import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { hasAnyRole } from '@/lib/server/auth'
import { getAuthenticatedUser, isVerifiedTutorAccount } from '@/lib/server/domain'
import { getStore, persistStore } from '@/lib/server/store'

const schema = z.object({
  title: z.string().min(3).max(120),
  bio: z.string().min(10).max(1000),
  methodology: z.string().min(10).max(1000),
  qualifications: z.array(z.string()).min(1),
  subjects: z.array(z.string()).min(1),
  levels: z.array(z.enum(['Primary', 'Junior School', 'Senior School', 'University', 'Professional'])).min(1),
  availability: z.enum(['Weekdays', 'Weekends', 'Evenings', 'Flexible']),
  introVideoUrl: z.string().url().optional().or(z.literal('')),
})

export async function PATCH(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!hasAnyRole(user, ['tutor', 'admin']) || !isVerifiedTutorAccount(user!)) {
    return NextResponse.json({ error: 'Verified tutor role required.' }, { status: 403 })
  }

  try {
    const body = await req.json()
    const parsed = schema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid tutor profile fields.' }, { status: 400 })
    }
    const store = getStore()
    const profile = store.tutorProfiles.find((t) => t.userId === user!.id)
    if (!profile) return NextResponse.json({ error: 'Tutor profile not found.' }, { status: 404 })

    Object.assign(profile, parsed.data)
    persistStore()
    return NextResponse.json({ profile })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to update profile.' },
      { status: 400 },
    )
  }
}
