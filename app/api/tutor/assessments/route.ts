import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { generateAssessmentQuestionsWithAI } from '@/lib/integrations/ai'
import { checkRateLimit, hasAnyRole } from '@/lib/server/auth'
import {
  createAssessment,
  getAuthenticatedUser,
  isAdminUser,
  isVerifiedTutorAccount,
  matchesUserId,
} from '@/lib/server/domain'
import { getStore, persistStore } from '@/lib/server/store'

const generateSchema = z.object({
  action: z.literal('generate_ai'),
  courseId: z.string().min(1),
  topic: z.string().min(2),
  sourceNotes: z.string().max(6000).optional(),
  questionTypes: z.array(z.enum(['mcq', 'true_false', 'short_answer', 'essay', 'application'])).min(1),
  difficulty: z.enum(['beginner', 'intermediate', 'advanced']),
  count: z.number().int().min(1).max(10),
})

const createAssessmentSchema = z.object({
  action: z.literal('create_assessment'),
  courseId: z.string().min(1),
  title: z.string().min(3).max(160),
  description: z.string().max(600).default(''),
  instructions: z.string().max(1000).default(''),
  topic: z.string().min(2),
  kind: z.enum(['mcq', 'true_false', 'short_answer', 'essay', 'mixed', 'assignment', 'file_submission']),
  totalMarks: z.number().positive(),
  passMark: z.number().min(0),
  isTimed: z.boolean(),
  timeLimitMinutes: z.number().int().positive().optional(),
  maxAttempts: z.number().int().min(1).max(10).default(1),
  randomizeQuestions: z.boolean().default(false),
  randomizeOptions: z.boolean().default(false),
  allowLateSubmission: z.boolean().default(false),
  showFeedbackAfterSubmit: z.boolean().default(true),
  isPublished: z.boolean().default(true),
  questions: z
    .array(
      z.object({
        topic: z.string(),
        kind: z.enum(['mcq', 'true_false', 'short_answer', 'essay', 'application', 'file_submission']),
        difficulty: z.enum(['beginner', 'intermediate', 'advanced']),
        prompt: z.string().min(3),
        options: z.array(z.object({ id: z.string().optional(), label: z.string(), isCorrect: z.boolean() })).default([]),
        modelAnswer: z.string().optional(),
        rubric: z.string().optional(),
        explanation: z.string().optional(),
        marks: z.number().positive(),
        aiGenerated: z.boolean().default(false),
        tutorApproved: z.boolean().default(true),
      }),
    )
    .min(1),
})

const addBankQuestionSchema = z.object({
  action: z.literal('add_bank_question'),
  courseId: z.string().optional(),
  topic: z.string().min(2),
  kind: z.enum(['mcq', 'true_false', 'short_answer', 'essay', 'application', 'file_submission']),
  difficulty: z.enum(['beginner', 'intermediate', 'advanced']),
  prompt: z.string().min(3),
  options: z.array(z.object({ label: z.string(), isCorrect: z.boolean() })).default([]),
  modelAnswer: z.string().optional(),
  rubric: z.string().optional(),
  explanation: z.string().optional(),
  marks: z.number().positive(),
})

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!hasAnyRole(user, ['tutor', 'admin']) || !isVerifiedTutorAccount(user!)) {
    return NextResponse.json({ error: 'Verified tutor access required.' }, { status: 403 })
  }

  try {
    const raw = await req.json()

    if (raw.action === 'generate_ai') {
      if (!checkRateLimit(`ai-gen:${user!.id}`, 10, 60_000)) {
        return NextResponse.json({ error: 'Rate limit reached for AI generation.' }, { status: 429 })
      }
      const parsed = generateSchema.safeParse(raw)
      if (!parsed.success) return NextResponse.json({ error: 'Invalid AI generation parameters.' }, { status: 400 })
      const course = getStore().courses.find((c) => c.id === parsed.data.courseId)
      if (!course) return NextResponse.json({ error: 'Course not found.' }, { status: 404 })
      if (!matchesUserId(course.tutorId, user!) && !isAdminUser(user)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      }

      const drafts = await generateAssessmentQuestionsWithAI({
        subject: course.subject,
        level: course.level,
        topic: parsed.data.topic,
        sourceNotes: parsed.data.sourceNotes,
        questionTypes: parsed.data.questionTypes,
        difficulty: parsed.data.difficulty,
        count: parsed.data.count,
      })
      return NextResponse.json({ drafts })
    }

    if (raw.action === 'create_assessment') {
      const parsed = createAssessmentSchema.safeParse(raw)
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message || 'Invalid assessment data.' },
          { status: 400 },
        )
      }
      const assessment = createAssessment(user!, {
        ...parsed.data,
        resultsPublished: false,
        questions: parsed.data.questions.map((q) => ({
          ...q,
          courseId: parsed.data.courseId,
          options: q.options.map((o, idx) => ({
            id: o.id || `opt-${Date.now()}-${idx}`,
            label: o.label,
            isCorrect: o.isCorrect,
          })),
        })),
      })
      return NextResponse.json({ assessment }, { status: 201 })
    }

    if (raw.action === 'add_bank_question') {
      const parsed = addBankQuestionSchema.safeParse(raw)
      if (!parsed.success) return NextResponse.json({ error: 'Invalid question.' }, { status: 400 })
      const q = {
        id: `q-${Date.now()}`,
        tutorId: user!.id,
        courseId: parsed.data.courseId,
        topic: parsed.data.topic,
        kind: parsed.data.kind,
        difficulty: parsed.data.difficulty,
        prompt: parsed.data.prompt,
        options: parsed.data.options.map((o, i) => ({
          id: `opt-${Date.now()}-${i}`,
          label: o.label,
          isCorrect: o.isCorrect,
        })),
        modelAnswer: parsed.data.modelAnswer,
        rubric: parsed.data.rubric,
        explanation: parsed.data.explanation,
        marks: parsed.data.marks,
        aiGenerated: false,
        tutorApproved: true,
        createdAt: new Date().toISOString(),
      }
      getStore().questions.unshift(q)
      persistStore()
      return NextResponse.json({ question: q }, { status: 201 })
    }

    return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Assessment action failed.' },
      { status: 400 },
    )
  }
}
