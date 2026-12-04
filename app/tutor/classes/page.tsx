import { redirect } from 'next/navigation'
import { TutorClassesClient } from '@/components/portal/tutor-client'
import { getAuthenticatedUser, getUserIdsSet, isVerifiedTutorAccount } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export default async function TutorClassesPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  if (!isVerifiedTutorAccount(user, store)) redirect('/tutor/application')
  const userIds = getUserIdsSet(user)
  const courses = store.courses.filter((c) => userIds.has(c.tutorId))
  const classes = store.liveClasses.filter((c) => userIds.has(c.tutorId))

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Live Classes & Attendance</h1>
        <p className="text-sm text-muted-foreground">
          Schedule classes, host live video classrooms directly inside Nexus E-Learning and record attendance.
        </p>
      </div>
      <TutorClassesClient courses={courses} classes={classes} />
    </div>
  )
}
