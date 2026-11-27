import { redirect } from 'next/navigation'
import { TutorMessagesClient } from '@/components/portal/tutor-client'
import { getAuthenticatedUser } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export default async function TutorMessagesPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  const myCourses = store.courses.filter((c) => c.tutorId === user.id)
  const myCourseIds = new Set(myCourses.map((c) => c.id))
  const courseTitlesById: Record<string, string> = {}
  for (const c of myCourses) courseTitlesById[c.id] = c.title

  const questions = store.courseQuestions.filter((q) => myCourseIds.has(q.courseId))
  const conversations = store.conversations.filter((c) => c.participantIds.includes(user.id))

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Student Q&A & Admin Support</h1>
        <p className="text-sm text-muted-foreground">
          Respond to course questions publicly or privately, and message Nexus E-Learning administrators directly.
        </p>
      </div>
      <TutorMessagesClient
        questions={questions}
        conversations={conversations}
        courseTitlesById={courseTitlesById}
      />
    </div>
  )
}
