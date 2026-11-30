import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { LoginForm } from '@/components/auth/auth-forms'
import { getAuthenticatedUser, isVerifiedTutorAccount } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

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
    const store = getStore()
    const isVerifiedTutor = isVerifiedTutorAccount(user, store)
    const hasTutorRecord =
      store.tutorApplications.some((a) => a.userId === user.id) ||
      store.tutorProfiles.some((t) => t.userId === user.id) ||
      user.roles.includes('tutor')
    const isTutorAccount = !user.roles.includes('admin') && hasTutorRecord
    const safeNext =
      next &&
      next.startsWith('/') &&
      !next.startsWith('//') &&
      (!next.startsWith('/admin') || user.roles.includes('admin')) &&
      (!next.startsWith('/student') || !isTutorAccount) &&
      (!next.startsWith('/tutor') ||
        next.startsWith('/tutor/application') ||
        isVerifiedTutor ||
        user.roles.includes('admin'))
        ? next
        : null
    if (safeNext) redirect(safeNext)
    if (user.activeRole === 'admin' && user.roles.includes('admin')) redirect('/admin/dashboard')
    if (isVerifiedTutor) redirect('/tutor/dashboard')
    if (isTutorAccount) redirect('/tutor/application')
    redirect('/student/dashboard')
  }

  return <LoginForm nextUrl={next} />
}
