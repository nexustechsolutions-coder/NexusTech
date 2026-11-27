import { GoogleGenAI, Type } from '@google/genai'
import type { DifficultyLevel, QuestionKind } from '@/lib/types'

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim()
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add your Gemini API key in Settings > Secrets to enable AI question generation and assisted prose marking.',
    )
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  })
}

export function isAiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim())
}

export type GeneratedQuestionDraft = {
  kind: QuestionKind
  difficulty: DifficultyLevel
  prompt: string
  options: { label: string; isCorrect: boolean }[]
  modelAnswer: string
  rubric: string
  explanation: string
  marks: number
}

export async function generateAssessmentQuestionsWithAI(params: {
  subject: string
  level: string
  topic: string
  sourceNotes?: string
  questionTypes: QuestionKind[]
  difficulty: DifficultyLevel
  count: number
}): Promise<GeneratedQuestionDraft[]> {
  const ai = getGeminiClient()
  const count = Math.min(Math.max(params.count, 1), 10)

  const prompt = [
    `You are an experienced Kenyan and international curriculum educator creating assessment questions for ${params.subject} (${params.level}).`,
    `Topic: ${params.topic}`,
    `Requested question types: ${params.questionTypes.join(', ')}`,
    `Target difficulty: ${params.difficulty}`,
    `Generate exactly ${count} well-structured questions.`,
    params.sourceNotes
      ? `Base the questions strictly on these uploaded lesson notes:\n${params.sourceNotes.slice(0, 6000)}`
      : 'Cover core concepts, calculations/reasoning, and real-world application.',
    'For mcq and true_false questions, provide 4 options (or 2 for true_false) with exactly one option marked isCorrect=true.',
    'For short_answer, essay, or application questions, provide an empty options array, a clear modelAnswer, and a concise marking rubric.',
  ].join('\n\n')

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction:
        'Return accurate, pedagogically sound assessment questions with marking schemes and rubrics. Never include markdown wrappers outside JSON.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            kind: { type: Type.STRING, description: 'mcq | true_false | short_answer | essay | application' },
            difficulty: { type: Type.STRING, description: 'beginner | intermediate | advanced' },
            prompt: { type: Type.STRING },
            options: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  label: { type: Type.STRING },
                  isCorrect: { type: Type.BOOLEAN },
                },
              },
            },
            modelAnswer: { type: Type.STRING },
            rubric: { type: Type.STRING },
            explanation: { type: Type.STRING },
            marks: { type: Type.INTEGER },
          },
        },
      },
    },
  })

  const raw = (response.text ?? '[]').trim()
  const parsed = JSON.parse(raw) as GeneratedQuestionDraft[]
  return parsed.map((q) => ({
    kind: q.kind || 'mcq',
    difficulty: q.difficulty || params.difficulty,
    prompt: q.prompt,
    options: Array.isArray(q.options) ? q.options : [],
    modelAnswer: q.modelAnswer || '',
    rubric: q.rubric || '',
    explanation: q.explanation || '',
    marks: Number(q.marks) > 0 ? Number(q.marks) : 2,
  }))
}

export type AiProseMarkSuggestion = {
  suggestedMarks: number
  confidence: number
  flaggedUncertain: boolean
  explanation: string
  feedback: string
}

export async function markProseAnswerWithAI(params: {
  questionPrompt: string
  modelAnswer: string
  rubric: string
  maxMarks: number
  studentResponse: string
}): Promise<AiProseMarkSuggestion> {
  const ai = getGeminiClient()

  const prompt = [
    `Evaluate the student's written answer fairly against the teacher's model answer and rubric.`,
    `Question (${params.maxMarks} marks): ${params.questionPrompt}`,
    `Teacher Model Answer: ${params.modelAnswer || 'Not specified'}`,
    `Marking Rubric: ${params.rubric || 'Award marks proportionally for accurate concepts, clarity, and completeness.'}`,
    `Student Response: ${params.studentResponse || '(No response submitted)'}`,
    `Return suggestedMarks between 0 and ${params.maxMarks}, a confidence score between 0 and 1, flaggedUncertain=true if the response is ambiguous, partially off-topic, or borderline (< 0.75 confidence), a brief explanation of marking decisions for the tutor, and constructive feedback for the student.`,
  ].join('\n\n')

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction:
        'You are an academic marking assistant helping a human teacher review student answers. Be fair, transparent, and conservative when uncertain.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          suggestedMarks: { type: Type.NUMBER },
          confidence: { type: Type.NUMBER },
          flaggedUncertain: { type: Type.BOOLEAN },
          explanation: { type: Type.STRING },
          feedback: { type: Type.STRING },
        },
      },
    },
  })

  const raw = (response.text ?? '{}').trim()
  const parsed = JSON.parse(raw) as AiProseMarkSuggestion
  const clampedMarks = Math.max(0, Math.min(params.maxMarks, Number(parsed.suggestedMarks) || 0))
  const confidence = Math.max(0, Math.min(1, Number(parsed.confidence) || 0.5))

  return {
    suggestedMarks: Math.round(clampedMarks * 10) / 10,
    confidence: Math.round(confidence * 100) / 100,
    flaggedUncertain: Boolean(parsed.flaggedUncertain) || confidence < 0.75,
    explanation: parsed.explanation || 'Evaluated against rubric criteria.',
    feedback: parsed.feedback || 'Review model answer for key concepts.',
  }
}
