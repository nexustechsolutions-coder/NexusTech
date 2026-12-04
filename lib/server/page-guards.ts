import { redirect } from 'next/navigation'
import {
  getAuthenticatedUser,
  getUserIdsSet,
  isAdminUser,
  isVerifiedTutorAccount,
} from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'
import type { User } from '@/lib/types'

export async function requireAdminPage(nextPath = '/admin/dashboard'): Promise<User> {
  const user = await getAuthenticatedUser()
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(nextPath)}`)
  }
  if (!user.emailVerified) {
    redirect('/verify-email')
  }
  if (!isAdminUser(user)) {
    const store = getStore()
    if (isVerifiedTutorAccount(user, store)) {
      redirect('/tutor/dashboard')
    }
    const userIds = getUserIdsSet(user)
    const hasTutorRecord =
      user.roles.includes('tutor') ||
      user.activeRole === 'tutor' ||
      store.tutorApplications.some((a) => userIds.has(a.userId)) ||
      store.tutorProfiles.some((t) => userIds.has(t.userId))
    redirect(hasTutorRecord ? '/tutor/application' : '/student/dashboard')
  }
  return user
}
