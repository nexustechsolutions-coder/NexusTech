import { NextRequest, NextResponse } from 'next/server'
import { getAuthenticatedUser } from '@/lib/server/domain'
import { getStore, persistStore } from '@/lib/server/store'

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const items = getStore().notifications.filter((n) => n.userId === user.id)
  return NextResponse.json({ notifications: items })
}

export async function PATCH(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const store = getStore()
  const now = new Date().toISOString()
  for (const n of store.notifications) {
    if (n.userId === user.id && !n.readAt) {
      n.readAt = now
    }
  }
  persistStore()
  return NextResponse.json({ ok: true })
}
