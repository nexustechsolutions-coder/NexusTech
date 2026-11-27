import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { resetPasswordWithToken } from '@/lib/server/domain'

const schema = z.object({
  token: z.string().min(10),
  password: z.string().min(8).max(128),
})

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const parsed = schema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: 'Valid token and password (8+ chars) required.' }, { status: 400 })
    }
    resetPasswordWithToken(parsed.data.token, parsed.data.password)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to reset password.' },
      { status: 400 },
    )
  }
}
