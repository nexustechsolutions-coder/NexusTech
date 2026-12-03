import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { isEmailVerifiedOrAdmin } from '@/lib/server/auth'
import { getAuthenticatedUser, submitTutorReview } from '@/lib/server/domain'

const schema = z.object({
  tutorId: z.string().min(1),
  courseId: z.string().min(1),
  teachingQuality: z.number().int().min(1).max(5),
  clarity: z.number().int().min(1).max(5),
  responsiveness: z.number().int().min(1).max(5),
  organization: z.number().int().min(1).max(5),
  comment: z.string().min(5).max(800),
})

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isEmailVerifiedOrAdmin(user)) {
    return NextResponse.json(
      { error: 'Please verify your email address before submitting reviews.', code: 'EMAIL_NOT_VERIFIED' },
      { status: 403 },
    )
  }

  try {
    const body = await req.json()
    const parsed = schema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: 'Please rate all categories and add a comment.' }, { status: 400 })
    }
    const review = submitTutorReview({ student: user, ...parsed.data })
    return NextResponse.json({ review }, { status: 201 })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to submit review.' },
      { status: 400 },
    )
  }
}
