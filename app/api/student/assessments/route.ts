import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { isEmailVerifiedOrAdmin } from '@/lib/server/auth'
import {
  getAuthenticatedUser,
  saveAttemptAnswers,
  startAssessmentAttempt,
  submitAssessmentAttempt,
} from '@/lib/server/domain'

const actionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('start'),
    assessmentId: z.string().min(1),
  }),
  z.object({
    action: z.literal('save'),
    attemptId: z.string().min(1),
    answers: z.array(
      z.object({
        questionId: z.string(),
        selectedOptionId: z.string().optional(),
        textResponse: z.string().optional(),
        fileName: z.string().optional(),
      }),
    ),
    suspiciousEvent: z.string().optional(),
  }),
  z.object({
    action: z.literal('submit'),
    attemptId: z.string().min(1),
    answers: z.array(
      z.object({
        questionId: z.string(),
        selectedOptionId: z.string().optional(),
        textResponse: z.string().optional(),
        fileName: z.string().optional(),
      }),
    ),
  }),
])

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isEmailVerifiedOrAdmin(user)) {
    return NextResponse.json(
      { error: 'Please verify your email address before taking assessments.', code: 'EMAIL_NOT_VERIFIED' },
      { status: 403 },
    )
  }

  try {
    const body = await req.json()
    const parsed = actionSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid assessment action payload.' }, { status: 400 })
    }

    if (parsed.data.action === 'start') {
      const attempt = startAssessmentAttempt(user, parsed.data.assessmentId)
      return NextResponse.json({ attempt })
    }

    if (parsed.data.action === 'save') {
      const attempt = saveAttemptAnswers({
        student: user,
        attemptId: parsed.data.attemptId,
        answers: parsed.data.answers,
        suspiciousEvent: parsed.data.suspiciousEvent,
      })
      return NextResponse.json({ attempt })
    }

    const attempt = await submitAssessmentAttempt({
      student: user,
      attemptId: parsed.data.attemptId,
      answers: parsed.data.answers,
    })
    return NextResponse.json({ attempt })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Assessment request failed.' },
      { status: 400 },
    )
  }
}
