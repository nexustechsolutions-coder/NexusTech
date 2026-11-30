import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { StudentRegisterForm } from '@/components/auth/auth-forms'
import { getAuthenticatedUser, isVerifiedTutorAccount } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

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
    const store = getStore()
    const isVerifiedTutor = isVerifiedTutorAccount(user, store)
    const hasTutorRecord =
      store.tutorApplications.some((a) => a.userId === user.id) ||
      store.tutorProfiles.some((t) => t.userId === user.id) ||
      user.roles.includes('tutor')
    if (user.activeRole === 'admin' && user.roles.includes('admin')) redirect('/admin/dashboard')
    if (isVerifiedTutor) redirect('/tutor/dashboard')
    if (hasTutorRecord) redirect('/tutor/application')
    redirect('/student/dashboard')
  }

  return <StudentRegisterForm />
}
