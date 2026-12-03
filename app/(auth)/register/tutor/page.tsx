import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { TutorRegisterForm } from '@/components/auth/auth-forms'
import { getAuthenticatedUser, isVerifiedTutorAccount } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export const metadata: Metadata = { title: 'Create Tutor Account' }
export const dynamic = 'force-dynamic'

export default async function TutorRegisterPage() {
  const user = await getAuthenticatedUser()
  if (user) {
    if (user.emailVerified === false && !user.roles.includes('admin')) {
      redirect('/verify-email')
    }
    const store = getStore()
    if (user.roles.includes('admin') && user.activeRole !== 'tutor') redirect('/admin/dashboard')
    if (isVerifiedTutorAccount(user, store)) redirect('/tutor/dashboard')
    const userIds = new Set([user.id, ...(user.firebaseUid ? [user.firebaseUid] : [])])
    const hasTutorRecord =
      store.tutorApplications.some((a) => userIds.has(a.userId)) ||
      store.tutorProfiles.some((t) => userIds.has(t.userId)) ||
      user.roles.includes('tutor') ||
      user.activeRole === 'tutor'
    redirect(hasTutorRecord ? '/tutor/application' : '/student/dashboard')
  }

  return <TutorRegisterForm />
}
