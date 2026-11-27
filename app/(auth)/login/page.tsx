import type { Metadata } from 'next'
import { LoginForm } from '@/components/auth/auth-forms'
import { isAdminClaimed } from '@/lib/server/domain'

export const metadata: Metadata = { title: 'Login' }
export const dynamic = 'force-dynamic'

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>
}) {
  const { next } = await searchParams
  return <LoginForm adminClaimed={isAdminClaimed()} nextUrl={next} />
}
