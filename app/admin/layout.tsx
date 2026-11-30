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
  const store = getStore()
  if (!user.roles.includes('admin')) {
    if (isVerifiedTutorAccount(user, store)) {
      redirect('/tutor/dashboard')
    }
    const hasTutorRecord =
      user.roles.includes('tutor') ||
      store.tutorApplications.some((a) => a.userId === user.id) ||
      store.tutorProfiles.some((t) => t.userId === user.id)
    redirect(hasTutorRecord ? '/tutor/application' : '/student/dashboard')
  }
  const notifications = store.notifications.filter((n) => n.userId === user.id)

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
