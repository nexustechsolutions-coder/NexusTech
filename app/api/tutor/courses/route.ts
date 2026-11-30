import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { hasAnyRole } from '@/lib/server/auth'
import {
  createCourse,
  getAuthenticatedUser,
  isVerifiedTutorAccount,
  submitDraftCourseForReview,
} from '@/lib/server/domain'

const schema = z.object({
  title: z.string().min(3).max(160),
  subject: z.string().min(2),
  level: z.enum(['Primary', 'Junior School', 'Senior School', 'University', 'Professional']),
  summary: z.string().min(10).max(800),
  methodology: z.string().min(5).max(800),
  objectives: z.array(z.string()).min(1),
  assessmentApproach: z.string().min(5).max(600),
  liveClassesPerWeek: z.number().int().min(0).max(14),
  maxEnrollment: z.number().int().positive().optional(),
  modules: z
    .array(
      z.object({
        title: z.string().min(2),
        lessons: z.array(
          z.object({
            title: z.string().min(2),
            isPreview: z.boolean().optional(),
            durationMinutes: z.number().int().positive().optional(),
          }),
        ),
      }),
    )
    .min(1),
  plans: z
    .array(
      z.object({
        label: z.string().min(2),
        durationDays: z.number().int().positive(),
        priceKes: z.number().int().positive(),
      }),
    )
    .min(1),
  submitForReview: z.boolean().default(true),
})

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!hasAnyRole(user, ['tutor', 'admin']) || !isVerifiedTutorAccount(user!)) {
    return NextResponse.json({ error: 'Verified tutor access required.' }, { status: 403 })
  }

  try {
    const body = await req.json()
    const parsed = schema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid course details.' },
        { status: 400 },
      )
    }
    const course = createCourse(user!, parsed.data)
    return NextResponse.json({ course }, { status: 201 })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to create course.' },
      { status: 400 },
    )
  }
}

export async function PATCH(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!hasAnyRole(user, ['tutor', 'admin']) || !isVerifiedTutorAccount(user!)) {
    return NextResponse.json({ error: 'Verified tutor access required.' }, { status: 403 })
  }
  try {
    const body = (await req.json()) as { courseId?: string }
    if (!body.courseId || typeof body.courseId !== 'string') {
      return NextResponse.json({ error: 'Course ID is required.' }, { status: 400 })
    }
    const course = submitDraftCourseForReview(body.courseId, user!)
    return NextResponse.json({ course })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to submit course for review.' },
      { status: 400 },
    )
  }
}
