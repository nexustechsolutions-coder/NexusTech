export class DailyIntegrationError extends Error {
  readonly code:
    | 'DAILY_NOT_CONFIGURED'
    | 'DAILY_AUTH_FAILED'
    | 'DAILY_ROOM_ERROR'
    | 'DAILY_TOKEN_ERROR'
  readonly statusCode: number

  constructor(
    code: DailyIntegrationError['code'],
    message: string,
    statusCode = 502,
  ) {
    super(message)
    this.name = 'DailyIntegrationError'
    this.code = code
    this.statusCode = statusCode
  }
}

export function getDailyConfig(): { apiKey: string; domain: string } {
  const apiKey = process.env.DAILY_API_KEY?.trim() || ''
  const rawDomain = process.env.DAILY_DOMAIN?.trim() || ''
  const domain = rawDomain
    .replace(/^https?:\/\//i, '')
    .replace(/\.daily\.co.*$/i, '')
    .replace(/\/+$/g, '')

  if (!apiKey || !domain) {
    const missing: string[] = []
    if (!apiKey) missing.push('DAILY_API_KEY')
    if (!domain) missing.push('DAILY_DOMAIN')
    throw new DailyIntegrationError(
      'DAILY_NOT_CONFIGURED',
      `Daily.co live classroom credentials are missing (${missing.join(', ')}). Configure both server environment variables to host and join live video classes.`,
      503,
    )
  }

  return { apiKey, domain }
}

export function isDailyConfigured(): boolean {
  return Boolean(process.env.DAILY_API_KEY?.trim() && process.env.DAILY_DOMAIN?.trim())
}

export function buildDailyRoomName(classId: string): string {
  const clean = classId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 40)
  return `nexus-${clean}`
}

export function buildDailyRoomUrl(domain: string, roomName: string): string {
  const cleanDomain = domain
    .replace(/^https?:\/\//i, '')
    .replace(/\.daily\.co.*$/i, '')
    .replace(/\/+$/g, '')
  return `https://${cleanDomain}.daily.co/${roomName}`
}

async function parseDailyErrorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string; info?: string; message?: string }
    return body.info || body.message || body.error || `HTTP ${res.status}`
  } catch {
    return `HTTP ${res.status}`
  }
}

export async function provisionClassroomRoom(params: {
  classId: string
  roomName?: string
  title: string
  scheduledStartIso?: string
  durationMinutes?: number
  expiresAtIso?: string
}): Promise<{
  provider: 'daily'
  roomName: string
  roomUrl: string
  expiresAtUnix: number
}> {
  const { apiKey, domain } = getDailyConfig()
  const roomName = params.roomName?.trim() || buildDailyRoomName(params.classId)

  const startMs = params.scheduledStartIso
    ? new Date(params.scheduledStartIso).getTime()
    : params.expiresAtIso
      ? new Date(params.expiresAtIso).getTime()
      : Date.now()
  const durationMs = Math.max(15, Number(params.durationMinutes || 60)) * 60_000
  const minExpirySec = Math.floor(Date.now() / 1000) + 7200
  const scheduledExpirySec = Number.isFinite(startMs)
    ? Math.floor((startMs + durationMs) / 1000) + 7200
    : minExpirySec
  const exp = Math.max(minExpirySec, scheduledExpirySec)

  let res: Response
  try {
    res = await fetch('https://api.daily.co/v1/rooms', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: roomName,
        privacy: 'private',
        properties: {
          exp,
          enable_chat: true,
          enable_screenshare: true,
          enable_people_ui: true,
          owner_only_broadcast: false,
        },
      }),
      cache: 'no-store',
    })
  } catch (err) {
    throw new DailyIntegrationError(
      'DAILY_ROOM_ERROR',
      `Unable to reach Daily.co room API: ${err instanceof Error ? err.message : 'Network error'}.`,
      502,
    )
  }

  if (res.status === 401 || res.status === 403) {
    const detail = await parseDailyErrorMessage(res)
    throw new DailyIntegrationError(
      'DAILY_AUTH_FAILED',
      `Daily.co rejected DAILY_API_KEY (${detail}). Please check your Daily.co credentials.`,
      502,
    )
  }

  if (!res.ok) {
    const detail = await parseDailyErrorMessage(res)
    // If room already exists, read room metadata from Daily REST API
    if (res.status === 400 && detail.toLowerCase().includes('already exists')) {
      const existingRes = await fetch(`https://api.daily.co/v1/rooms/${encodeURIComponent(roomName)}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}` },
        cache: 'no-store',
      }).catch(() => null)
      if (existingRes?.ok) {
        const existingData = (await existingRes.json()) as { name?: string; url?: string }
        const resolvedName = existingData.name || roomName
        return {
          provider: 'daily',
          roomName: resolvedName,
          roomUrl: existingData.url || buildDailyRoomUrl(domain, resolvedName),
          expiresAtUnix: exp,
        }
      }
    }
    throw new DailyIntegrationError(
      'DAILY_ROOM_ERROR',
      `Daily.co failed to create classroom room (${detail}).`,
      502,
    )
  }

  const data = (await res.json()) as { name?: string; url?: string }
  const resolvedName = data.name || roomName
  const resolvedUrl = data.url || buildDailyRoomUrl(domain, resolvedName)

  return {
    provider: 'daily',
    roomName: resolvedName,
    roomUrl: resolvedUrl,
    expiresAtUnix: exp,
  }
}

export async function createClassroomAccessToken(params: {
  roomName: string
  roomUrl?: string
  userId: string
  userName: string
  isOwner: boolean
}): Promise<{
  provider: 'daily'
  token: string
  roomName: string
  roomUrl: string
  domainConfigured: boolean
  isOwner: boolean
}> {
  const { apiKey, domain } = getDailyConfig()
  const exp = Math.floor(Date.now() / 1000) + 7200

  let res: Response
  try {
    res = await fetch('https://api.daily.co/v1/meeting-tokens', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        properties: {
          room_name: params.roomName,
          user_id: params.userId,
          user_name: params.userName,
          is_owner: params.isOwner,
          enable_screenshare: true,
          exp,
        },
      }),
      cache: 'no-store',
    })
  } catch (err) {
    throw new DailyIntegrationError(
      'DAILY_TOKEN_ERROR',
      `Unable to reach Daily.co meeting token API: ${err instanceof Error ? err.message : 'Network error'}.`,
      502,
    )
  }

  if (res.status === 401 || res.status === 403) {
    const detail = await parseDailyErrorMessage(res)
    throw new DailyIntegrationError(
      'DAILY_AUTH_FAILED',
      `Daily.co rejected meeting token request (${detail}). Verify DAILY_API_KEY and permissions.`,
      502,
    )
  }

  if (!res.ok) {
    const detail = await parseDailyErrorMessage(res)
    throw new DailyIntegrationError(
      'DAILY_TOKEN_ERROR',
      `Daily.co failed to issue meeting token (${detail}).`,
      502,
    )
  }

  const data = (await res.json()) as { token?: string }
  if (!data.token) {
    throw new DailyIntegrationError(
      'DAILY_TOKEN_ERROR',
      'Daily.co returned an invalid meeting token payload.',
      502,
    )
  }

  return {
    provider: 'daily',
    token: data.token,
    roomName: params.roomName,
    roomUrl: params.roomUrl || buildDailyRoomUrl(domain, params.roomName),
    domainConfigured: true,
    isOwner: params.isOwner,
  }
}
