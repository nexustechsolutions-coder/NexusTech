import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { StudentRegisterForm } from '@/components/auth/auth-forms'
import { getAuthenticatedUser } from '@/lib/server/domain'

export const metadata: Metadata = { title: 'Create Student Account' }
export const dynamic = 'force-dynamic'

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string }>
}) {
  const { role } = await searchParams
  if (role === 'tutor') {
    redirect('/register/tutor')
  }

  const user = await getAuthenticatedUser()
  if (user) {
    if (user.activeRole === 'admin' && user.roles.includes('admin')) redirect('/admin/dashboard')
    if (user.activeRole === 'tutor' && user.roles.includes('tutor')) redirect('/tutor/dashboard')
    redirect('/student/dashboard')
  }

  return <StudentRegisterForm />
}
