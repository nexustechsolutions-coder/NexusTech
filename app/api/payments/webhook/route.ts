import { NextRequest, NextResponse } from 'next/server'
import { verifyPaymentWebhookSignature, type PaymentProviderName } from '@/lib/integrations/payments'
import { verifyAndCompletePayment } from '@/lib/server/domain'

export async function POST(req: NextRequest) {
  const rawBody = await req.text()
  const provider = (req.nextUrl.searchParams.get('provider') || 'intasend') as PaymentProviderName
  const sig =
    req.headers.get('x-intasend-signature') ||
    req.headers.get('x-paystack-signature') ||
    req.headers.get('x-webhook-signature')

  if (!verifyPaymentWebhookSignature({ provider, rawBody, signatureHeader: sig })) {
    return NextResponse.json({ error: 'Invalid webhook signature.' }, { status: 401 })
  }

  try {
    const payload = JSON.parse(rawBody) as {
      paymentId?: string
      providerReference?: string
      status?: string
    }
    if (!payload.paymentId) {
      return NextResponse.json({ error: 'Missing paymentId in webhook payload.' }, { status: 400 })
    }
    if (payload.status !== 'COMPLETE' && payload.status !== 'success') {
      return NextResponse.json({ received: true, ignored: true })
    }

    const result = verifyAndCompletePayment({
      paymentId: payload.paymentId,
      actorId: `webhook:${provider}`,
      actorName: `${provider} webhook`,
      providerReference: payload.providerReference,
    })
    return NextResponse.json({ ok: true, enrollmentId: result.enrollment.id })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Webhook processing failed.' },
      { status: 400 },
    )
  }
}
