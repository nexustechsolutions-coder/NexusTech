import { formatDateShort } from '@/lib/format'
import { requireAdminPage } from '@/lib/server/page-guards'
import { getStore } from '@/lib/server/store'

export default async function AdminResultsPage() {
  await requireAdminPage('/admin/results')
  const store = getStore()
  const attempts = store.assessmentAttempts.filter((a) => a.status !== 'in_progress')

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Results Supervision & Marking Overrides</h1>
        <p className="text-sm text-muted-foreground">Inspect final grades, AI suggestions and tutor override trails.</p>
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              <th className="p-4">Student</th>
              <th className="p-4">Assessment</th>
              <th className="p-4">Status</th>
              <th className="p-4">Objective</th>
              <th className="p-4">Final</th>
              <th className="p-4">Tutor Approved</th>
              <th className="p-4">Submitted</th>
            </tr>
          </thead>
          <tbody>
            {attempts.map((att) => {
              const student = store.users.find((u) => u.id === att.studentId)
              const asm = store.assessments.find((a) => a.id === att.assessmentId)
              return (
                <tr key={att.id} className="border-b last:border-0">
                  <td className="p-4 font-medium">{student?.fullName || att.studentId}</td>
                  <td className="p-4">{asm?.title || att.assessmentId}</td>
                  <td className="p-4 capitalize">{att.status}</td>
                  <td className="p-4 tabular-nums">{att.autoScore}</td>
                  <td className="p-4 font-semibold tabular-nums">{att.finalScore ?? '—'}/{asm?.totalMarks}</td>
                  <td className="p-4">{att.tutorApproved ? 'Yes' : 'Pending'}</td>
                  <td className="p-4 text-muted-foreground">{att.submittedAt ? formatDateShort(att.submittedAt) : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
