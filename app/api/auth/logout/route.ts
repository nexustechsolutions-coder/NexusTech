import { NextRequest, NextResponse } from 'next/server'
import { buildSessionCookieHeader } from '@/lib/server/auth'

export async function POST(req: NextRequest) {
  const res = NextResponse.json({ ok: true })
  res.headers.set('Set-Cookie', buildSessionCookieHeader('', req, true))
  return res
}
