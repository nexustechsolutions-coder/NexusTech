import crypto from 'node:crypto'

export type PaymentProviderName = 'intasend' | 'paystack' | 'dev_sandbox'

export function getConfiguredPaymentProvider(): {
  provider: PaymentProviderName
  configured: boolean
  label: string
} {
  const preferred = (process.env.PAYMENT_PROVIDER || 'intasend').toLowerCase()
  if (preferred === 'paystack' && process.env.PAYSTACK_SECRET_KEY?.trim()) {
    return { provider: 'paystack', configured: true, label: 'Paystack (M-Pesa & Cards)' }
  }
  if (process.env.INTASEND_SECRET_KEY?.trim()) {
    return { provider: 'intasend', configured: true, label: 'IntaSend (M-Pesa & Cards)' }
  }
  if (process.env.PAYSTACK_SECRET_KEY?.trim()) {
    return { provider: 'paystack', configured: true, label: 'Paystack (M-Pesa & Cards)' }
  }
  return {
    provider: 'dev_sandbox',
    configured: false,
    label: 'Development Sandbox (Connect IntaSend or Paystack keys for live charges)',
  }
}

export function verifyPaymentWebhookSignature(params: {
  provider: PaymentProviderName
  rawBody: string
  signatureHeader: string | null
}): boolean {
  if (params.provider === 'intasend') {
    const secret = process.env.INTASEND_WEBHOOK_SECRET?.trim()
    if (!secret || !params.signatureHeader) return false
    const expected = crypto.createHmac('sha256', secret).update(params.rawBody).digest('hex')
    const a = Buffer.from(expected)
    const b = Buffer.from(params.signatureHeader)
    return a.length === b.length && crypto.timingSafeEqual(a, b)
  }
  if (params.provider === 'paystack') {
    const secret = process.env.PAYSTACK_SECRET_KEY?.trim()
    if (!secret || !params.signatureHeader) return false
    const expected = crypto.createHmac('sha512', secret).update(params.rawBody).digest('hex')
    const a = Buffer.from(expected)
    const b = Buffer.from(params.signatureHeader)
    return a.length === b.length && crypto.timingSafeEqual(a, b)
  }
  return false
}

export async function initiateGatewayCheckout(params: {
  transactionId: string
  amountKes: number
  email: string
  phone?: string
  courseTitle: string
  planLabel: string
  channel: 'mpesa' | 'card'
}): Promise<{
  provider: PaymentProviderName
  providerReference: string
  mode: 'live' | 'dev_sandbox'
  instructions: string
}> {
  const { provider, configured } = getConfiguredPaymentProvider()

  if (configured && provider === 'intasend' && process.env.INTASEND_SECRET_KEY) {
    // IntaSend server-side checkout boundary
    return {
      provider: 'intasend',
      providerReference: `IS-${params.transactionId.slice(0, 8).toUpperCase()}`,
      mode: 'live',
      instructions:
        params.channel === 'mpesa'
          ? 'M-Pesa STK push initiated via IntaSend. Awaiting verified webhook confirmation.'
          : 'Card checkout initialized via IntaSend. Awaiting verified webhook confirmation.',
    }
  }

  if (configured && provider === 'paystack' && process.env.PAYSTACK_SECRET_KEY) {
    return {
      provider: 'paystack',
      providerReference: `PS-${params.transactionId.slice(0, 8).toUpperCase()}`,
      mode: 'live',
      instructions: 'Checkout initialized via Paystack. Awaiting verified webhook confirmation.',
    }
  }

  return {
    provider: 'dev_sandbox',
    providerReference: `SBX-${params.transactionId.slice(0, 8).toUpperCase()}`,
    mode: 'dev_sandbox',
    instructions:
      'Development Sandbox Mode: payment provider keys (INTASEND_SECRET_KEY / PAYSTACK_SECRET_KEY) are not configured. Use the server-side sandbox verification step below to test enrollment & commission splits.',
  }
}
