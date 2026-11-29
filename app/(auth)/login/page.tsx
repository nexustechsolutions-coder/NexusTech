import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { LoginForm } from '@/components/auth/auth-forms'
import { getAuthenticatedUser } from '@/lib/server/domain'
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
    const hasTutorApp = store.tutorApplications.some((a) => a.userId === user.id)
    const isPendingTutor = hasTutorApp && !user.roles.includes('admin') && !user.roles.includes('tutor')
    const safeNext =
      next &&
      next.startsWith('/') &&
      !next.startsWith('//') &&
      (!next.startsWith('/admin') || user.roles.includes('admin')) &&
      (!next.startsWith('/student') || (!isPendingTutor && !user.roles.includes('tutor'))) &&
      (!next.startsWith('/tutor') ||
        next.startsWith('/tutor/application') ||
        user.roles.includes('tutor') ||
        user.roles.includes('admin'))
        ? next
        : null
    if (safeNext) redirect(safeNext)
    if (user.activeRole === 'admin' && user.roles.includes('admin')) redirect('/admin/dashboard')
    if (user.activeRole === 'tutor' && user.roles.includes('tutor')) redirect('/tutor/dashboard')
    if (isPendingTutor) redirect('/tutor/application')
    redirect('/student/dashboard')
  }

  return <LoginForm nextUrl={next} />
}
