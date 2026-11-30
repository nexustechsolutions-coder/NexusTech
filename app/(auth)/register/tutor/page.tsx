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
    const store = getStore()
    if (user.activeRole === 'admin' && user.roles.includes('admin')) redirect('/admin/dashboard')
    if (isVerifiedTutorAccount(user, store)) redirect('/tutor/dashboard')
    const hasTutorRecord =
      store.tutorApplications.some((a) => a.userId === user.id) ||
      store.tutorProfiles.some((t) => t.userId === user.id) ||
      user.roles.includes('tutor')
    redirect(hasTutorRecord ? '/tutor/application' : '/student/dashboard')
  }

  return <TutorRegisterForm />
}
