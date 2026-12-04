import { formatDateShort } from '@/lib/format'
import { requireAdminPage } from '@/lib/server/page-guards'
import { getStore } from '@/lib/server/store'

export default async function AdminAssessmentsPage() {
  await requireAdminPage('/admin/assessments')
  const store = getStore()

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Assessments & AI Oversight</h1>
        <p className="text-sm text-muted-foreground">
          Monitor active examinations, AI-flagged submissions and tutor marking supervision.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {store.assessments.map((a) => {
          const course = store.courses.find((c) => c.id === a.courseId)
          const attempts = store.assessmentAttempts.filter((att) => att.assessmentId === a.id)
          const flaggedCount = attempts.filter((att) => att.answers.some((ans) => ans.flaggedUncertain)).length
          return (
            <div key={a.id} className="rounded-xl border bg-card p-5 text-sm">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>{course?.title}</span>
                <span>{a.isPublished ? 'Published' : 'Draft'}</span>
              </div>
              <h2 className="mt-1 font-semibold">{a.title}</h2>
              <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                {attempts.length} attempts · {flaggedCount} flagged uncertain · Created {formatDateShort(a.createdAt)}
              </p>
            </div>
          )
        })}
      </div>
    </div>
  )
}
