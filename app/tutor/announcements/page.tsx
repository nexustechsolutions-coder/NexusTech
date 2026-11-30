import { redirect } from 'next/navigation'
import { TutorAnnouncementsClient } from '@/components/portal/tutor-client'
import { getAuthenticatedUser, isVerifiedTutorAccount } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function TutorAnnouncementsPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  if (!isVerifiedTutorAccount(user, store)) redirect('/tutor/application')
  const courses = store.courses.filter((c) => c.tutorId === user.id)
  const announcements = store.announcements.filter((a) => a.tutorId === user.id)

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Course Announcements</h1>
        <p className="text-sm text-muted-foreground">
          Broadcast class updates, revision schedules and exam reminders to enrolled students.
        </p>
      </div>
      <TutorAnnouncementsClient courses={courses} announcements={announcements} />
    </div>
  )
}
