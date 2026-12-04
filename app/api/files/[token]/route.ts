import fs from 'node:fs'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'
import { getRawFirebaseToken } from '@/lib/server/auth'
import { getAuthenticatedUser, hasActiveEnrollment } from '@/lib/server/domain'
import { verifySignedFileToken } from '@/lib/server/signed-url'
import { getStore } from '@/lib/server/store'

const PRIVATE_DOCS_ROOT = path.resolve('/tmp', 'nexus-private-files', 'tutor-docs')
let cachedStorageBucket: string | null = null

function getStorageBucket(): string {
  if (cachedStorageBucket !== null) return cachedStorageBucket
  if (process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET) {
    cachedStorageBucket = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
    return cachedStorageBucket
  }
  try {
    const raw = fs.readFileSync(path.join(process.cwd(), 'firebase-applet-config.json'), 'utf8')
    const parsed = JSON.parse(raw) as { storageBucket?: string }
    cachedStorageBucket = typeof parsed.storageBucket === 'string' ? parsed.storageBucket : ''
  } catch {
    cachedStorageBucket = ''
  }
  return cachedStorageBucket
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function buildMissingBinarySvg(opts: {
  fileName: string
  kind: string
  applicantName: string
  viewerName: string
}): string {
  const safeFile = escapeXml(opts.fileName.slice(0, 64))
  const safeKind = escapeXml(opts.kind.replace(/_/g, ' '))
  const safeApplicant = escapeXml(opts.applicantName.slice(0, 64))
  const safeViewer = escapeXml(opts.viewerName.slice(0, 64))
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="840" height="420" viewBox="0 0 840 420">',
    '<rect width="840" height="420" fill="#f8fafc" rx="16"/>',
    '<rect x="24" y="24" width="792" height="372" fill="#ffffff" stroke="#cbd5e1" stroke-width="2" rx="12"/>',
    '<text x="56" y="78" font-family="system-ui, -apple-system, sans-serif" font-size="14" font-weight="700" fill="#1d4ed8">NEXUS E-LEARNING · CONFIDENTIAL VERIFICATION RECORD</text>',
    `<text x="56" y="132" font-family="system-ui, -apple-system, sans-serif" font-size="22" font-weight="700" fill="#0f172a">${safeFile}</text>`,
    `<text x="56" y="172" font-family="system-ui, -apple-system, sans-serif" font-size="15" fill="#475569">Applicant: ${safeApplicant} · Type: ${safeKind}</text>`,
    '<text x="56" y="232" font-family="system-ui, -apple-system, sans-serif" font-size="14" fill="#334155">The temporary binary copy for this document is no longer stored on this server instance.</text>',
    '<text x="56" y="260" font-family="system-ui, -apple-system, sans-serif" font-size="14" fill="#334155">If a live image preview is needed, please re-upload the document from the verification form.</text>',
    `<text x="56" y="346" font-family="monospace" font-size="12" fill="#64748b">Accessed by ${safeViewer} · ${escapeXml(new Date().toISOString())}</text>`,
    '</svg>',
  ].join('')
}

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

    const watermarkedPreview = [
      'CONFIDENTIAL VERIFICATION DOCUMENT — Nexus E-Learning',
      `Applicant: ${app.fullLegalName}`,
      `Document Type: ${doc.kind}`,
      `File: ${doc.fileName}`,
      `Accessed by: ${user.fullName} at ${new Date().toISOString()}`,
    ].join('\n')

    const localFilePath = resolveLocalPrivateTutorDoc(doc.storagePath)
    if (req.nextUrl.searchParams.get('raw') === '1') {
      const safeHeaderName = doc.fileName.replace(/["\\\r\n]/g, '_')
      if (localFilePath) {
        const bytes = fs.readFileSync(localFilePath)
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

      const storageBucket = getStorageBucket()
      if (doc.storagePath.startsWith('tutor-verification/') && storageBucket) {
        const fbToken = await getRawFirebaseToken(req)
        if (fbToken) {
          try {
            const mediaUrl = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(storageBucket)}/o/${encodeURIComponent(doc.storagePath)}?alt=media`
            const storageRes = await fetch(mediaUrl, {
              headers: { Authorization: `Firebase ${fbToken}` },
              cache: 'no-store',
            })
            if (storageRes.ok) {
              const bytes = Buffer.from(await storageRes.arrayBuffer())
              return new NextResponse(bytes, {
                status: 200,
                headers: {
                  'Content-Type':
                    storageRes.headers.get('content-type') ||
                    doc.mimeType ||
                    'application/octet-stream',
                  'Content-Disposition': `inline; filename="${safeHeaderName}"`,
                  'Cache-Control': 'private, no-store',
                  'X-Content-Type-Options': 'nosniff',
                },
              })
            }
          } catch {
            // Fall through to watermarked preview fallback
          }
        }
      }

      if ((doc.mimeType || '').toLowerCase().startsWith('image/')) {
        const svg = buildMissingBinarySvg({
          fileName: doc.fileName,
          kind: doc.kind,
          applicantName: app.fullLegalName,
          viewerName: user.fullName,
        })
        return new NextResponse(svg, {
          status: 200,
          headers: {
            'Content-Type': 'image/svg+xml; charset=utf-8',
            'Content-Disposition': `inline; filename="${safeHeaderName}.svg"`,
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        })
      }

      const fallbackText = `${watermarkedPreview}\n\nNote: The temporary binary file is no longer cached on this server instance. Please re-upload the document from the verification form if a fresh binary preview is needed.`
      return new NextResponse(fallbackText, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': `inline; filename="${safeHeaderName}.txt"`,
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
      watermarkedPreview,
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
