import { redirect } from 'next/navigation'
import { AdminPortalSync } from '@/components/portal/admin-client'
import { DashboardShell } from '@/components/portal/dashboard-shell'
import { getAuthenticatedUser, isVerifiedTutorAccount } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getAuthenticatedUser()
  if (!user) {
    redirect('/login?next=/admin/dashboard')
  }
  if (user.emailVerified === false && !user.roles.includes('admin')) {
    redirect('/verify-email')
  }
  const store = getStore()
  const userIds = new Set([user.id, ...(user.firebaseUid ? [user.firebaseUid] : [])])
  if (!user.roles.includes('admin')) {
    if (isVerifiedTutorAccount(user, store)) {
      redirect('/tutor/dashboard')
    }
    const hasTutorRecord =
      user.roles.includes('tutor') ||
      user.activeRole === 'tutor' ||
      store.tutorApplications.some((a) => userIds.has(a.userId)) ||
      store.tutorProfiles.some((t) => userIds.has(t.userId))
    redirect(hasTutorRecord ? '/tutor/application' : '/student/dashboard')
  }
  const notifications = store.notifications.filter((n) => userIds.has(n.userId))

  return (
    <DashboardShell
      role="admin"
      userName={user.fullName}
      userEmail={user.email}
      userRoles={user.roles}
      notifications={notifications}
    >
      <AdminPortalSync />
      {children}
    </DashboardShell>
  )
}
