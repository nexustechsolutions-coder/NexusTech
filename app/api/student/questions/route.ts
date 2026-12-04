import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { isEmailVerifiedOrAdmin } from '@/lib/server/auth'
import {
  createCourseQuestion,
  createQuestionReply,
  getAuthenticatedUser,
  isAdminUser,
  matchesUserId,
} from '@/lib/server/domain'
import { getStore, persistStore } from '@/lib/server/store'

const createSchema = z.object({
  action: z.literal('ask'),
  courseId: z.string().min(1),
  lessonId: z.string().optional(),
  title: z.string().min(3).max(160),
  body: z.string().min(5).max(2000),
  attachmentName: z.string().optional(),
})

const replySchema = z.object({
  action: z.literal('reply'),
  questionId: z.string().min(1),
  body: z.string().min(2).max(2000),
  isPrivate: z.boolean().optional(),
  shareWithClass: z.boolean().optional(),
})

const resolveSchema = z.object({
  action: z.literal('resolve'),
  questionId: z.string().min(1),
})

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isEmailVerifiedOrAdmin(user)) {
    return NextResponse.json(
      { error: 'Please verify your email address before posting questions.', code: 'EMAIL_NOT_VERIFIED' },
      { status: 403 },
    )
  }

  try {
    const raw = await req.json()
    if (raw.action === 'ask') {
      const parsed = createSchema.safeParse(raw)
      if (!parsed.success) return NextResponse.json({ error: 'Invalid question.' }, { status: 400 })
      const q = createCourseQuestion({ student: user, ...parsed.data })
      return NextResponse.json({ question: q }, { status: 201 })
    }
    if (raw.action === 'reply') {
      const parsed = replySchema.safeParse(raw)
      if (!parsed.success) return NextResponse.json({ error: 'Invalid reply.' }, { status: 400 })
      const q = createQuestionReply({ user, ...parsed.data })
      return NextResponse.json({ question: q })
    }
    if (raw.action === 'resolve') {
      const parsed = resolveSchema.safeParse(raw)
      if (!parsed.success) return NextResponse.json({ error: 'Invalid question ID.' }, { status: 400 })
      const store = getStore()
      const q = store.courseQuestions.find((item) => item.id === parsed.data.questionId)
      if (!q) return NextResponse.json({ error: 'Question not found.' }, { status: 404 })
      const course = store.courses.find((c) => c.id === q.courseId)
      const isAllowed =
        matchesUserId(q.studentId, user) ||
        (course ? matchesUserId(course.tutorId, user) : false) ||
        isAdminUser(user)
      if (!isAllowed) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      }
      q.isResolved = true
      persistStore()
      return NextResponse.json({ question: q })
    }
    return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Q&A update failed.' },
      { status: 400 },
    )
  }
}
