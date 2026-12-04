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
    if (user.emailVerified === false) {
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
    const isTutorAccount = !user.roles.includes('admin') && (isVerifiedTutor || hasTutorRecord)
    const safeNext =
      next &&
      next.startsWith('/') &&
      !next.startsWith('//') &&
      (!next.startsWith('/admin') || user.roles.includes('admin')) &&
      (!next.startsWith('/student') || (!isTutorAccount && !user.roles.includes('admin'))) &&
      (!next.startsWith('/tutor') ||
        next.startsWith('/tutor/application') ||
        isVerifiedTutor ||
        user.roles.includes('admin'))
        ? next
        : null
    if (safeNext) redirect(safeNext)
    if (user.roles.includes('admin')) {
      redirect(user.activeRole === 'tutor' && isVerifiedTutor ? '/tutor/dashboard' : '/admin/dashboard')
    }
    if (isVerifiedTutor) redirect('/tutor/dashboard')
    if (isTutorAccount) redirect('/tutor/application')
    redirect('/student/dashboard')
  }

  return <LoginForm nextUrl={next} />
}
