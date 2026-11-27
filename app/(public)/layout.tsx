import { SiteFooter } from '@/components/site/site-footer'
import { SiteHeader } from '@/components/site/site-header'
import { getAuthenticatedUser } from '@/lib/server/domain'

export const dynamic = 'force-dynamic'

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const user = await getAuthenticatedUser()
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader
        currentUser={user ? { fullName: user.fullName, activeRole: user.activeRole } : null}
      />
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </div>
  )
}
