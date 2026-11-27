import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requestPasswordReset } from '@/lib/server/domain'

const schema = z.object({ email: z.string().email() })

export async function POST(req: NextRequest) {
  const body = await req.json()
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Valid email is required.' }, { status: 400 })
  }
  const result = requestPasswordReset(parsed.data.email)
  return NextResponse.json({
    ok: true,
    message: 'If an account matches that email, reset instructions have been issued.',
    ...result,
  })
}
