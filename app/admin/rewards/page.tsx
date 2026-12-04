import { AdminRewardsClient } from '@/components/portal/admin-client'
import { sanitizeUser } from '@/lib/server/auth'
import { requireAdminPage } from '@/lib/server/page-guards'
import { getStore } from '@/lib/server/store'

export default async function AdminRewardsPage() {
  await requireAdminPage('/admin/rewards')
  const store = getStore()
  const students = store.users.filter((u) => u.roles.includes('student')).map(sanitizeUser)

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Appreciation Tokens & Rewards</h1>
        <p className="text-sm text-muted-foreground">
          Manage non-monetary student recognition badges and award honors directly.
        </p>
      </div>
      <AdminRewardsClient tokens={store.rewardTokens} students={students} />
    </div>
  )
}
