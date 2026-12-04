import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { cookies } from 'next/headers'
import type { NextRequest } from 'next/server'
import type { AppRole, TutorApplication, User } from '@/lib/types'

const SESSION_COOKIE = 'nexus_session'
const FB_TOKEN_COOKIE = 'nexus_fb_token'
const LOCAL_SECRET_FILE = path.join('/tmp', '.nexus-session-secret')

declare global {
  var __nexusSessionSecret: string | undefined
  var __nexusRateLimits: Map<string, { count: number; resetAt: number }> | undefined
}

function getSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim()
  if (envSecret && envSecret.length >= 16) return envSecret
  if (globalThis.__nexusSessionSecret) return globalThis.__nexusSessionSecret

  const deploymentSeed = [
    process.env.VERCEL_DEPLOYMENT_ID,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.VERCEL_GIT_COMMIT_SHA,
    process.env.K_REVISION,
    process.env.ADMIN_BOOTSTRAP_PASSWORD,
    process.env.GEMINI_API_KEY,
  ]
    .filter((v): v is string => Boolean(v && v.trim()))
    .join('|')

  if (deploymentSeed.length > 0) {
    globalThis.__nexusSessionSecret = crypto
      .createHmac('sha256', 'nexus-deployment-session')
      .update(deploymentSeed)
      .digest('hex')
    return globalThis.__nexusSessionSecret
  }

  try {
    if (fs.existsSync(LOCAL_SECRET_FILE)) {
      const persisted = fs.readFileSync(LOCAL_SECRET_FILE, 'utf8').trim()
      if (persisted.length >= 32) {
        globalThis.__nexusSessionSecret = persisted
        return persisted
      }
    }
    const generated = crypto.randomBytes(32).toString('hex')
    fs.writeFileSync(LOCAL_SECRET_FILE, generated, { mode: 0o600 })
    globalThis.__nexusSessionSecret = generated
    return generated
  } catch {
    globalThis.__nexusSessionSecret = crypto.randomBytes(32).toString('hex')
    return globalThis.__nexusSessionSecret
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex')
  const derived = crypto.scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${derived}`
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, key] = storedHash.split(':')
  if (!salt || !key) return false
  const derived = crypto.scryptSync(password, salt, 64)
  const expected = Buffer.from(key, 'hex')
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected)
}

export type SessionPayload = {
  userId: string
  activeRole: AppRole
  email?: string
  fullName?: string
  phone?: string
  roles?: AppRole[]
  emailVerified?: boolean
  isVerifiedTutor?: boolean
  intendedRole?: 'student' | 'tutor'
  teachingType?: 'Academic School' | 'University / Tertiary' | 'Coding / Skills' | 'Languages'
  primarySubject?: string
  applicationId?: string
  applicationStatus?: TutorApplication['status']
  exp: number
}

export function signSessionToken(
  userId: string,
  activeRole: AppRole,
  ttlSeconds = 60 * 60 * 24 * 7,
  claims?: {
    email?: string
    fullName?: string
    phone?: string
    roles?: AppRole[]
    emailVerified?: boolean
    isVerifiedTutor?: boolean
    intendedRole?: 'student' | 'tutor'
    teachingType?: SessionPayload['teachingType']
    primarySubject?: string
    applicationId?: string
    applicationStatus?: TutorApplication['status']
  },
): string {
  const payload: SessionPayload = {
    userId,
    activeRole,
    ...(claims?.email ? { email: claims.email } : {}),
    ...(claims?.fullName ? { fullName: claims.fullName } : {}),
    ...(claims?.phone ? { phone: claims.phone } : {}),
    ...(claims?.roles && claims.roles.length > 0 ? { roles: claims.roles } : {}),
    ...(typeof claims?.emailVerified === 'boolean' ? { emailVerified: claims.emailVerified } : {}),
    ...(claims?.isVerifiedTutor === true ? { isVerifiedTutor: true } : {}),
    ...(claims?.intendedRole ? { intendedRole: claims.intendedRole } : {}),
    ...(claims?.teachingType ? { teachingType: claims.teachingType } : {}),
    ...(claims?.primarySubject ? { primarySubject: claims.primarySubject } : {}),
    ...(claims?.applicationId ? { applicationId: claims.applicationId } : {}),
    ...(claims?.applicationStatus ? { applicationStatus: claims.applicationStatus } : {}),
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  }
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url')
  return `${encoded}.${sig}`
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [encoded, sig] = parts
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url')
  const a = Buffer.from(sig)
  const b = Buffer.from(expectedSig)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload
    if (!payload.userId || !payload.activeRole || payload.exp < Math.floor(Date.now() / 1000)) {
      return null
    }
    return payload
  } catch {
    return null
  }
}

function isHttpsRequest(req?: NextRequest): boolean {
  const proto = req?.headers.get('x-forwarded-proto')
  if (proto) return proto.split(',')[0].trim() === 'https'
  if (req?.url) return req.url.startsWith('https://')
  return process.env.NODE_ENV === 'production'
}

export function buildSessionCookieHeader(token: string, req?: NextRequest, clear = false): string {
  const isHttps = isHttpsRequest(req)
  const maxAge = clear ? 0 : 60 * 60 * 24 * 7
  const parts = [
    `${SESSION_COOKIE}=${clear ? '' : token}`,
    'Path=/',
    `Max-Age=${maxAge}`,
    'HttpOnly',
  ]
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned')
  } else {
    parts.push('SameSite=Lax')
  }
  return parts.join('; ')
}

export function buildFirebaseTokenCookieHeader(idToken: string, req?: NextRequest, clear = false): string {
  const isHttps = isHttpsRequest(req)
  const maxAge = clear ? 0 : 60 * 60
  const parts = [
    `${FB_TOKEN_COOKIE}=${clear ? '' : idToken}`,
    'Path=/',
    `Max-Age=${maxAge}`,
    'HttpOnly',
  ]
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned')
  } else {
    parts.push('SameSite=Lax')
  }
  return parts.join('; ')
}

export async function getSessionCookieToken(req?: NextRequest): Promise<string | null> {
  if (req) {
    const cookieVal = req.cookies.get(SESSION_COOKIE)?.value
    if (cookieVal) return cookieVal
  }
  try {
    const cookieStore = await cookies()
    return cookieStore.get(SESSION_COOKIE)?.value ?? null
  } catch {
    return null
  }
}

export async function getRawSessionToken(req?: NextRequest): Promise<string | null> {
  if (req) {
    const authHeader = req.headers.get('authorization')
    if (authHeader?.startsWith('Bearer ')) {
      const bearer = authHeader.slice(7).trim()
      if (verifySessionToken(bearer)) {
        return bearer
      }
    }
    const cookieVal = req.cookies.get(SESSION_COOKIE)?.value
    if (cookieVal) return cookieVal
  }
  try {
    const cookieStore = await cookies()
    return cookieStore.get(SESSION_COOKIE)?.value ?? null
  } catch {
    return null
  }
}

export async function getRawFirebaseToken(req?: NextRequest): Promise<string | null> {
  if (req) {
    const cookieVal = req.cookies.get(FB_TOKEN_COOKIE)?.value
    if (cookieVal) return cookieVal
  }
  try {
    const cookieStore = await cookies()
    return cookieStore.get(FB_TOKEN_COOKIE)?.value ?? null
  } catch {
    return null
  }
}

export function checkRateLimit(key: string, maxRequests = 20, windowMs = 60_000): boolean {
  if (!globalThis.__nexusRateLimits) {
    globalThis.__nexusRateLimits = new Map()
  }
  const now = Date.now()
  const existing = globalThis.__nexusRateLimits.get(key)
  if (!existing || existing.resetAt < now) {
    globalThis.__nexusRateLimits.set(key, { count: 1, resetAt: now + windowMs })
    return true
  }
  if (existing.count >= maxRequests) return false
  existing.count += 1
  return true
}

export function sanitizeUser(user: User): Omit<User, 'passwordHash'> {
  const { passwordHash: _removed, ...safe } = user
  return safe
}

export function isEmailVerifiedOrAdmin(user: User | null): boolean {
  if (!user || user.isSuspended) return false
  return user.emailVerified !== false || user.roles.includes('admin')
}

export function hasAnyRole(user: User | null, roles: AppRole[]): boolean {
  if (!isEmailVerifiedOrAdmin(user) || !user) return false
  return roles.some((r) => user.roles.includes(r))
}
