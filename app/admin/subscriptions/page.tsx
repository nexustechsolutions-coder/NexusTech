import { formatDateShort } from '@/lib/format'
import { refreshSubscriptionExpiries } from '@/lib/server/domain'
import { requireAdminPage } from '@/lib/server/page-guards'
import { getStore } from '@/lib/server/store'

export default async function AdminSubscriptionsPage() {
  await requireAdminPage('/admin/subscriptions')
  refreshSubscriptionExpiries()
  const store = getStore()

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Subscriptions Directory</h1>
        <p className="text-sm text-muted-foreground">Track active, expired and refunded course subscriptions.</p>
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              <th className="p-4">Student</th>
              <th className="p-4">Course</th>
              <th className="p-4">Plan</th>
              <th className="p-4">Status</th>
              <th className="p-4">Start</th>
              <th className="p-4">Expires</th>
            </tr>
          </thead>
          <tbody>
            {store.enrollments.map((e) => {
              const student = store.users.find((u) => u.id === e.studentId)
              const course = store.courses.find((c) => c.id === e.courseId)
              return (
                <tr key={e.id} className="border-b last:border-0">
                  <td className="p-4 font-medium">{student?.fullName || e.studentId}</td>
                  <td className="p-4">{course?.title || e.courseId}</td>
                  <td className="p-4 text-muted-foreground">{e.planLabel}</td>
                  <td className="p-4 capitalize">{e.status}</td>
                  <td className="p-4 text-muted-foreground">{formatDateShort(e.startsAt)}</td>
                  <td className="p-4 text-muted-foreground">{formatDateShort(e.expiresAt)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
