import { redirect } from 'next/navigation'
import { DashboardShell } from '@/components/portal/dashboard-shell'
import { getAuthenticatedUser } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export default async function TutorLayout({ children }: { children: React.ReactNode }) {
  const user = await getAuthenticatedUser()
  if (!user) {
    redirect('/login?next=/tutor/dashboard')
  }

  const store = getStore()
  const hasApp = store.tutorApplications.some((a) => a.userId === user.id)
  if (!user.roles.includes('tutor') && !user.roles.includes('admin') && !hasApp) {
    redirect('/become-a-tutor')
  }

  const notifications = store.notifications.filter((n) => n.userId === user.id)

  return (
    <DashboardShell
      role="tutor"
      userName={user.fullName}
      userEmail={user.email}
      notifications={notifications}
    >
      {children}
    </DashboardShell>
  )
}
