import { NextRequest, NextResponse } from 'next/server'
import { exportSyncPayloadForUser, getAuthenticatedUser } from '@/lib/server/domain'

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })
  }
  return NextResponse.json(exportSyncPayloadForUser(user))
}
