import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import {
  buildDailyRoomName,
  createClassroomAccessToken,
  DailyIntegrationError,
  provisionClassroomRoom,
} from '@/lib/integrations/daily'
import { hasAnyRole, isEmailVerifiedOrAdmin } from '@/lib/server/auth'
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
import { getStore, persistStore } from '@/lib/server/store'
import crypto from 'node:crypto'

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

const joinSchema = z.object({
  action: z.literal('join'),
  classId: z.string().min(1),
})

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
      return NextResponse.json({ liveClass: cls })
    }

    if (raw.action === 'join') {
      const parsed = joinSchema.safeParse(raw)
      if (!parsed.success) return NextResponse.json({ error: 'Class ID required.' }, { status: 400 })
      const store = getStore()
      const cls = store.liveClasses.find((c) => c.id === parsed.data.classId)
      if (!cls) return NextResponse.json({ error: 'Class not found.' }, { status: 404 })

      const accessCheck = canUserJoinLiveClass(user, cls, store)
      if (!accessCheck.allowed) {
        const isTerminalState = cls.status === 'cancelled' || cls.status === 'completed'
        return NextResponse.json(
          { error: accessCheck.reason || 'Access denied.' },
          { status: isTerminalState ? 400 : 403 },
        )
      }

      const access = await createClassroomAccessToken({
        roomName: cls.roomName,
        roomUrl: cls.roomUrl,
        userId: user.id,
        userName: user.fullName,
        isOwner: accessCheck.isOwner,
      })

      const nowIso = new Date().toISOString()
      if (accessCheck.isOwner && cls.status === 'scheduled') {
        cls.status = 'live'
        cls.updatedAt = nowIso
        persistStore()
      } else if (!accessCheck.isOwner) {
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
        }
      }

      return NextResponse.json({ liveClass: cls, access })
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
