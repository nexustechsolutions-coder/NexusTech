import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createClassroomAccessToken, provisionClassroomRoom } from '@/lib/integrations/daily'
import { hasAnyRole, isEmailVerifiedOrAdmin } from '@/lib/server/auth'
import {
  createLiveClass,
  getAuthenticatedUser,
  hasActiveEnrollment,
  isAdminUser,
  isVerifiedTutorAccount,
  matchesUserId,
  pushNotification,
} from '@/lib/server/domain'
import { getStore, persistStore } from '@/lib/server/store'

const scheduleSchema = z.object({
  action: z.literal('schedule'),
  courseId: z.string().min(1),
  title: z.string().min(3).max(160),
  description: z.string().max(600).default(''),
  scheduledStart: z.string().min(10),
  durationMinutes: z.number().int().min(10).max(300),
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
      if (!parsed.success) return NextResponse.json({ error: 'Invalid class details.' }, { status: 400 })
      const liveClass = createLiveClass(user, parsed.data)
      await provisionClassroomRoom({
        classId: liveClass.id,
        title: liveClass.title,
        expiresAtIso: liveClass.scheduledStart,
      })
      return NextResponse.json({ liveClass }, { status: 201 })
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
      cls.status = parsed.data.status
      if (parsed.data.recordingPath) cls.recordingPath = parsed.data.recordingPath

      for (const enr of store.enrollments.filter((e) => e.courseId === cls.courseId && e.status === 'active')) {
        pushNotification({
          userId: enr.studentId,
          category: 'live_class',
          title: `Live class ${parsed.data.status}: ${cls.title}`,
          body:
            parsed.data.status === 'live'
              ? 'Your tutor has started the live classroom. Join now.'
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

      const isOwner = matchesUserId(cls.tutorId, user) || isAdminUser(user)
      if (!isOwner && !hasActiveEnrollment(user.id, cls.courseId)) {
        return NextResponse.json({ error: 'Active course enrollment required to join this live class.' }, { status: 403 })
      }

      if (!isOwner) {
        const existing = cls.attendees.find((a) => matchesUserId(a.studentId, user))
        if (!existing) {
          cls.attendees.push({
            studentId: user.id,
            studentName: user.fullName,
            status: 'present',
            joinedAt: new Date().toISOString(),
            durationMinutes: 1,
          })
          persistStore()
        }
      }

      const access = await createClassroomAccessToken({
        roomName: cls.roomName,
        userId: user.id,
        userName: user.fullName,
        isOwner,
      })

      return NextResponse.json({ liveClass: cls, access })
    }

    return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Live class action failed.' },
      { status: 400 },
    )
  }
}
