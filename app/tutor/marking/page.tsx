import { redirect } from 'next/navigation'
import { TutorMarkingClient } from '@/components/portal/tutor-client'
import { getAuthenticatedUser, getUserIdsSet, isVerifiedTutorAccount } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'
import type { Assessment, Question } from '@/lib/types'

export const dynamic = 'force-dynamic'

export default async function TutorMarkingPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  if (!isVerifiedTutorAccount(user, store)) redirect('/tutor/application')
  const userIds = getUserIdsSet(user)
  const myAssessments = store.assessments.filter((a) => userIds.has(a.tutorId))
  const assessmentsById: Record<string, Assessment> = {}
  for (const a of myAssessments) assessmentsById[a.id] = a

  const attempts = store.assessmentAttempts.filter(
    (att) => att.status !== 'in_progress' && assessmentsById[att.assessmentId],
  )
  const questionsById: Record<string, Question> = {}
  for (const q of store.questions) questionsById[q.id] = q

  const studentNamesById: Record<string, string> = {}
  for (const u of store.users) studentNamesById[u.id] = u.fullName

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Marking Supervision & AI Review</h1>
        <p className="text-sm text-muted-foreground">
          Review deterministic objective marks and AI prose suggestions. No written marks are final or visible to students until approved and published here.
        </p>
      </div>
      {attempts.length ? (
        <TutorMarkingClient
          attempts={attempts}
          assessmentsById={assessmentsById}
          questionsById={questionsById}
          studentNamesById={studentNamesById}
        />
      ) : (
        <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
          No submitted assessments awaiting marking review.
        </div>
      )}
    </div>
  )
}
