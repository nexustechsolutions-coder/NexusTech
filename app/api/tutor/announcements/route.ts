import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { hasAnyRole } from '@/lib/server/auth'
import { getAuthenticatedUser, isVerifiedTutorAccount, pushNotification } from '@/lib/server/domain'
import { getStore, persistStore } from '@/lib/server/store'

const schema = z.object({
  courseId: z.string().min(1),
  title: z.string().min(3).max(160),
  body: z.string().min(5).max(2000),
})

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!hasAnyRole(user, ['tutor', 'admin']) || !isVerifiedTutorAccount(user!)) {
    return NextResponse.json({ error: 'Verified tutor access required.' }, { status: 403 })
  }

  const raw = await req.json()
  const parsed = schema.safeParse(raw)
  if (!parsed.success) return NextResponse.json({ error: 'Invalid announcement.' }, { status: 400 })

  const store = getStore()
  const course = store.courses.find((c) => c.id === parsed.data.courseId)
  if (!course) return NextResponse.json({ error: 'Course not found.' }, { status: 404 })
  if (course.tutorId !== user!.id && !user!.roles.includes('admin')) {
    return NextResponse.json({ error: 'Forbidden.' }, { status: 403 })
  }

  const ann = {
    id: `ann-${Date.now()}`,
    courseId: course.id,
    courseTitle: course.title,
    tutorId: course.tutorId,
    tutorName: user!.fullName,
    title: parsed.data.title.trim(),
    body: parsed.data.body.trim(),
    createdAt: new Date().toISOString(),
  }
  store.announcements.unshift(ann)

  for (const enr of store.enrollments.filter((e) => e.courseId === course.id && e.status === 'active')) {
    pushNotification({
      userId: enr.studentId,
      category: 'announcement',
      title: `${course.title}: ${ann.title}`,
      body: ann.body.slice(0, 140),
      link: '/student/messages',
    })
  }
  persistStore()
  return NextResponse.json({ announcement: ann }, { status: 201 })
}
