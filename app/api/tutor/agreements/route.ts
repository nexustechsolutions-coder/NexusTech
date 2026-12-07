import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getRawFirebaseToken, hasAnyRole, isEmailVerifiedOrAdmin } from '@/lib/server/auth'
import {
  acceptCommissionAgreement,
  getAuthenticatedUser,
  getTutorPaymentAgreementState,
  isVerifiedTutorAccount,
} from '@/lib/server/domain'
import { persistAgreementAcceptanceToFirestoreRest } from '@/lib/server/firestore-rest'
import { getStore } from '@/lib/server/store'

const schema = z.object({
  agreementId: z.string().min(1),
  acceptedCheckbox: z.literal(true, {
    message: 'You must tick the confirmation checkbox before accepting the payment agreement.',
  }),
})

async function extractFirebaseIdToken(req: NextRequest): Promise<string | undefined> {
  const authHeader = req.headers.get('authorization')
  if (authHeader?.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim()
    if (bearer.split('.').length === 3) return bearer
  }
  return (await getRawFirebaseToken(req)) ?? undefined
}

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isEmailVerifiedOrAdmin(user) || !hasAnyRole(user, ['tutor', 'admin'])) {
    return NextResponse.json({ error: 'Tutor access required.' }, { status: 403 })
  }
  const store = getStore()
  const state = getTutorPaymentAgreementState(user, store)
  return NextResponse.json({
    agreements: state.agreements,
    acceptances: state.acceptances,
    state: {
      hasAcceptedLatest: state.hasAcceptedLatest,
      latestAgreement: state.latestAgreement,
      pendingAgreement: state.pendingAgreement,
      activeAgreement: state.activeAgreement,
      latestAcceptance: state.latestAcceptance,
    },
    settings: {
      payoutSchedule: store.settings.payoutSchedule,
      minPayoutKes: store.settings.minPayoutKes,
    },
  })
}

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasAnyRole(user, ['tutor', 'admin']) || !isVerifiedTutorAccount(user)) {
    return NextResponse.json({ error: 'Verified tutor access required.' }, { status: 403 })
  }
  try {
    const idToken = await extractFirebaseIdToken(req)
    const body = await req.json()
    const parsed = schema.safeParse(body)
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message || 'Agreement ID and checkbox confirmation required.'
      return NextResponse.json({ error: firstIssue }, { status: 400 })
    }
    const agreement = acceptCommissionAgreement(parsed.data.agreementId, user)
    const store = getStore()
    const acceptance =
      store.paymentAgreementAcceptances.find(
        (acc) => acc.agreementId === agreement.id && acc.status === 'active',
      ) || store.paymentAgreementAcceptances[0]

    if (idToken && acceptance) {
      await persistAgreementAcceptanceToFirestoreRest({
        agreement,
        acceptance,
        idToken,
      }).catch(() => null)
    }

    return NextResponse.json({
      agreement,
      acceptance,
      state: getTutorPaymentAgreementState(user, store),
    })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to accept agreement.' },
      { status: 400 },
    )
  }
}
