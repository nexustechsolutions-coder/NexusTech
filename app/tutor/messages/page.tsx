import { redirect } from 'next/navigation'
import { TutorMessagesClient } from '@/components/portal/tutor-client'
import { getAuthenticatedUser, getUserIdsSet, isVerifiedTutorAccount } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function TutorMessagesPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  const userIds = getUserIdsSet(user)
  const isVerifiedTutor = isVerifiedTutorAccount(user, store)
  const myCourses = isVerifiedTutor ? store.courses.filter((c) => userIds.has(c.tutorId)) : []
  const myCourseIds = new Set(myCourses.map((c) => c.id))
  const courseTitlesById: Record<string, string> = {}
  for (const c of myCourses) courseTitlesById[c.id] = c.title

  const questions = isVerifiedTutor ? store.courseQuestions.filter((q) => myCourseIds.has(q.courseId)) : []
  const conversations = store.conversations
    .filter(
      (c) =>
        c.participantIds.some((pid) => userIds.has(pid)) ||
        Boolean(c.tutorUid && userIds.has(c.tutorUid)),
    )
    .sort(
      (a, b) =>
        new Date(b.lastMessageAt || b.createdAt).getTime() -
        new Date(a.lastMessageAt || a.createdAt).getTime(),
    )

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">
          {isVerifiedTutor ? 'Student Q&A & Admin Support' : 'Admin Verification Support'}
        </h1>
        <p className="text-sm text-muted-foreground">
          {isVerifiedTutor
            ? 'Respond to course questions publicly or privately, and message Nexus E-Learning administrators directly.'
            : 'Contact Nexus E-Learning administrators directly regarding your verification documents or review status.'}
        </p>
      </div>
      <TutorMessagesClient
        questions={questions}
        conversations={conversations}
        courseTitlesById={courseTitlesById}
        applicantOnlySupport={!isVerifiedTutor}
      />
    </div>
  )
}
