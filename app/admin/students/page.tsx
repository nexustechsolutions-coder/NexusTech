import { requireAdminPage } from '@/lib/server/page-guards'
import { getStore } from '@/lib/server/store'

export default async function AdminStudentsPage() {
  await requireAdminPage('/admin/students')
  const store = getStore()
  const students = store.users.filter((u) => u.roles.includes('student'))

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Students Directory</h1>
        <p className="text-sm text-muted-foreground">
          Registered learners, minor safeguarding consent records and active enrollment counts.
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              <th className="p-4">Name</th>
              <th className="p-4">Email</th>
              <th className="p-4">Level</th>
              <th className="p-4">Minor / Guardian</th>
              <th className="p-4">Active Courses</th>
            </tr>
          </thead>
          <tbody>
            {students.map((s) => {
              const profile = store.studentProfiles.find((p) => p.userId === s.id)
              const activeCount = store.enrollments.filter((e) => e.studentId === s.id && e.status === 'active').length
              return (
                <tr key={s.id} className="border-b last:border-0">
                  <td className="p-4 font-medium">{s.fullName}</td>
                  <td className="p-4 text-muted-foreground">{s.email}</td>
                  <td className="p-4">{profile?.educationLevel || '—'}</td>
                  <td className="p-4 text-xs">
                    {profile?.isMinor
                      ? `Minor (${profile.guardian?.consentGranted ? `Consent by ${profile.guardian.fullName}` : 'Pending consent'})`
                      : 'Adult'}
                  </td>
                  <td className="p-4 tabular-nums">{activeCount}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
