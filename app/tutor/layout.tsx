import { redirect } from 'next/navigation'
import { DashboardShell } from '@/components/portal/dashboard-shell'
import { getAuthenticatedUser } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export default async function TutorLayout({ children }: { children: React.ReactNode }) {
  const user = await getAuthenticatedUser()
  if (!user) {
    redirect('/login?next=/tutor/application')
  }

  const store = getStore()
  const hasApp = store.tutorApplications.some((a) => a.userId === user.id)
  const notifications = store.notifications.filter((n) => n.userId === user.id)

  return (
    <DashboardShell
      role="tutor"
      userName={user.fullName}
      userEmail={user.email}
      userRoles={user.roles}
      hasTutorApplication={hasApp}
      notifications={notifications}
    >
      {children}
    </DashboardShell>
  )
}
