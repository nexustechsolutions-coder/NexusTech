export function isDailyConfigured(): boolean {
  return Boolean(process.env.DAILY_API_KEY?.trim() && process.env.DAILY_DOMAIN?.trim())
}

export async function provisionClassroomRoom(params: {
  classId: string
  title: string
  expiresAtIso: string
}): Promise<{
  provider: 'daily' | 'dev_sandbox'
  roomName: string
  roomUrl: string
}> {
  const roomName = `nexus-${params.classId.slice(0, 12)}`
  const apiKey = process.env.DAILY_API_KEY?.trim()
  const domain = process.env.DAILY_DOMAIN?.trim()

  if (apiKey && domain) {
    try {
      const res = await fetch('https://api.daily.co/v1/rooms', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: roomName,
          privacy: 'private',
          properties: {
            exp: Math.floor(new Date(params.expiresAtIso).getTime() / 1000) + 3600,
            enable_chat: true,
            enable_screenshare: true,
            enable_recording: 'cloud',
          },
        }),
      })
      if (res.ok) {
        const data = (await res.json()) as { name?: string; url?: string }
        return {
          provider: 'daily',
          roomName: data.name || roomName,
          roomUrl: data.url || `https://${domain}.daily.co/${roomName}`,
        }
      }
    } catch {
      // Fallback to sandbox descriptor if network unavailable
    }
  }

  return {
    provider: 'dev_sandbox',
    roomName,
    roomUrl: `/classroom/${params.classId}`,
  }
}

export async function createClassroomAccessToken(params: {
  roomName: string
  userId: string
  userName: string
  isOwner: boolean
}): Promise<{
  provider: 'daily' | 'dev_sandbox'
  token: string
  domainConfigured: boolean
}> {
  const apiKey = process.env.DAILY_API_KEY?.trim()
  if (apiKey && process.env.DAILY_DOMAIN?.trim()) {
    try {
      const res = await fetch('https://api.daily.co/v1/meeting-tokens', {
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
            exp: Math.floor(Date.now() / 1000) + 7200,
          },
        }),
      })
      if (res.ok) {
        const data = (await res.json()) as { token: string }
        return { provider: 'daily', token: data.token, domainConfigured: true }
      }
    } catch {
      // Fallback below
    }
  }

  return {
    provider: 'dev_sandbox',
    token: `sandbox-room-token-${params.userId.slice(0, 8)}`,
    domainConfigured: false,
  }
}
