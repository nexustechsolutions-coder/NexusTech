import { redirect } from 'next/navigation'
import { formatDateShort } from '@/lib/format'
import { getAuthenticatedUser, getUserIdsSet, isVerifiedTutorAccount } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function TutorResultsPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  if (!isVerifiedTutorAccount(user, store)) redirect('/tutor/application')
  const userIds = getUserIdsSet(user)
  const myAssessments = store.assessments.filter((a) => userIds.has(a.tutorId))
  const myAsmIds = new Set(myAssessments.map((a) => a.id))
  const published = store.assessmentAttempts.filter(
    (att) => att.status === 'published' && myAsmIds.has(att.assessmentId),
  )

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Published Results</h1>
        <p className="text-sm text-muted-foreground">
          Audit trail of approved and released student result slips across your courses.
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              <th className="p-4">Student</th>
              <th className="p-4">Assessment</th>
              <th className="p-4">Score</th>
              <th className="p-4">Grade</th>
              <th className="p-4">Reference</th>
              <th className="p-4">Published</th>
            </tr>
          </thead>
          <tbody>
            {published.map((att) => {
              const student = store.users.find((u) => u.id === att.studentId)
              const asm = store.assessments.find((a) => a.id === att.assessmentId)
              return (
                <tr key={att.id} className="border-b last:border-0">
                  <td className="p-4 font-medium">{student?.fullName || att.studentId}</td>
                  <td className="p-4">{asm?.title}</td>
                  <td className="p-4 tabular-nums">{att.finalScore}/{asm?.totalMarks} ({att.percentage}%)</td>
                  <td className="p-4 font-semibold">{att.grade}</td>
                  <td className="p-4 font-mono text-xs">{att.verificationReference || att.id}</td>
                  <td className="p-4 text-muted-foreground">{att.publishedAt ? formatDateShort(att.publishedAt) : '—'}</td>
                </tr>
              )
            })}
            {!published.length && (
              <tr>
                <td colSpan={6} className="p-8 text-center text-muted-foreground">No published results yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
