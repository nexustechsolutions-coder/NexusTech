import { redirect } from 'next/navigation'
import { Award } from 'lucide-react'
import { formatDateShort } from '@/lib/format'
import { getAuthenticatedUser, getUserIdsSet } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export default async function StudentAchievementsPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  const userIds = getUserIdsSet(user)
  const earned = store.studentAchievements.filter((a) => userIds.has(a.studentId))
  const allTokens = store.rewardTokens.filter((t) => t.isActive)

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-bold">Appreciation Tokens & Achievements</h1>
        <p className="text-sm text-muted-foreground">
          Non-financial recognition awards earned for consistency, excellence and active participation.
        </p>
      </div>

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">Your Earned Tokens ({earned.length})</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {earned.map((ach) => {
            const token = store.rewardTokens.find((t) => t.id === ach.tokenId)
            const course = ach.courseId ? store.courses.find((c) => c.id === ach.courseId) : undefined
            return (
              <div key={ach.id} className="flex flex-col gap-2 rounded-xl border bg-card p-5">
                <div className="flex items-center gap-2 text-brand-royal">
                  <Award className="size-5" aria-hidden="true" />
                  <span className="font-semibold">{token?.name || 'Appreciation Token'}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {token?.category} {course ? `· ${course.title}` : ''}
                </p>
                <p className="text-sm">{ach.reason}</p>
                <p className="mt-auto text-xs text-muted-foreground">Awarded {formatDateShort(ach.awardedAt)}</p>
              </div>
            )
          })}
          {!earned.length && (
            <p className="text-sm text-muted-foreground">Complete lessons and assessments to earn tokens.</p>
          )}
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">Available Platform Tokens</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {allTokens.map((t) => (
            <div key={t.id} className="rounded-xl border bg-muted/30 p-4">
              <p className="text-xs text-muted-foreground">{t.category}</p>
              <p className="font-semibold">{t.name}</p>
              <p className="mt-1 text-xs text-muted-foreground">{t.criteria}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
