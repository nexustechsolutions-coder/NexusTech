import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { isEmailVerifiedOrAdmin } from '@/lib/server/auth'
import { getAuthenticatedUser, hasActiveEnrollment } from '@/lib/server/domain'
import { getStore, persistStore } from '@/lib/server/store'

const schema = z.object({
  courseId: z.string().min(1),
  lessonId: z.string().min(1),
})

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isEmailVerifiedOrAdmin(user)) {
    return NextResponse.json(
      { error: 'Please verify your email address first.', code: 'EMAIL_NOT_VERIFIED' },
      { status: 403 },
    )
  }

  const body = await req.json()
  const parsed = schema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })

  if (!hasActiveEnrollment(user.id, parsed.data.courseId)) {
    return NextResponse.json({ error: 'Active enrollment required.' }, { status: 403 })
  }

  const store = getStore()
  const enrollment = store.enrollments.find(
    (e) => e.studentId === user.id && e.courseId === parsed.data.courseId && e.status === 'active',
  )
  if (!enrollment) return NextResponse.json({ error: 'Enrollment not found.' }, { status: 404 })

  if (!enrollment.completedLessonIds.includes(parsed.data.lessonId)) {
    enrollment.completedLessonIds.push(parsed.data.lessonId)
  }

  // Auto-award Consistent Learner token at >= 4 lessons
  if (enrollment.completedLessonIds.length >= 4) {
    const already = store.studentAchievements.some(
      (a) => a.studentId === user.id && a.tokenId === 'tok-consistency' && a.courseId === parsed.data.courseId,
    )
    if (!already) {
      store.studentAchievements.push({
        id: `ach-${Date.now()}`,
        studentId: user.id,
        tokenId: 'tok-consistency',
        courseId: parsed.data.courseId,
        reason: 'Completed 4 or more lessons in the course.',
        awardedAt: new Date().toISOString(),
      })
    }
  }

  persistStore()
  return NextResponse.json({ completedLessonIds: enrollment.completedLessonIds })
}
