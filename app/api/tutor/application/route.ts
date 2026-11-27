import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getAuthenticatedUser, upsertTutorApplication } from '@/lib/server/domain'

const docSchema = z.object({
  kind: z.enum(['national_id', 'passport', 'certificate', 'transcript', 'cv', 'tsc', 'good_conduct', 'other']),
  fileName: z.string().min(1).max(180),
  mimeType: z.string().min(3).max(100),
  sizeBytes: z.number().int().positive().max(15_000_000),
})

const schema = z.object({
  fullLegalName: z.string().min(2).max(120),
  email: z.string().email(),
  phone: z.string().min(5).max(30),
  residentialAddress: z.string().min(3).max(200),
  idNumber: z.string().min(3).max(60),
  teachingType: z.enum(['Academic School', 'University / Tertiary', 'Coding / Skills', 'Languages']),
  teachesMinors: z.boolean(),
  tscNumber: z.string().max(60).optional(),
  experienceYears: z.number().int().min(0).max(60),
  qualificationsSummary: z.string().min(5).max(1000),
  referencesSummary: z.string().min(5).max(600),
  subjects: z.array(z.string()).min(1),
  levels: z.array(z.enum(['Primary', 'Junior School', 'Senior School', 'University', 'Professional'])).min(1),
  submitNow: z.boolean().optional(),
  newDocuments: z.array(docSchema).optional(),
})

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const body = await req.json()
    const parsed = schema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Please complete all required verification fields.' },
        { status: 400 },
      )
    }
    const application = upsertTutorApplication(user.id, parsed.data)
    return NextResponse.json({ application })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to save tutor application.' },
      { status: 400 },
    )
  }
}
