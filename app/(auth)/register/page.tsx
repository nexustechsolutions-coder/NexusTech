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
    if (user.emailVerified === false && !user.roles.includes('admin')) {
      redirect('/verify-email')
    }
    const store = getStore()
    const isVerifiedTutor = isVerifiedTutorAccount(user, store)
    const userIds = new Set([user.id, ...(user.firebaseUid ? [user.firebaseUid] : [])])
    const hasTutorRecord =
      store.tutorApplications.some((a) => userIds.has(a.userId)) ||
      store.tutorProfiles.some((t) => userIds.has(t.userId)) ||
      user.roles.includes('tutor') ||
      user.activeRole === 'tutor'
    if (user.roles.includes('admin') && user.activeRole !== 'tutor') redirect('/admin/dashboard')
    if (isVerifiedTutor) redirect('/tutor/dashboard')
    if (hasTutorRecord) redirect('/tutor/application')
    redirect('/student/dashboard')
  }

  return <StudentRegisterForm />
}
