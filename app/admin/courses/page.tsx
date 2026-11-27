import { AdminCoursesClient } from '@/components/portal/admin-client'
import { getStore } from '@/lib/server/store'

export default async function AdminCoursesPage() {
  const store = getStore()
  const tutorNames: Record<string, string> = {}
  for (const t of store.tutorProfiles) tutorNames[t.userId] = t.name

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Course Governance & Approval</h1>
        <p className="text-sm text-muted-foreground">
          Approve courses submitted by verified tutors with active commission agreements, or suspend non-compliant courses.
        </p>
      </div>
      <AdminCoursesClient courses={store.courses} tutorNames={tutorNames} />
    </div>
  )
}
