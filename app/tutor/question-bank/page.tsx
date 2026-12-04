import { redirect } from 'next/navigation'
import { TutorQuestionBankClient } from '@/components/portal/tutor-client'
import { getAuthenticatedUser, getUserIdsSet, isVerifiedTutorAccount } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function TutorQuestionBankPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  if (!isVerifiedTutorAccount(user, store)) redirect('/tutor/application')
  const userIds = getUserIdsSet(user)
  const courses = store.courses.filter((c) => userIds.has(c.tutorId))
  const questions = store.questions.filter((q) => userIds.has(q.tutorId))

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Question Bank</h1>
        <p className="text-sm text-muted-foreground">
          Maintain reusable objective, short-answer and rubric-scored essay questions.
        </p>
      </div>
      <TutorQuestionBankClient courses={courses} questions={questions} />
    </div>
  )
}
