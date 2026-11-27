import { NextRequest, NextResponse } from 'next/server'
import { verifyCertificatePublic } from '@/lib/server/domain'

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get('code') || ''
  if (!code.trim()) {
    return NextResponse.json({ error: 'Verification code is required.' }, { status: 400 })
  }
  const result = verifyCertificatePublic(code)
  return NextResponse.json(result)
}
