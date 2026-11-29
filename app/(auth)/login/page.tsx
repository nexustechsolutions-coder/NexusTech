import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { LoginForm } from '@/components/auth/auth-forms'
import { getAuthenticatedUser, isAdminClaimed } from '@/lib/server/domain'

export const metadata: Metadata = { title: 'Login' }
export const dynamic = 'force-dynamic'

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>
}) {
  const { next } = await searchParams
  const user = await getAuthenticatedUser()
  if (user) {
    const safeNext =
      next &&
      next.startsWith('/') &&
      !next.startsWith('//') &&
      (!next.startsWith('/admin') || user.roles.includes('admin')) &&
      (!next.startsWith('/tutor') ||
        next.startsWith('/tutor/application') ||
        user.roles.includes('tutor') ||
        user.roles.includes('admin'))
        ? next
        : null
    if (safeNext) redirect(safeNext)
    if (user.activeRole === 'admin' && user.roles.includes('admin')) redirect('/admin/dashboard')
    if (user.activeRole === 'tutor' && user.roles.includes('tutor')) redirect('/tutor/dashboard')
    redirect('/student/dashboard')
  }

  return <LoginForm adminClaimed={isAdminClaimed()} nextUrl={next} />
}
