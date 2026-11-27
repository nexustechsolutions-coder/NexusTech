export function isEmailConfigured(): boolean {
  return Boolean(process.env.EMAIL_PROVIDER_API_KEY?.trim())
}

export function isSmsConfigured(): boolean {
  return Boolean(process.env.SMS_PROVIDER_API_KEY?.trim())
}

export type OutboundDispatch = {
  channel: 'email' | 'sms'
  to: string
  subject?: string
  body: string
  deliveredVia: 'provider' | 'dev_log'
  dispatchedAt: string
}

const dispatchHistory: OutboundDispatch[] = []

export function dispatchNotificationMessage(params: {
  channel: 'email' | 'sms'
  to: string
  subject?: string
  body: string
}): OutboundDispatch {
  const configured = params.channel === 'email' ? isEmailConfigured() : isSmsConfigured()
  const entry: OutboundDispatch = {
    ...params,
    deliveredVia: configured ? 'provider' : 'dev_log',
    dispatchedAt: new Date().toISOString(),
  }
  dispatchHistory.unshift(entry)
  if (dispatchHistory.length > 100) dispatchHistory.pop()
  return entry
}

export function getRecentDispatches() {
  return dispatchHistory.slice(0, 25)
}
