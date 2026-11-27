import type { Metadata } from 'next'
import { ResetPasswordForm } from '@/components/auth/auth-forms'

export const metadata: Metadata = { title: 'Reset Password' }

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>
}) {
  const { token } = await searchParams
  return <ResetPasswordForm initialToken={token || ''} />
}
