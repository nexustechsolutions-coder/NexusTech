import Link from 'next/link'
import { redirect } from 'next/navigation'
import { TutorSubmitDraftButton } from '@/components/portal/tutor-client'
import { formatKes } from '@/lib/format'
import { getAuthenticatedUser } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function TutorCoursesPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  const tutor = store.tutorProfiles.find((t) => t.userId === user.id)
  if (!tutor || !tutor.verified) {
    return (
      <div className="flex flex-col gap-4 rounded-2xl border bg-card p-8">
        <h1 className="text-2xl font-bold">Complete Tutor Verification First</h1>
        <p className="text-sm text-muted-foreground">
          You must submit your tutor verification application and receive administrator approval before creating or publishing courses.
        </p>
        <Link href="/tutor/application" className="self-start rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
          Open Verification Application
        </Link>
      </div>
    )
  }

  const courses = store.courses.filter((c) => c.tutorId === user.id)
  const hasActiveAgreement = store.commissionAgreements.some(
    (a) => a.tutorId === user.id && a.status === 'active',
  )

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">My Courses</h1>
          <p className="text-sm text-muted-foreground">Manage curriculum modules, subscription pricing and publication status.</p>
        </div>
        <Link href="/tutor/courses/new" className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
          Create Course
        </Link>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {courses.map((c) => (
          <div key={c.id} className="flex flex-col justify-between gap-3 rounded-xl border bg-card p-5">
            <div>
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>{c.subject} · {c.level}</span>
                <span className="capitalize font-semibold text-foreground">{c.status.replace('_', ' ')}</span>
              </div>
              <h2 className="mt-1 text-lg font-semibold">{c.title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{c.summary}</p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs text-muted-foreground tabular-nums">
              <span>{c.enrolledCount} enrolled · {c.modules.length} modules</span>
              <div className="flex items-center gap-3">
                <span>From {formatKes(c.plans[0]?.priceKes || 0)}</span>
                {c.status === 'draft' && (
                  <TutorSubmitDraftButton courseId={c.id} disabled={!hasActiveAgreement} />
                )}
              </div>
            </div>
          </div>
        ))}
        {!courses.length && (
          <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground md:col-span-2">
            No courses created yet.
          </div>
        )}
      </div>
    </div>
  )
}
