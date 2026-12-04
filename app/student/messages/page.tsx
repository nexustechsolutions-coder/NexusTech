import { redirect } from 'next/navigation'
import { StudentMessagesClient } from '@/components/portal/student-client'
import { formatDateShort } from '@/lib/format'
import { getAuthenticatedUser, getUserIdsSet } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export default async function StudentMessagesPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  const userIds = getUserIdsSet(user)
  const activeIds = new Set(
    store.enrollments.filter((e) => userIds.has(e.studentId) && e.status === 'active').map((e) => e.courseId),
  )
  const announcements = store.announcements.filter((a) => activeIds.has(a.courseId))
  const conversations = store.conversations.filter((c) => c.participantIds.some((pid) => userIds.has(pid)))
  const complaints = store.complaints.filter((c) => userIds.has(c.reporterId))

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-bold">Announcements, Messages & Support</h1>
        <p className="text-sm text-muted-foreground">
          Stay updated with tutor notices, direct chats and platform support reporting.
        </p>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="font-semibold">Recent Course Announcements</h2>
        <div className="grid gap-3 md:grid-cols-2">
          {announcements.map((ann) => (
            <div key={ann.id} className="rounded-xl border bg-card p-4">
              <p className="text-xs text-muted-foreground">
                {ann.courseTitle} · {ann.tutorName} · {formatDateShort(ann.createdAt)}
              </p>
              <p className="mt-1 font-semibold">{ann.title}</p>
              <p className="mt-1 text-sm text-muted-foreground">{ann.body}</p>
            </div>
          ))}
          {!announcements.length && (
            <p className="text-sm text-muted-foreground">No announcements yet.</p>
          )}
        </div>
      </section>

      <StudentMessagesClient conversations={conversations} complaints={complaints} />
    </div>
  )
}
