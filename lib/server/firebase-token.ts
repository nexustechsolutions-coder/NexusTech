import crypto from 'node:crypto'
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' }

interface CachedCerts {
  certs: Record<string, string>
  expiresAt: number
}

declare global {
  var __firebaseX509Certs: CachedCerts | undefined
}

export interface VerifiedFirebaseToken {
  uid: string
  email: string
  emailVerified: boolean
  name?: string
  picture?: string
}

async function getGoogleSecureTokenCerts(): Promise<Record<string, string>> {
  const now = Date.now()
  if (globalThis.__firebaseX509Certs && globalThis.__firebaseX509Certs.expiresAt > now) {
    return globalThis.__firebaseX509Certs.certs
  }

  const res = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
    { cache: 'no-store' },
  )
  if (!res.ok) {
    throw new Error('Unable to fetch Firebase verification certificates.')
  }
  const certs = (await res.json()) as Record<string, string>
  const cacheControl = res.headers.get('cache-control') || ''
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i)
  const ttlMs = (maxAgeMatch ? Number(maxAgeMatch[1]) : 3600) * 1000
  globalThis.__firebaseX509Certs = {
    certs,
    expiresAt: now + Math.max(60_000, ttlMs),
  }
  return certs
}

function decodeBase64UrlJson<T>(segment: string): T {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/')
  const json = Buffer.from(padded, 'base64').toString('utf8')
  return JSON.parse(json) as T
}

export async function verifyFirebaseIdToken(
  idToken: string,
  options?: { allowUnverified?: boolean },
): Promise<VerifiedFirebaseToken> {
  const projectId = firebaseConfig.projectId
  if (!projectId || projectId === 'remixed-project-id') {
    throw new Error('Firebase project is not configured.')
  }

  const parts = idToken.split('.')
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token.')
  }

  const [headerSeg, payloadSeg, sigSeg] = parts
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerSeg)
  const payload = decodeBase64UrlJson<{
    aud?: string
    iss?: string
    sub?: string
    exp?: number
    iat?: number
    auth_time?: number
    email?: string
    email_verified?: boolean
    name?: string
    picture?: string
  }>(payloadSeg)

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported Firebase token algorithm.')
  }

  const nowSec = Math.floor(Date.now() / 1000)
  if (payload.aud !== projectId) {
    throw new Error('Firebase token audience mismatch.')
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Firebase token issuer mismatch.')
  }
  if (!payload.sub || payload.sub.length > 128) {
    throw new Error('Invalid Firebase token subject.')
  }
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Firebase token has expired.')
  }
  if (payload.iat && payload.iat > nowSec + 300) {
    throw new Error('Firebase token issued-at is in the future.')
  }

  const certs = await getGoogleSecureTokenCerts()
  const pem = certs[header.kid]
  if (!pem) {
    throw new Error('Firebase signing certificate not found.')
  }

  const verifier = crypto.createVerify('RSA-SHA256')
  verifier.update(`${headerSeg}.${payloadSeg}`)
  verifier.end()
  const sigBuf = Buffer.from(sigSeg.replace(/-/g, '+').replace(/_/g, '/'), 'base64')
  const valid = verifier.verify(pem, sigBuf)
  if (!valid) {
    throw new Error('Invalid Firebase token signature.')
  }

  if (!payload.email) {
    throw new Error('An email address is required on the Firebase account.')
  }
  if (!options?.allowUnverified && payload.email_verified !== true) {
    throw new Error('A verified email address is required.')
  }

  return {
    uid: payload.sub,
    email: payload.email.toLowerCase(),
    emailVerified: payload.email_verified === true,
    name: payload.name,
    picture: payload.picture,
  }
}
