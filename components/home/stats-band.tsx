import { getPlatformStats } from '@/lib/catalog'

export function StatsBand() {
  const stats = getPlatformStats()
  const items = [
    { label: 'Verified tutors', value: stats.tutors },
    { label: 'Published courses', value: stats.courses },
    { label: 'Active learners', value: stats.students.toLocaleString('en-KE') },
    { label: 'Subjects', value: stats.subjects },
  ]
  return (
    <section aria-label="Platform statistics" className="bg-brand-navy text-white">
      <dl className="mx-auto grid max-w-7xl grid-cols-2 gap-8 px-4 py-12 sm:px-6 lg:grid-cols-4 lg:px-8">
        {items.map((s) => (
          <div key={s.label} className="flex flex-col gap-1">
            <dt className="text-sm text-white/70">{s.label}</dt>
            <dd className="font-heading text-3xl font-bold sm:text-4xl">{s.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
