import type { Metadata } from 'next'
import { ResetPasswordForm } from '@/components/auth/auth-forms'

export const metadata: Metadata = { title: 'Reset Password' }

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; oobCode?: string; mode?: string }>
}) {
  const { token, oobCode, mode } = await searchParams
  return (
    <ResetPasswordForm
      initialToken={token || ''}
      oobCode={oobCode || ''}
      mode={mode || ''}
    />
  )
}
