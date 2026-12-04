import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { isEmailVerifiedOrAdmin } from '@/lib/server/auth'
import {
  getAuthenticatedUser,
  hasActiveEnrollment,
  isAdminUser,
  matchesUserId,
  pushNotification,
} from '@/lib/server/domain'
import { getStore, persistStore } from '@/lib/server/store'
import type { AppRole } from '@/lib/types'

const schema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('start'),
    kind: z.enum(['tutor_admin', 'student_tutor', 'support']),
    subject: z.string().min(3).max(160),
    body: z.string().min(2).max(2000),
    recipientId: z.string().optional(),
  }),
  z.object({
    action: z.literal('send'),
    conversationId: z.string().min(1),
    body: z.string().min(1).max(2000),
    attachmentName: z.string().optional(),
  }),
])

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isEmailVerifiedOrAdmin(user)) {
    return NextResponse.json(
      { error: 'Please verify your email address before sending messages.', code: 'EMAIL_NOT_VERIFIED' },
      { status: 403 },
    )
  }

  const raw = await req.json()
  const parsed = schema.safeParse(raw)
  if (!parsed.success) return NextResponse.json({ error: 'Invalid message request.' }, { status: 400 })

  const store = getStore()
  const senderRole: AppRole = user.roles.includes('admin')
    ? 'admin'
    : user.roles.includes('tutor')
      ? 'tutor'
      : 'student'

  const data = parsed.data
  if (data.action === 'start') {
    const admin = store.users.find((u) => u.roles.includes('admin'))
    let targetId = admin?.id || user.id
    if (data.kind === 'student_tutor') {
      if (!data.recipientId) {
        return NextResponse.json({ error: 'Recipient is required for student-tutor messages.' }, { status: 400 })
      }
      const recipient = store.users.find((u) => matchesUserId(data.recipientId, u))
      const resolvedRecipientId = recipient?.id || data.recipientId
      if (!isAdminUser(user)) {
        const userEnrolledWithTutor = store.courses.some(
          (c) =>
            (c.tutorId === resolvedRecipientId || c.tutorId === data.recipientId) &&
            hasActiveEnrollment(user.id, c.id),
        )
        const tutorTeachingStudent = store.courses.some(
          (c) => matchesUserId(c.tutorId, user) && hasActiveEnrollment(resolvedRecipientId, c.id),
        )
        if (!userEnrolledWithTutor && !tutorTeachingStudent) {
          return NextResponse.json(
            { error: 'Direct messaging is limited to your active enrolled tutors or students.' },
            { status: 403 },
          )
        }
      }
      targetId = resolvedRecipientId
    } else if (data.recipientId && isAdminUser(user)) {
      targetId = data.recipientId
    }
    const conv = {
      id: `conv-${Date.now()}`,
      kind: data.kind,
      subject: data.subject.trim(),
      participantIds: Array.from(new Set([user.id, targetId])),
      messages: [
        {
          id: `msg-${Date.now()}`,
          senderId: user.id,
          senderName: user.fullName,
          senderRole,
          body: data.body.trim(),
          createdAt: new Date().toISOString(),
        },
      ],
      createdAt: new Date().toISOString(),
    }
    store.conversations.unshift(conv)
    if (!matchesUserId(targetId, user)) {
      pushNotification({
        userId: targetId,
        category: 'message',
        title: `New message: ${conv.subject}`,
        body: `${user.fullName}: ${data.body.slice(0, 100)}`,
      })
    }
    persistStore()
    return NextResponse.json({ conversation: conv }, { status: 201 })
  }

  const conv = store.conversations.find((c) => c.id === data.conversationId)
  if (!conv) return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 })
  if (!conv.participantIds.some((pid) => matchesUserId(pid, user)) && !isAdminUser(user)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  conv.messages.push({
    id: `msg-${Date.now()}`,
    senderId: user.id,
    senderName: user.fullName,
    senderRole,
    body: data.body.trim(),
    attachmentName: data.attachmentName,
    createdAt: new Date().toISOString(),
  })
  persistStore()
  return NextResponse.json({ conversation: conv })
}
