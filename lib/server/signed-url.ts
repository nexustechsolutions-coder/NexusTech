import crypto from 'node:crypto'

declare global {
  var __nexusFileSecret: string | undefined
}

function getFileSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim()
  if (envSecret && envSecret.length >= 16) return `${envSecret}:files`
  if (!globalThis.__nexusFileSecret) {
    globalThis.__nexusFileSecret = crypto.randomBytes(32).toString('hex')
  }
  return globalThis.__nexusFileSecret
}

export type SignedFilePayload = {
  kind: 'course_resource' | 'tutor_document'
  resourceId: string
  userId: string
  exp: number
}

export function createSignedFileToken(
  kind: 'course_resource' | 'tutor_document',
  resourceId: string,
  userId: string,
  ttlSeconds = 300,
): string {
  const payload: SignedFilePayload = {
    kind,
    resourceId,
    userId,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  }
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const sig = crypto.createHmac('sha256', getFileSecret()).update(encoded).digest('base64url')
  return `${encoded}.${sig}`
}

export function verifySignedFileToken(token: string): SignedFilePayload | null {
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [encoded, sig] = parts
  const expected = crypto.createHmac('sha256', getFileSecret()).update(encoded).digest('base64url')
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SignedFilePayload
    if (!payload.resourceId || !payload.userId || payload.exp < Math.floor(Date.now() / 1000)) {
      return null
    }
    return payload
  } catch {
    return null
  }
}
