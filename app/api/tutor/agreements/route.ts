import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { hasAnyRole } from '@/lib/server/auth'
import { acceptCommissionAgreement, getAuthenticatedUser, isVerifiedTutorAccount } from '@/lib/server/domain'

const schema = z.object({
  agreementId: z.string().min(1),
})

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!hasAnyRole(user, ['tutor', 'admin']) || !isVerifiedTutorAccount(user!)) {
    return NextResponse.json({ error: 'Verified tutor access required.' }, { status: 403 })
  }
  try {
    const body = await req.json()
    const parsed = schema.safeParse(body)
    if (!parsed.success) return NextResponse.json({ error: 'Agreement ID required.' }, { status: 400 })
    const agreement = acceptCommissionAgreement(parsed.data.agreementId, user!)
    return NextResponse.json({ agreement })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to accept agreement.' },
      { status: 400 },
    )
  }
}
