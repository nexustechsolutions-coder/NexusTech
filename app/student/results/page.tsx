import { redirect } from 'next/navigation'
import { PrintButton } from '@/components/portal/shared-modals'
import { formatDateShort } from '@/lib/format'
import { getAuthenticatedUser, getUserIdsSet } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export default async function StudentResultsPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  const userIds = getUserIdsSet(user)
  const myAttempts = store.assessmentAttempts.filter((a) => userIds.has(a.studentId))
  const published = myAttempts.filter((a) => a.status === 'published')
  const pendingReview = myAttempts.filter((a) => a.status === 'submitted' || a.status === 'marked')

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Official Result Slips</h1>
          <p className="text-sm text-muted-foreground">
            Tutor-approved examination and assessment result slips issued by Nexus E-Learning.
          </p>
        </div>
        <PrintButton label="Print Result Slips" />
      </div>

      {pendingReview.length > 0 && (
        <div className="rounded-xl border bg-secondary/60 p-4 text-sm">
          <p className="font-semibold">Awaiting Final Tutor Publication ({pendingReview.length})</p>
          <ul className="mt-2 flex flex-col gap-1 text-xs text-muted-foreground">
            {pendingReview.map((att) => {
              const asm = store.assessments.find((a) => a.id === att.assessmentId)
              return (
                <li key={att.id}>
                  {asm?.title} · Status: <span className="capitalize font-medium text-foreground">{att.status}</span>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      <div className="flex flex-col gap-6">
        {published.map((att) => {
          const asm = store.assessments.find((a) => a.id === att.assessmentId)
          const course = asm ? store.courses.find((c) => c.id === asm.courseId) : undefined
          const tutor = asm ? store.tutorProfiles.find((t) => t.userId === asm.tutorId) : undefined
          const passed = (att.finalScore || 0) >= (asm?.passMark || 0)

          return (
            <article key={att.id} className="rounded-2xl border bg-card p-6 shadow-xs print:shadow-none">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-4">
                <div>
                  <p className="text-xs font-semibold tracking-wider text-brand-royal uppercase">
                    Nexus E-Learning · Official Result Slip
                  </p>
                  <h2 className="mt-1 text-xl font-bold">{asm?.title}</h2>
                  <p className="text-sm text-muted-foreground">
                    {course?.title} · Tutor: {tutor?.name}
                  </p>
                </div>
                <div className="text-right tabular-nums">
                  <p className="text-2xl font-bold text-brand-navy dark:text-foreground">
                    {att.finalScore}/{asm?.totalMarks} ({att.percentage}%)
                  </p>
                  <p className={`text-sm font-semibold ${passed ? 'text-success' : 'text-destructive'}`}>
                    Grade {att.grade} · {passed ? 'PASS' : 'NEEDS IMPROVEMENT'}
                  </p>
                </div>
              </div>

              <div className="mt-4 grid gap-3 text-xs text-muted-foreground sm:grid-cols-3">
                <div>Student: <span className="font-medium text-foreground">{user.fullName}</span></div>
                <div>Published: <span className="font-medium text-foreground">{att.publishedAt ? formatDateShort(att.publishedAt) : '—'}</span></div>
                <div>Reference: <span className="font-mono font-medium text-foreground">{att.verificationReference || att.id}</span></div>
              </div>

              {att.tutorComments && (
                <div className="mt-4 rounded-xl bg-muted/40 p-4 text-sm">
                  <p className="text-xs font-semibold text-muted-foreground uppercase">Tutor Feedback</p>
                  <p className="mt-1">{att.tutorComments}</p>
                </div>
              )}

              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b text-muted-foreground">
                      <th className="py-2 pr-4">Question</th>
                      <th className="py-2 pr-4">Marks</th>
                      <th className="py-2">Feedback</th>
                    </tr>
                  </thead>
                  <tbody>
                    {att.answers.map((ans, idx) => {
                      const q = store.questions.find((item) => item.id === ans.questionId)
                      return (
                        <tr key={ans.questionId} className="border-b last:border-0">
                          <td className="py-2 pr-4 font-medium">Q{idx + 1}: {q?.prompt.slice(0, 70)}...</td>
                          <td className="py-2 pr-4 tabular-nums">{ans.finalMarks ?? 0}/{q?.marks ?? 0}</td>
                          <td className="py-2 text-muted-foreground">{ans.tutorFeedback || 'Reviewed'}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </article>
          )
        })}
        {!published.length && (
          <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
            No published result slips yet.
          </div>
        )}
      </div>
    </div>
  )
}
