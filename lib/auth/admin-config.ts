const BUILTIN_ADMIN_EMAILS = [
  'nexustech8601@gmail.com',
  'lewalucas86@gmail.com',
] as const

export function normalizeAuthEmail(email?: string | null): string {
  return typeof email === 'string' ? email.trim().toLowerCase() : ''
}

function splitCsv(value?: string): string[] {
  if (!value) return []
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
}

export function getConfiguredAdminEmails(): string[] {
  const envEmails = [
    ...splitCsv(typeof process !== 'undefined' ? process.env.ADMIN_EMAILS : undefined),
    ...splitCsv(typeof process !== 'undefined' ? process.env.NEXT_PUBLIC_ADMIN_EMAILS : undefined),
  ].map((email) => email.toLowerCase())

  return Array.from(new Set([...BUILTIN_ADMIN_EMAILS, ...envEmails]))
}

export function getConfiguredAdminUids(): string[] {
  if (typeof process === 'undefined') return []
  const envUids = [
    ...splitCsv(process.env.ADMIN_UIDS),
    ...splitCsv(process.env.NEXT_PUBLIC_ADMIN_UIDS),
  ]
  return Array.from(new Set(envUids))
}

export function isConfiguredAdminEmail(email?: string | null): boolean {
  const normalized = normalizeAuthEmail(email)
  if (!normalized) return false
  return getConfiguredAdminEmails().includes(normalized)
}

export function isConfiguredAdminUid(uid?: string | null): boolean {
  if (!uid) return false
  return getConfiguredAdminUids().includes(uid.trim())
}

export function isTrustedAdminIdentity(params: {
  email?: string | null
  uid?: string | null
  emailVerified?: boolean | null
}): boolean {
  if (params.emailVerified !== true) return false
  return isConfiguredAdminEmail(params.email) || isConfiguredAdminUid(params.uid)
}
