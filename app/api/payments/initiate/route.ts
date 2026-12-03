import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { checkRateLimit, isEmailVerifiedOrAdmin } from '@/lib/server/auth'
import { getAuthenticatedUser, initiateEnrollmentPayment } from '@/lib/server/domain'

const schema = z.object({
  courseId: z.string().min(1),
  planId: z.string().min(1),
  idempotencyKey: z.string().min(8),
  channel: z.enum(['mpesa', 'card']).default('mpesa'),
  phone: z.string().optional(),
})

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!user) return NextResponse.json({ error: 'Please sign in to enroll.' }, { status: 401 })
  if (!isEmailVerifiedOrAdmin(user)) {
    return NextResponse.json(
      { error: 'Please verify your email address before enrolling in courses.', code: 'EMAIL_NOT_VERIFIED' },
      { status: 403 },
    )
  }

  if (!checkRateLimit(`pay-init:${user.id}`, 15, 60_000)) {
    return NextResponse.json({ error: 'Too many checkout requests.' }, { status: 429 })
  }

  try {
    const body = await req.json()
    const parsed = schema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid checkout request.' }, { status: 400 })
    }
    const result = await initiateEnrollmentPayment({
      student: user,
      ...parsed.data,
    })
    return NextResponse.json(result, { status: 201 })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to initiate payment.' },
      { status: 400 },
    )
  }
}
