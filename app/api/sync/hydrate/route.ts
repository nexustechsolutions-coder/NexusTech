import { NextRequest, NextResponse } from 'next/server'
import { getAuthenticatedUser, hydrateStoreFromFirestore, upsertFirebaseUser } from '@/lib/server/domain'
import { verifyFirebaseIdToken } from '@/lib/server/firebase-token'

export async function POST(req: NextRequest) {
  try {
    const payload = (await req.json()) as Record<string, unknown>
    let user = await getAuthenticatedUser(req)

    const authHeader = req.headers.get('authorization') || ''
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
    if (!user && idToken) {
      const decoded = await verifyFirebaseIdToken(idToken)
      user = upsertFirebaseUser({
        uid: decoded.uid,
        email: decoded.email,
        fullName: decoded.name,
      })
    }

    hydrateStoreFromFirestore({ payload, user })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to hydrate store.' },
      { status: 400 },
    )
  }
}
