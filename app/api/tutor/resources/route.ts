import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { hasAnyRole } from '@/lib/server/auth'
import { addCourseResource, getAuthenticatedUser, isVerifiedTutorAccount } from '@/lib/server/domain'
import { getStore, persistStore } from '@/lib/server/store'

const createSchema = z.object({
  courseId: z.string().min(1),
  moduleId: z.string().optional(),
  lessonId: z.string().optional(),
  title: z.string().min(2).max(160),
  description: z.string().max(600).default(''),
  kind: z.enum(['pdf', 'document', 'presentation', 'image', 'worksheet', 'revision', 'video']),
  fileName: z.string().min(1).max(180),
  mimeType: z.string().min(3).max(100),
  sizeBytes: z.number().int().positive().max(250_000_000),
  contentPreviewText: z.string().max(8000).optional(),
  isPublished: z.boolean().default(true),
  isPreview: z.boolean().default(false),
})

const toggleSchema = z.object({
  resourceId: z.string().min(1),
  isPublished: z.boolean().optional(),
  isPreview: z.boolean().optional(),
})

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!hasAnyRole(user, ['tutor', 'admin']) || !isVerifiedTutorAccount(user!)) {
    return NextResponse.json({ error: 'Verified tutor access required.' }, { status: 403 })
  }
  try {
    const body = await req.json()
    const parsed = createSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid resource fields.' }, { status: 400 })
    }
    const resource = addCourseResource(user!, parsed.data)
    return NextResponse.json({ resource }, { status: 201 })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to add resource.' },
      { status: 400 },
    )
  }
}

export async function PATCH(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!hasAnyRole(user, ['tutor', 'admin']) || !isVerifiedTutorAccount(user!)) {
    return NextResponse.json({ error: 'Verified tutor access required.' }, { status: 403 })
  }
  const body = await req.json()
  const parsed = toggleSchema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })

  const store = getStore()
  const resource = store.courseResources.find((r) => r.id === parsed.data.resourceId)
  if (!resource) return NextResponse.json({ error: 'Resource not found.' }, { status: 404 })
  const course = store.courses.find((c) => c.id === resource.courseId)
  if (course?.tutorId !== user!.id && !user!.roles.includes('admin')) {
    return NextResponse.json({ error: 'Forbidden.' }, { status: 403 })
  }

  if (parsed.data.isPublished !== undefined) resource.isPublished = parsed.data.isPublished
  if (parsed.data.isPreview !== undefined) resource.isPreview = parsed.data.isPreview
  persistStore()
  return NextResponse.json({ resource })
}
