import { redirect } from 'next/navigation'
import { TutorAssessmentsClient } from '@/components/portal/tutor-client'
import { isAiConfigured } from '@/lib/integrations/ai'
import { getAuthenticatedUser, getUserIdsSet, isVerifiedTutorAccount } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function TutorAssessmentsPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  if (!isVerifiedTutorAccount(user, store)) redirect('/tutor/application')
  const userIds = getUserIdsSet(user)
  const courses = store.courses.filter((c) => userIds.has(c.tutorId))
  const assessments = store.assessments.filter((a) => userIds.has(a.tutorId))

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Assessments, Exams & AI Question Builder</h1>
        <p className="text-sm text-muted-foreground">
          Build timed exams or generate draft questions with AI — all AI drafts require explicit tutor review before publishing.
        </p>
      </div>
      <TutorAssessmentsClient courses={courses} assessments={assessments} aiConfigured={isAiConfigured()} />
    </div>
  )
}
