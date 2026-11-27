import type { Metadata } from 'next'
import Link from 'next/link'
import { buttonVariants } from '@/components/ui/button'
import { CourseCard } from '@/components/marketplace/course-card'
import { FilterSelect } from '@/components/marketplace/filter-select'
import { EmptyState, PageHeader } from '@/components/site/page-header'
import { EDUCATION_LEVELS, getSubjects, searchCourses } from '@/lib/catalog'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Explore Courses',
  description: 'Browse published courses from verified tutors across every subject and education level.',
}

const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

export default async function ExplorePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const sp = await searchParams
  const filters = { q: pick(sp.q), subject: pick(sp.subject), level: pick(sp.level) }
  const results = searchCourses(filters)

  return (
    <>
      <PageHeader title="Explore courses" description="Structured courses with live classes, recorded lessons, assessments and certificates." />
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-10 sm:px-6 lg:px-8">
        <form aria-label="Filter courses" className="flex flex-col gap-4 rounded-xl border bg-card p-5 md:flex-row md:items-end">
          <div className="flex flex-1 flex-col gap-1.5">
            <label htmlFor="course-q" className="text-sm font-medium">
              Keyword
            </label>
            <input
              id="course-q"
              name="q"
              type="search"
              defaultValue={filters.q}
              placeholder="e.g. calculus, Python, composition"
              className="h-10 rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          </div>
          <div className="md:w-48">
            <FilterSelect name="subject" label="Subject" defaultValue={filters.subject} options={getSubjects().map((s) => ({ value: s.name, label: s.name }))} />
          </div>
          <div className="md:w-48">
            <FilterSelect name="level" label="Level" defaultValue={filters.level} options={EDUCATION_LEVELS.map((l) => ({ value: l, label: l }))} />
          </div>
          <div className="flex gap-2">
            <button type="submit" className={buttonVariants({ size: 'lg', className: 'h-10 px-5' })}>
              Search
            </button>
            <Link href="/explore" className={buttonVariants({ variant: 'ghost', size: 'lg', className: 'h-10' })}>
              Reset
            </Link>
          </div>
        </form>
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {results.length} {results.length === 1 ? 'course' : 'courses'}
        </p>
        {results.length ? (
          <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {results.map((c) => (
              <li key={c.id}>
                <CourseCard course={c} />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="No courses found" description="Try a different keyword, or clear the subject and level filters." />
        )}
      </div>
    </>
  )
}
