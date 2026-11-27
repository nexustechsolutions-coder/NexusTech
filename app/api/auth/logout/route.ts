import { NextRequest, NextResponse } from 'next/server'
import { buildFirebaseTokenCookieHeader, buildSessionCookieHeader } from '@/lib/server/auth'

export async function POST(req: NextRequest) {
  const res = NextResponse.json({ ok: true })
  res.headers.append('Set-Cookie', buildSessionCookieHeader('', req, true))
  res.headers.append('Set-Cookie', buildFirebaseTokenCookieHeader('', req, true))
  return res
}
