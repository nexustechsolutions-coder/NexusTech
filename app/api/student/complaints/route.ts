import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getAuthenticatedUser, pushNotification } from '@/lib/server/domain'
import { getStore, persistStore } from '@/lib/server/store'

const schema = z.object({
  category: z.enum(['Payment & Billing', 'Tutor Conduct', 'Academic Marking', 'Safeguarding', 'Technical']),
  subject: z.string().min(3).max(160),
  description: z.string().min(10).max(2000),
})

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json()
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Please provide subject and detailed description.' }, { status: 400 })
  }

  const store = getStore()
  const complaint = {
    id: `cmp-${Date.now()}`,
    reporterId: user.id,
    reporterName: user.fullName,
    ...parsed.data,
    status: 'open' as const,
    createdAt: new Date().toISOString(),
  }
  store.complaints.unshift(complaint)

  for (const admin of store.users.filter((u) => u.roles.includes('admin'))) {
    pushNotification({
      userId: admin.id,
      category: 'complaint',
      title: `New ${parsed.data.category} report`,
      body: parsed.data.subject,
      link: '/admin/complaints',
    })
  }
  persistStore()
  return NextResponse.json({ complaint }, { status: 201 })
}
