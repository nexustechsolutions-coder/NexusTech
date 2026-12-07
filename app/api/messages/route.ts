import crypto from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getRawFirebaseToken, isEmailVerifiedOrAdmin } from '@/lib/server/auth'
import {
  getAuthenticatedUser,
  getUserIdsSet,
  hasActiveEnrollment,
  isAdminUser,
  matchesUserId,
  pushNotification,
} from '@/lib/server/domain'
import {
  persistConversationToFirestoreRest,
  persistMessagesReadToFirestoreRest,
} from '@/lib/server/firestore-rest'
import { getStore, persistStore } from '@/lib/server/store'
import type { AppRole, Conversation } from '@/lib/types'

const schema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('start'),
    kind: z.enum(['tutor_admin', 'student_tutor', 'support']),
    subject: z.string().trim().min(3, 'Subject must be at least 3 characters.').max(160),
    body: z.string().trim().min(2, 'Message body cannot be empty.').max(2000),
    recipientId: z.string().optional(),
  }),
  z.object({
    action: z.literal('send'),
    conversationId: z.string().min(1),
    body: z.string().trim().min(1, 'Message body cannot be empty.').max(2000),
    attachmentName: z.string().optional(),
  }),
  z.object({
    action: z.literal('mark_read'),
    conversationId: z.string().min(1),
  }),
])

async function extractFirebaseIdToken(req: NextRequest): Promise<string | undefined> {
  const authHeader = req.headers.get('authorization')
  if (authHeader?.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim()
    if (bearer.split('.').length === 3) return bearer
  }
  return (await getRawFirebaseToken(req)) ?? undefined
}

function enrichConversation(conv: Conversation, currentUserIdSet: Set<string>, isAdmin: boolean) {
  const store = getStore()
  const tutorIdCandidate =
    conv.tutorUid ||
    conv.participantIds.find((pid) => {
      const u = store.users.find((usr) => usr.id === pid || usr.firebaseUid === pid)
      return u && u.roles.includes('tutor') && !u.roles.includes('admin')
    })
  const tutorUser = tutorIdCandidate
    ? store.users.find((u) => u.id === tutorIdCandidate || u.firebaseUid === tutorIdCandidate)
    : undefined

  const unreadCount = conv.messages.filter((m) => {
    const sentBySelf = currentUserIdSet.has(m.senderId)
    if (sentBySelf) return false
    if (isAdmin && m.senderRole === 'admin') return false
    return m.isRead !== true
  }).length

  const sortedMessages = [...conv.messages].sort(
    (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime(),
  )
  const latestMsg = sortedMessages[sortedMessages.length - 1]
  return {
    ...conv,
    messages: sortedMessages,
    lastMessageAt: conv.lastMessageAt || latestMsg?.createdAt || conv.createdAt,
    lastMessagePreview:
      conv.lastMessagePreview || (latestMsg ? latestMsg.body.slice(0, 140) : undefined),
    tutorName: tutorUser?.fullName,
    tutorEmail: tutorUser?.email,
    unreadCount,
  }
}

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isEmailVerifiedOrAdmin(user)) {
    return NextResponse.json(
      { error: 'Please verify your email address before reading messages.', code: 'EMAIL_NOT_VERIFIED' },
      { status: 403 },
    )
  }

  const store = getStore()
  const isAdmin = isAdminUser(user)
  const userIds = getUserIdsSet(user)
  const url = new URL(req.url)
  const q = (url.searchParams.get('q') || '').trim().toLowerCase()
  const kindFilter = (url.searchParams.get('kind') || '').trim()

  let filtered = isAdmin
    ? store.conversations
    : store.conversations.filter(
        (c) =>
          c.participantIds.some((pid) => userIds.has(pid)) ||
          Boolean(c.tutorUid && userIds.has(c.tutorUid)),
      )

  if (kindFilter && kindFilter !== 'all') {
    filtered = filtered.filter((c) => c.kind === kindFilter)
  }

  const enriched = filtered
    .map((conv) => enrichConversation(conv, userIds, isAdmin))
    .filter((conv) => {
      if (!q) return true
      return (
        conv.subject.toLowerCase().includes(q) ||
        (conv.tutorName || '').toLowerCase().includes(q) ||
        (conv.tutorEmail || '').toLowerCase().includes(q) ||
        (conv.lastMessagePreview || '').toLowerCase().includes(q) ||
        conv.messages.some(
          (m) =>
            m.body.toLowerCase().includes(q) || m.senderName.toLowerCase().includes(q),
        )
      )
    })
    .sort(
      (a, b) =>
        new Date(b.lastMessageAt || b.createdAt).getTime() -
        new Date(a.lastMessageAt || a.createdAt).getTime(),
    )

  const totalUnread = enriched.reduce((sum, c) => sum + c.unreadCount, 0)
  return NextResponse.json({ conversations: enriched, totalUnread })
}

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isEmailVerifiedOrAdmin(user)) {
    return NextResponse.json(
      { error: 'Please verify your email address before sending messages.', code: 'EMAIL_NOT_VERIFIED' },
      { status: 403 },
    )
  }

  const idToken = await extractFirebaseIdToken(req)
  const raw = await req.json()
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message || 'Invalid message request.'
    return NextResponse.json({ error: firstIssue }, { status: 400 })
  }

  const store = getStore()
  const isAdmin = isAdminUser(user)
  const senderRole: AppRole = isAdmin
    ? 'admin'
    : user.roles.includes('tutor')
      ? 'tutor'
      : 'student'
  const nowIso = new Date().toISOString()

  const data = parsed.data
  if (data.action === 'start') {
    const admin = store.users.find((u) => u.roles.includes('admin') && !u.isSuspended)
    let targetId = admin?.id || user.id
    let resolvedTutorUid: string | undefined =
      data.kind === 'tutor_admin' && senderRole === 'tutor' ? user.id : undefined

    if (data.kind === 'student_tutor') {
      if (!data.recipientId) {
        return NextResponse.json({ error: 'Recipient is required for student-tutor messages.' }, { status: 400 })
      }
      const recipient = store.users.find((u) => matchesUserId(data.recipientId, u))
      const resolvedRecipientId = recipient?.id || data.recipientId
      if (!isAdmin) {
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
      resolvedTutorUid = senderRole === 'tutor' ? user.id : resolvedRecipientId
    } else if (data.recipientId && isAdmin) {
      targetId = data.recipientId
      const targetUser = store.users.find((u) => matchesUserId(targetId, u))
      if (targetUser?.roles.includes('tutor')) {
        resolvedTutorUid = targetUser.id
      }
    }

    const firstMsg = {
      id: `msg-${crypto.randomUUID().slice(0, 12)}`,
      senderId: user.id,
      senderName: user.fullName,
      senderRole,
      body: data.body.trim(),
      isRead: false,
      createdAt: nowIso,
    }
    const conv: Conversation = {
      id: `conv-${crypto.randomUUID().slice(0, 12)}`,
      kind: data.kind,
      subject: data.subject.trim(),
      participantIds: Array.from(new Set([user.id, targetId])),
      ...(resolvedTutorUid ? { tutorUid: resolvedTutorUid } : {}),
      adminGroup: data.kind === 'tutor_admin' || data.kind === 'support',
      status: 'open',
      lastMessageAt: nowIso,
      lastMessagePreview: firstMsg.body.slice(0, 140),
      messages: [firstMsg],
      createdAt: nowIso,
      updatedAt: nowIso,
    }

    if (idToken) {
      const persisted = await persistConversationToFirestoreRest({
        conversation: conv,
        message: firstMsg,
        creatorId: user.firebaseUid || user.id,
        creatorRole: senderRole,
        idToken,
      })
      if (!persisted.ok) {
        return NextResponse.json(
          {
            error: 'Unable to save message to Firestore right now. Your draft has been preserved—please retry.',
            retryable: true,
            detail: persisted.error,
          },
          { status: 502 },
        )
      }
    }

    store.conversations.unshift(conv)
    if (!matchesUserId(targetId, user)) {
      pushNotification({
        userId: targetId,
        category: 'message',
        title: `New message: ${conv.subject}`,
        body: `${user.fullName}: ${data.body.slice(0, 100)}`,
        link: targetId === admin?.id ? '/admin/messages' : '/tutor/messages',
      })
    }
    persistStore()
    return NextResponse.json(
      { conversation: enrichConversation(conv, getUserIdsSet(user), isAdmin) },
      { status: 201 },
    )
  }

  const conv = store.conversations.find((c) => c.id === data.conversationId)
  if (!conv) return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 })
  const isParticipant =
    conv.participantIds.some((pid) => matchesUserId(pid, user)) ||
    Boolean(conv.tutorUid && matchesUserId(conv.tutorUid, user))
  if (!isParticipant && !isAdmin) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  if (data.action === 'mark_read') {
    const userIds = getUserIdsSet(user)
    const toMark = conv.messages.filter((m) => {
      if (userIds.has(m.senderId)) return false
      if (isAdmin && m.senderRole === 'admin') return false
      return m.isRead !== true
    })
    for (const m of toMark) {
      m.isRead = true
      m.readAt = nowIso
    }
    conv.updatedAt = nowIso
    persistStore()
    if (idToken && toMark.length > 0) {
      await persistMessagesReadToFirestoreRest({
        conversationId: conv.id,
        messages: toMark,
        readerUid: user.firebaseUid || user.id,
        readAtIso: nowIso,
        isAdminReader: isAdmin,
        idToken,
      }).catch(() => null)
    }
    return NextResponse.json({ conversation: enrichConversation(conv, userIds, isAdmin) })
  }

  // action === 'send'
  const newMsg = {
    id: `msg-${crypto.randomUUID().slice(0, 12)}`,
    senderId: user.id,
    senderName: user.fullName,
    senderRole,
    body: data.body.trim(),
    ...(data.attachmentName ? { attachmentName: data.attachmentName } : {}),
    isRead: false,
    createdAt: nowIso,
  }

  const candidateParticipants = Array.from(new Set([...conv.participantIds, user.id]))
  const prevLastAt = conv.lastMessageAt
  const prevPreview = conv.lastMessagePreview
  const prevUpdatedAt = conv.updatedAt
  const prevParticipants = [...conv.participantIds]

  conv.participantIds = candidateParticipants
  conv.lastMessageAt = nowIso
  conv.lastMessagePreview = newMsg.body.slice(0, 140)
  conv.updatedAt = nowIso
  conv.messages.push(newMsg)

  if (idToken) {
    const persisted = await persistConversationToFirestoreRest({
      conversation: conv,
      message: newMsg,
      creatorId: conv.tutorUid || conv.participantIds[0] || user.id,
      creatorRole: senderRole,
      idToken,
    })
    if (!persisted.ok) {
      // Roll back local mutation so message never appears "sent" without Firestore persistence
      conv.messages.pop()
      conv.participantIds = prevParticipants
      conv.lastMessageAt = prevLastAt
      conv.lastMessagePreview = prevPreview
      conv.updatedAt = prevUpdatedAt
      return NextResponse.json(
        {
          error: 'Unable to save reply to Firestore right now. Please retry.',
          retryable: true,
          detail: persisted.error,
        },
        { status: 502 },
      )
    }
  }

  for (const pid of conv.participantIds) {
    if (!matchesUserId(pid, user)) {
      pushNotification({
        userId: pid,
        category: 'message',
        title: `New reply: ${conv.subject}`,
        body: `${user.fullName}: ${newMsg.body.slice(0, 100)}`,
        link: isAdmin ? '/tutor/messages' : '/admin/messages',
      })
    }
  }

  persistStore()
  return NextResponse.json({ conversation: enrichConversation(conv, getUserIdsSet(user), isAdmin) })
}
