import { redirect } from 'next/navigation'
import { AssessmentsRunnerClient } from '@/components/portal/student-client'
import { getAuthenticatedUser } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'
import type { Question } from '@/lib/types'

export default async function StudentAssessmentsPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  const activeCourseIds = new Set(
    store.enrollments.filter((e) => e.studentId === user.id && e.status === 'active').map((e) => e.courseId),
  )
  const assessments = store.assessments.filter((a) => a.isPublished && activeCourseIds.has(a.courseId))
  const attempts = store.assessmentAttempts.filter((att) => att.studentId === user.id)

  const questionsById: Record<string, Question> = {}
  for (const q of store.questions) {
    // Strip answer correctness metadata when hydrating student-facing quiz options
    questionsById[q.id] = {
      ...q,
      modelAnswer: undefined,
      options: q.options.map((o) => ({ id: o.id, label: o.label, isCorrect: false })),
    }
  }

  const coursesById: Record<string, string> = {}
  for (const c of store.courses) coursesById[c.id] = c.title

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Assessments & Timed Examinations</h1>
        <p className="text-sm text-muted-foreground">
          Complete quizzes, assignments and timed exams. Prose responses are reviewed by your tutor before publication.
        </p>
      </div>
      {assessments.length ? (
        <AssessmentsRunnerClient
          assessments={assessments}
          questionsById={questionsById}
          attempts={attempts}
          coursesById={coursesById}
        />
      ) : (
        <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
          No active assessments assigned to your current courses.
        </div>
      )}
    </div>
  )
}
