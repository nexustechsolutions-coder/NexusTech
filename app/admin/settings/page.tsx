import { AdminSettingsClient } from '@/components/portal/admin-client'
import { isAiConfigured } from '@/lib/integrations/ai'
import { isDailyConfigured } from '@/lib/integrations/daily'
import { isEmailConfigured, isSmsConfigured } from '@/lib/integrations/notifications'
import { getConfiguredPaymentProvider } from '@/lib/integrations/payments'
import { requireAdminPage } from '@/lib/server/page-guards'
import { getStore } from '@/lib/server/store'

export default async function AdminSettingsPage() {
  await requireAdminPage('/admin/settings')
  const store = getStore()
  const payment = getConfiguredPaymentProvider()

  const integrations = [
    {
      name: 'Gemini AI (Question Drafting & Assisted Marking)',
      configured: isAiConfigured(),
      detail: isAiConfigured()
        ? 'GEMINI_API_KEY active on server.'
        : 'Set GEMINI_API_KEY in Settings > Secrets.',
    },
    {
      name: 'Payments Gateway (M-Pesa & Cards)',
      configured: payment.configured,
      detail: payment.label,
    },
    {
      name: 'Daily.co Live Classrooms',
      configured: isDailyConfigured(),
      detail: isDailyConfigured()
        ? `Connected to ${process.env.DAILY_DOMAIN}.daily.co`
        : 'Set DAILY_API_KEY & DAILY_DOMAIN for production WebRTC rooms.',
    },
    {
      name: 'Email & SMS Notifications',
      configured: isEmailConfigured() || isSmsConfigured(),
      detail:
        isEmailConfigured() || isSmsConfigured()
          ? `Email: ${isEmailConfigured() ? 'configured' : 'sandbox'} · SMS: ${isSmsConfigured() ? 'configured' : 'sandbox'}`
          : 'Set EMAIL_PROVIDER_API_KEY / SMS_PROVIDER_API_KEY for live email/SMS delivery.',
    },
  ]

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Platform Settings & Integrations</h1>
        <p className="text-sm text-muted-foreground">
          Configure Nexus E-Learning commission defaults, payout schedule, safeguarding rules and external provider status.
        </p>
      </div>
      <AdminSettingsClient settings={store.settings} integrations={integrations} />
    </div>
  )
}
