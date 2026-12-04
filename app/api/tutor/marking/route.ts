import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { markProseAnswerWithAI } from '@/lib/integrations/ai'
import { hasAnyRole } from '@/lib/server/auth'
import {
  getAuthenticatedUser,
  isAdminUser,
  isVerifiedTutorAccount,
  matchesUserId,
  reviewMarkingAndOptionallyPublish,
} from '@/lib/server/domain'
import { getStore, persistStore } from '@/lib/server/store'

const reviewSchema = z.object({
  action: z.literal('review'),
  attemptId: z.string().min(1),
  overrides: z.array(
    z.object({
      questionId: z.string(),
      finalMarks: z.number().min(0),
      tutorFeedback: z.string().max(1000),
      mode: z.enum(['accept', 'override']),
    }),
  ),
  tutorComments: z.string().max(1000).default(''),
  publishNow: z.boolean().default(false),
})

const aiAssistSchema = z.object({
  action: z.literal('ai_assist'),
  attemptId: z.string().min(1),
  questionId: z.string().min(1),
})

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!hasAnyRole(user, ['tutor', 'admin']) || !isVerifiedTutorAccount(user!)) {
    return NextResponse.json({ error: 'Verified tutor access required.' }, { status: 403 })
  }

  try {
    const raw = await req.json()
    if (raw.action === 'ai_assist') {
      const parsed = aiAssistSchema.safeParse(raw)
      if (!parsed.success) return NextResponse.json({ error: 'Invalid AI assist request.' }, { status: 400 })
      const store = getStore()
      const attempt = store.assessmentAttempts.find((a) => a.id === parsed.data.attemptId)
      const question = store.questions.find((q) => q.id === parsed.data.questionId)
      const answer = attempt?.answers.find((a) => a.questionId === parsed.data.questionId)
      if (!attempt || !question || !answer) {
        return NextResponse.json({ error: 'Submission or question not found.' }, { status: 404 })
      }
      const assessment = store.assessments.find((a) => a.id === attempt.assessmentId)
      if (!assessment || !assessment.questionIds.includes(question.id)) {
        return NextResponse.json({ error: 'Question does not belong to this assessment.' }, { status: 400 })
      }
      if (!matchesUserId(assessment.tutorId, user!) && !isAdminUser(user)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      }
      const suggestion = await markProseAnswerWithAI({
        questionPrompt: question.prompt,
        modelAnswer: question.modelAnswer || '',
        rubric: question.rubric || '',
        maxMarks: question.marks,
        studentResponse: answer.textResponse || '',
      })
      answer.aiSuggestedMarks = suggestion.suggestedMarks
      answer.aiConfidence = suggestion.confidence
      answer.aiExplanation = suggestion.explanation
      answer.flaggedUncertain = suggestion.flaggedUncertain
      answer.tutorFeedback = suggestion.feedback
      persistStore()
      return NextResponse.json({ suggestion, attempt })
    }

    const parsed = reviewSchema.safeParse(raw)
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid marking review payload.' }, { status: 400 })
    }
    const attempt = reviewMarkingAndOptionallyPublish({
      attemptId: parsed.data.attemptId,
      reviewer: user!,
      overrides: parsed.data.overrides,
      tutorComments: parsed.data.tutorComments,
      publishNow: parsed.data.publishNow,
    })
    return NextResponse.json({ attempt })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Marking operation failed.' },
      { status: 400 },
    )
  }
}
