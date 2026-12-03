import fs from 'node:fs'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'
import { getAuthenticatedUser, hasActiveEnrollment } from '@/lib/server/domain'
import { verifySignedFileToken } from '@/lib/server/signed-url'
import { getStore } from '@/lib/server/store'

const PRIVATE_DOCS_ROOT = path.resolve('/tmp', 'nexus-private-files', 'tutor-docs')

function resolveLocalPrivateTutorDoc(storagePath?: string): string | null {
  if (!storagePath || !storagePath.startsWith('private/tutor-docs/')) return null
  const relative = storagePath.slice('private/tutor-docs/'.length)
  if (!relative || relative.includes('..') || relative.includes('\\')) return null
  const resolved = path.resolve(PRIVATE_DOCS_ROOT, relative)
  if (!resolved.startsWith(PRIVATE_DOCS_ROOT + path.sep)) return null
  try {
    const stat = fs.statSync(resolved)
    return stat.isFile() ? resolved : null
  } catch {
    return null
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params
  const payload = verifySignedFileToken(token)
  if (!payload) {
    return NextResponse.json({ error: 'Invalid or expired signed file URL.' }, { status: 403 })
  }

  const user = await getAuthenticatedUser(req)
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized file access.' }, { status: 403 })
  }
  const userIds = new Set([user.id, ...(user.firebaseUid ? [user.firebaseUid] : [])])
  if (!userIds.has(payload.userId)) {
    return NextResponse.json({ error: 'Unauthorized file access.' }, { status: 403 })
  }

  const store = getStore()

  if (payload.kind === 'tutor_document') {
    const app = store.tutorApplications.find((a) => a.documents.some((d) => d.id === payload.resourceId))
    const doc = app?.documents.find((d) => d.id === payload.resourceId)
    if (!app || !doc) return NextResponse.json({ error: 'Document not found.' }, { status: 404 })

    const isOwner = userIds.has(app.userId)
    const isAdmin = user.roles.includes('admin')
    if (!isOwner && !isAdmin) {
      return NextResponse.json({ error: 'Forbidden.' }, { status: 403 })
    }

    const localFilePath = resolveLocalPrivateTutorDoc(doc.storagePath)
    if (req.nextUrl.searchParams.get('raw') === '1') {
      if (!localFilePath) {
        return NextResponse.json({ error: 'Private document binary not found on this server.' }, { status: 404 })
      }
      const bytes = fs.readFileSync(localFilePath)
      const safeHeaderName = doc.fileName.replace(/["\\\r\n]/g, '_')
      return new NextResponse(bytes, {
        status: 200,
        headers: {
          'Content-Type': doc.mimeType || 'application/octet-stream',
          'Content-Disposition': `inline; filename="${safeHeaderName}"`,
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      })
    }

    return NextResponse.json({
      fileName: doc.fileName,
      kind: doc.kind,
      mimeType: doc.mimeType,
      sizeBytes: doc.sizeBytes,
      storagePath: doc.storagePath,
      hasLocalBinary: Boolean(localFilePath),
      watermarkedPreview: `CONFIDENTIAL VERIFICATION DOCUMENT — Nexus E-Learning\nApplicant: ${app.fullLegalName}\nDocument Type: ${doc.kind}\nFile: ${doc.fileName}\nAccessed by: ${user.fullName} at ${new Date().toISOString()}`,
    })
  }

  const resource = store.courseResources.find((r) => r.id === payload.resourceId)
  if (!resource) return NextResponse.json({ error: 'Resource not found.' }, { status: 404 })

  const course = store.courses.find((c) => c.id === resource.courseId)
  if (!course) return NextResponse.json({ error: 'Course not found.' }, { status: 404 })

  const allowed =
    user.roles.includes('admin') ||
    course.tutorId === user.id ||
    (resource.isPublished && resource.isPreview) ||
    (resource.isPublished && hasActiveEnrollment(user.id, course.id))

  if (!allowed) {
    return NextResponse.json({ error: 'Active subscription required to view this material.' }, { status: 403 })
  }

  return NextResponse.json({
    id: resource.id,
    title: resource.title,
    kind: resource.kind,
    fileName: resource.fileName,
    mimeType: resource.mimeType,
    watermark: `Licensed to ${user.fullName} (${user.email}) · Nexus E-Learning`,
    content:
      resource.contentPreviewText ||
      `${resource.title}\n\nProtected course resource for ${course.title}.`,
  })
}
