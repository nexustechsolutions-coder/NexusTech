import { redirect } from 'next/navigation'
import { TutorQuestionBankClient } from '@/components/portal/tutor-client'
import { getAuthenticatedUser } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export default async function TutorQuestionBankPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  const courses = store.courses.filter((c) => c.tutorId === user.id)
  const questions = store.questions.filter((q) => q.tutorId === user.id)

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
