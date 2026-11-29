import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { TutorRegisterForm } from '@/components/auth/auth-forms'
import { getAuthenticatedUser } from '@/lib/server/domain'

export const metadata: Metadata = { title: 'Create Tutor Account' }
export const dynamic = 'force-dynamic'

export default async function TutorRegisterPage() {
  const user = await getAuthenticatedUser()
  if (user) {
    if (user.roles.includes('tutor')) redirect('/tutor/dashboard')
    redirect('/tutor/application')
  }

  return <TutorRegisterForm />
}
