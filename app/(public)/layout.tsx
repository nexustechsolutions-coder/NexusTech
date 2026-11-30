import { SiteFooter } from '@/components/site/site-footer'
import { SiteHeader } from '@/components/site/site-header'
import { getAuthenticatedUser, isVerifiedTutorAccount } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const user = await getAuthenticatedUser()
  const store = getStore()
  const isVerifiedTutor = user ? isVerifiedTutorAccount(user, store) : false
  const hasTutorApplication = user
    ? store.tutorApplications.some((a) => a.userId === user.id) ||
      store.tutorProfiles.some((t) => t.userId === user.id) ||
      (user.roles.includes('tutor') && !isVerifiedTutor)
    : false
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader
        currentUser={
          user
            ? {
                fullName: user.fullName,
                activeRole: user.activeRole,
                hasTutorApplication,
                isVerifiedTutor,
              }
            : null
        }
      />
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </div>
  )
}
