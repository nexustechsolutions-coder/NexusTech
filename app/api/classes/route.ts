import crypto from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import {
  buildDailyRoomName,
  createClassroomAccessToken,
  DailyIntegrationError,
  provisionClassroomRoom,
} from '@/lib/integrations/daily'
import { getRawFirebaseToken, hasAnyRole, isEmailVerifiedOrAdmin } from '@/lib/server/auth'
import {
  canUserJoinLiveClass,
  createLiveClass,
  getAuthenticatedUser,
  getUserIdsSet,
  isAdminUser,
  isVerifiedTutorAccount,
  matchesUserId,
  pushNotification,
  validateLiveClassSchedule,
} from '@/lib/server/domain'
import { persistLiveClassToFirestoreRest } from '@/lib/server/firestore-rest'
import { getStore, persistStore } from '@/lib/server/store'

const scheduleSchema = z.object({
  action: z.literal('schedule'),
  courseId: z.string().min(1),
  title: z.string().trim().min(3, 'Class title must be at least 3 characters.').max(160),
  description: z.string().trim().max(600).default(''),
  scheduledStart: z.string().min(10),
  durationMinutes: z.number().int().min(10).max(300),
  authorizedStudentIds: z.array(z.string().min(1)).max(200).optional(),
})

const statusSchema = z.object({
  action: z.literal('status'),
  classId: z.string().min(1),
  status: z.enum(['scheduled', 'live', 'completed', 'postponed', 'cancelled']),
  recordingPath: z.string().optional(),
})

const startOrJoinSchema = z.object({
  action: z.enum(['start', 'join']),
  classId: z.string().min(1),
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
  if (!isEmailVerifiedOrAdmin(user)) {
    return NextResponse.json(
      { error: 'Please verify your email address before viewing live classes.', code: 'EMAIL_NOT_VERIFIED' },
      { status: 403 },
    )
  }

  const store = getStore()
  const userIds = getUserIdsSet(user)
  const isAdmin = isAdminUser(user)
  const isVerifiedTutor = hasAnyRole(user, ['tutor', 'admin']) && isVerifiedTutorAccount(user, store)

  if (isAdmin) {
    return NextResponse.json({ classes: store.liveClasses })
  }

  if (isVerifiedTutor && user.activeRole === 'tutor') {
    const classes = store.liveClasses.filter((c) => userIds.has(c.tutorId))
    return NextResponse.json({ classes })
  }

  const activeCourseIds = new Set(
    store.enrollments
      .filter((e) => userIds.has(e.studentId) && e.status === 'active')
      .map((e) => e.courseId),
  )

  const studentClasses = store.liveClasses.filter((cls) => {
    if (!activeCourseIds.has(cls.courseId)) return false
    if (Array.isArray(cls.authorizedStudentIds) && cls.authorizedStudentIds.length > 0) {
      return cls.authorizedStudentIds.some((id) => userIds.has(id))
    }
    return true
  })

  return NextResponse.json({ classes: studentClasses })
}

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isEmailVerifiedOrAdmin(user)) {
    return NextResponse.json(
      { error: 'Please verify your email address before joining or managing live classes.', code: 'EMAIL_NOT_VERIFIED' },
      { status: 403 },
    )
  }

  try {
    const idToken = await extractFirebaseIdToken(req)
    const raw = await req.json()
    if (raw.action === 'schedule') {
      if (!hasAnyRole(user, ['tutor', 'admin']) || !isVerifiedTutorAccount(user)) {
        return NextResponse.json({ error: 'Verified tutor access required.' }, { status: 403 })
      }
      const parsed = scheduleSchema.safeParse(raw)
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0]?.message || 'Invalid class details.'
        return NextResponse.json({ error: firstIssue }, { status: 400 })
      }

      const validated = validateLiveClassSchedule(user, parsed.data)
      const clsId = `cls-${crypto.randomUUID().slice(0, 12)}`
      const roomName = buildDailyRoomName(clsId)

      const provisioned = await provisionClassroomRoom({
        classId: clsId,
        roomName,
        title: parsed.data.title,
        scheduledStartIso: validated.scheduledStartIso,
        durationMinutes: parsed.data.durationMinutes,
      })

      const liveClass = createLiveClass(user, {
        ...parsed.data,
        id: clsId,
        roomName: provisioned.roomName,
        roomUrl: provisioned.roomUrl,
        provider: provisioned.provider,
      })

      if (idToken) {
        await persistLiveClassToFirestoreRest({ liveClass, idToken, isCreate: true }).catch(() => null)
      }

      return NextResponse.json({ liveClass, room: provisioned }, { status: 201 })
    }

    if (raw.action === 'status') {
      const parsed = statusSchema.safeParse(raw)
      if (!parsed.success) return NextResponse.json({ error: 'Invalid status update.' }, { status: 400 })
      const store = getStore()
      const cls = store.liveClasses.find((c) => c.id === parsed.data.classId)
      if (!cls) return NextResponse.json({ error: 'Class not found.' }, { status: 404 })
      if (!matchesUserId(cls.tutorId, user) && !isAdminUser(user)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      }

      const nowIso = new Date().toISOString()
      cls.status = parsed.data.status
      cls.updatedAt = nowIso
      if (parsed.data.status === 'live' && !cls.startedAt) {
        cls.startedAt = nowIso
        cls.startedBy = user.firebaseUid || user.id
      }
      if (parsed.data.status === 'completed') cls.completedAt = nowIso
      if (parsed.data.status === 'cancelled') cls.cancelledAt = nowIso
      if (parsed.data.recordingPath) cls.recordingPath = parsed.data.recordingPath

      for (const enr of store.enrollments.filter((e) => e.courseId === cls.courseId && e.status === 'active')) {
        if (
          Array.isArray(cls.authorizedStudentIds) &&
          cls.authorizedStudentIds.length > 0 &&
          !cls.authorizedStudentIds.includes(enr.studentId)
        ) {
          continue
        }
        pushNotification({
          userId: enr.studentId,
          category: 'live_class',
          title: `Live class ${parsed.data.status}: ${cls.title}`,
          body:
            parsed.data.status === 'live'
              ? 'Your tutor has started the live classroom. Join now.'
              : parsed.data.status === 'cancelled'
                ? 'This scheduled live class was cancelled by your tutor.'
                : `Class status updated to ${parsed.data.status}.`,
          link: '/student/classes',
        })
      }
      persistStore()
      if (idToken) {
        await persistLiveClassToFirestoreRest({ liveClass: cls, idToken, isCreate: false }).catch(() => null)
      }
      return NextResponse.json({ liveClass: cls })
    }

    if (raw.action === 'start' || raw.action === 'join') {
      const parsed = startOrJoinSchema.safeParse(raw)
      if (!parsed.success) return NextResponse.json({ error: 'Class ID required.' }, { status: 400 })
      const store = getStore()
      const cls = store.liveClasses.find((c) => c.id === parsed.data.classId)
      if (!cls) return NextResponse.json({ error: 'Class not found.' }, { status: 404 })

      const accessCheck = canUserJoinLiveClass(user, cls, store)
      if (parsed.data.action === 'start' && !accessCheck.isOwner) {
        return NextResponse.json(
          { error: 'Only the course tutor or administrator can start a live class.' },
          { status: 403 },
        )
      }
      if (!accessCheck.allowed) {
        const isTerminalState = cls.status === 'cancelled' || cls.status === 'completed'
        return NextResponse.json(
          { error: accessCheck.reason || 'Access denied.' },
          { status: isTerminalState ? 400 : 403 },
        )
      }

      let resolvedRoomName = cls.roomName || buildDailyRoomName(cls.id)
      let resolvedRoomUrl = cls.roomUrl
      if (accessCheck.isOwner && (!cls.roomUrl || parsed.data.action === 'start')) {
        const provisioned = await provisionClassroomRoom({
          classId: cls.id,
          roomName: resolvedRoomName,
          title: cls.title,
          scheduledStartIso: cls.scheduledStart,
          durationMinutes: cls.durationMinutes,
        })
        resolvedRoomName = provisioned.roomName
        resolvedRoomUrl = provisioned.roomUrl
      }

      const access = await createClassroomAccessToken({
        roomName: resolvedRoomName,
        roomUrl: resolvedRoomUrl,
        userId: user.id,
        userName: user.fullName,
        isOwner: accessCheck.isOwner,
      })

      const nowIso = new Date().toISOString()
      if (accessCheck.isOwner) {
        const wasScheduled = cls.status === 'scheduled' || cls.status === 'postponed'
        cls.roomName = resolvedRoomName
        cls.roomUrl = access.roomUrl
        cls.provider = 'daily'
        cls.status = 'live'
        if (!cls.startedAt) cls.startedAt = nowIso
        cls.startedBy = user.firebaseUid || user.id
        cls.updatedAt = nowIso
        if (wasScheduled) {
          for (const enr of store.enrollments.filter((e) => e.courseId === cls.courseId && e.status === 'active')) {
            if (
              Array.isArray(cls.authorizedStudentIds) &&
              cls.authorizedStudentIds.length > 0 &&
              !cls.authorizedStudentIds.includes(enr.studentId)
            ) {
              continue
            }
            pushNotification({
              userId: enr.studentId,
              category: 'live_class',
              title: `Live class started: ${cls.title}`,
              body: 'Your tutor has started the live classroom. Join now.',
              link: '/student/classes',
            })
          }
        }
        persistStore()
        if (idToken) {
          await persistLiveClassToFirestoreRest({ liveClass: cls, idToken, isCreate: false }).catch(() => null)
        }
      } else {
        const existing = cls.attendees.find((a) => matchesUserId(a.studentId, user))
        if (!existing) {
          cls.attendees.push({
            studentId: user.id,
            studentName: user.fullName,
            status: 'present',
            joinedAt: nowIso,
            durationMinutes: 1,
          })
          cls.updatedAt = nowIso
          persistStore()
          if (idToken) {
            await persistLiveClassToFirestoreRest({ liveClass: cls, idToken, isCreate: false }).catch(() => null)
          }
        }
      }

      return NextResponse.json({
        liveClass: cls,
        access,
        started: parsed.data.action === 'start',
      })
    }

    return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
  } catch (err) {
    if (err instanceof DailyIntegrationError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.statusCode },
      )
    }
    const message = err instanceof Error ? err.message : 'Live class action failed.'
    const status = message.startsWith('Forbidden') ? 403 : 400
    return NextResponse.json({ error: message }, { status })
  }
}
