import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getConfiguredPaymentProvider } from '@/lib/integrations/payments'
import { isEmailVerifiedOrAdmin } from '@/lib/server/auth'
import {
  getAuthenticatedUser,
  isAdminUser,
  matchesUserId,
  verifyAndCompletePayment,
} from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

const schema = z.object({
  paymentId: z.string().min(1),
  providerReference: z.string().optional(),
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

  try {
    const body = await req.json()
    const parsed = schema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: 'Payment ID is required.' }, { status: 400 })
    }

    const tx = getStore().paymentTransactions.find((p) => p.id === parsed.data.paymentId)
    if (!tx) return NextResponse.json({ error: 'Payment not found.' }, { status: 404 })

    const isAdmin = isAdminUser(user)
    if (!matchesUserId(tx.studentId, user) && !isAdmin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    // In production with real provider keys configured, only webhooks or admins may verify payments.
    const providerCfg = getConfiguredPaymentProvider()
    if (providerCfg.configured && !isAdmin) {
      return NextResponse.json(
        {
          error:
            'Live payment provider is active. Enrollment unlocks automatically once the signed provider webhook confirms payment.',
        },
        { status: 403 },
      )
    }

    const result = verifyAndCompletePayment({
      paymentId: parsed.data.paymentId,
      actorId: user.id,
      actorName: user.fullName,
      providerReference: parsed.data.providerReference,
    })

    return NextResponse.json(result)
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Payment verification failed.' },
      { status: 400 },
    )
  }
}
