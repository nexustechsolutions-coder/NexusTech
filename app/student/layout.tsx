import { redirect } from 'next/navigation'
import { DashboardShell } from '@/components/portal/dashboard-shell'
import { getAuthenticatedUser, isVerifiedTutorAccount, refreshSubscriptionExpiries } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function StudentLayout({ children }: { children: React.ReactNode }) {
  const user = await getAuthenticatedUser()
  if (!user) {
    redirect('/login?next=/student/dashboard')
  }
  if (user.emailVerified === false) {
    redirect('/verify-email')
  }
  if (user.roles.includes('admin')) {
    redirect('/admin/dashboard')
  }
  refreshSubscriptionExpiries()
  const store = getStore()
  const userIds = new Set([user.id, ...(user.firebaseUid ? [user.firebaseUid] : [])])
  const hasApp = store.tutorApplications.some((a) => userIds.has(a.userId))
  const hasTutorProfile = store.tutorProfiles.some((t) => userIds.has(t.userId))
  const isVerifiedTutor = isVerifiedTutorAccount(user, store)
  if (
    isVerifiedTutor ||
    user.roles.includes('tutor') ||
    user.activeRole === 'tutor' ||
    hasApp ||
    hasTutorProfile
  ) {
    redirect(isVerifiedTutor ? '/tutor/dashboard' : '/tutor/application')
  }
  const notifications = store.notifications.filter((n) => userIds.has(n.userId))

  return (
    <DashboardShell
      role="student"
      userName={user.fullName}
      userEmail={user.email}
      userRoles={user.roles}
      notifications={notifications}
    >
      {children}
    </DashboardShell>
  )
}
