import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'
import { isEmailVerifiedOrAdmin } from '@/lib/server/auth'
import { getAuthenticatedUser } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

const ALLOWED_KINDS = new Set([
  'national_id',
  'passport',
  'certificate',
  'transcript',
  'cv',
  'tsc',
  'good_conduct',
  'other',
])

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
])

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.doc', '.docx'])
const MAX_FILE_BYTES = 15_000_000
const PRIVATE_DOCS_ROOT = path.resolve('/tmp', 'nexus-private-files', 'tutor-docs')

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req)
  if (!user) {
    return NextResponse.json({ error: 'Please sign in before uploading verification documents.' }, { status: 401 })
  }
  if (!isEmailVerifiedOrAdmin(user)) {
    return NextResponse.json(
      { error: 'Please verify your email address before uploading documents.', code: 'EMAIL_NOT_VERIFIED' },
      { status: 403 },
    )
  }

  const store = getStore()
  const userIds = new Set([user.id, ...(user.firebaseUid ? [user.firebaseUid] : [])])
  const isTutorEligible =
    user.roles.includes('admin') ||
    user.roles.includes('tutor') ||
    user.activeRole === 'tutor' ||
    store.tutorApplications.some((a) => userIds.has(a.userId)) ||
    store.tutorProfiles.some((t) => userIds.has(t.userId))

  if (!isTutorEligible) {
    return NextResponse.json(
      { error: 'Only tutor applicants or administrators can upload verification documents.' },
      { status: 403 },
    )
  }

  let formData: FormData
  try {
    formData = await req.formData()
  } catch {
    return NextResponse.json({ error: 'Invalid upload payload.' }, { status: 400 })
  }

  const kindRaw = String(formData.get('kind') || 'other').trim()
  const kind = ALLOWED_KINDS.has(kindRaw) ? kindRaw : 'other'
  const fileEntry = formData.get('file')

  if (!(fileEntry instanceof File)) {
    return NextResponse.json({ error: 'Please choose a verification document file to upload.' }, { status: 400 })
  }

  const fileName = path.basename(fileEntry.name || 'document').trim()
  const ext = path.extname(fileName).toLowerCase()
  const mimeType = (fileEntry.type || '').trim().toLowerCase()

  if (!ALLOWED_EXTENSIONS.has(ext) && !ALLOWED_MIME_TYPES.has(mimeType)) {
    return NextResponse.json(
      { error: 'Unsupported document type. Upload PDF, JPG, PNG, WEBP, DOC, or DOCX files only.' },
      { status: 400 },
    )
  }

  if (fileEntry.size <= 0 || fileEntry.size > MAX_FILE_BYTES) {
    return NextResponse.json(
      { error: 'Document size must be greater than 0 bytes and under 15 MB.' },
      { status: 400 },
    )
  }

  const safeUserDir = user.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'applicant'
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100) || 'document'
  const diskFileName = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${kind}-${safeName}`
  const targetDir = path.resolve(PRIVATE_DOCS_ROOT, safeUserDir)
  const resolvedTarget = path.resolve(targetDir, diskFileName)

  if (!resolvedTarget.startsWith(PRIVATE_DOCS_ROOT + path.sep)) {
    return NextResponse.json({ error: 'Invalid upload destination.' }, { status: 400 })
  }

  fs.mkdirSync(targetDir, { recursive: true })
  const buffer = Buffer.from(await fileEntry.arrayBuffer())
  fs.writeFileSync(resolvedTarget, buffer)

  const resolvedMime =
    mimeType && ALLOWED_MIME_TYPES.has(mimeType)
      ? mimeType
      : ext === '.pdf'
        ? 'application/pdf'
        : ext === '.png'
          ? 'image/png'
          : ext === '.webp'
            ? 'image/webp'
            : ext === '.doc'
              ? 'application/msword'
              : ext === '.docx'
                ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                : 'image/jpeg'

  return NextResponse.json({
    storagePath: `private/tutor-docs/${safeUserDir}/${diskFileName}`,
    fileName,
    mimeType: resolvedMime,
    sizeBytes: fileEntry.size,
  })
}
