import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { RegisterForm } from '@/components/auth/auth-forms'
import { getAuthenticatedUser } from '@/lib/server/domain'

export const metadata: Metadata = { title: 'Create Account' }
export const dynamic = 'force-dynamic'

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string }>
}) {
  const user = await getAuthenticatedUser()
  if (user) {
    if (user.activeRole === 'admin' && user.roles.includes('admin')) redirect('/admin/dashboard')
    if (user.activeRole === 'tutor' && user.roles.includes('tutor')) redirect('/tutor/dashboard')
    redirect('/student/dashboard')
  }

  const { role } = await searchParams
  const defaultRole = role === 'tutor' ? 'tutor' : 'student'
  return <RegisterForm defaultRole={defaultRole} />
}
