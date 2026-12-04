import { redirect } from 'next/navigation'
import { StudentQuestionsClient } from '@/components/portal/student-client'
import { getAuthenticatedUser, getUserIdsSet } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export default async function StudentQuestionsPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  const userIds = getUserIdsSet(user)
  const activeIds = new Set(
    store.enrollments.filter((e) => userIds.has(e.studentId) && e.status === 'active').map((e) => e.courseId),
  )
  const courses = store.courses.filter((c) => activeIds.has(c.id))
  const questions = store.courseQuestions.filter(
    (q) => activeIds.has(q.courseId) && (userIds.has(q.studentId) || q.isSharedWithClass),
  )

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Course Questions & Answers</h1>
        <p className="text-sm text-muted-foreground">
          Ask lesson-specific questions and review tutor explanations shared with your class.
        </p>
      </div>
      <StudentQuestionsClient courses={courses} questions={questions} />
    </div>
  )
}
