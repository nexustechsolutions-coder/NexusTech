import type { Metadata } from 'next'
import Link from 'next/link'
import { buttonVariants } from '@/components/ui/button'
import { FilterSelect } from '@/components/marketplace/filter-select'
import { TutorCard } from '@/components/marketplace/tutor-card'
import { EmptyState, PageHeader } from '@/components/site/page-header'
import { EDUCATION_LEVELS, getSubjects, searchTutors, type TutorFilters } from '@/lib/catalog'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Find Tutors',
  description: 'Browse verified tutors by subject, education level, price, rating and availability.',
}

const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

export default async function TutorsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const sp = await searchParams
  const filters: TutorFilters = {
    q: pick(sp.q),
    subject: pick(sp.subject),
    level: pick(sp.level),
    minRating: pick(sp.minRating),
    maxPrice: pick(sp.maxPrice),
    availability: pick(sp.availability),
  }
  const results = searchTutors(filters)

  return (
    <>
      <PageHeader
        title="Find a verified tutor"
        description="Every tutor listed has passed identity and qualification checks. Rankings use verified ratings and course quality, with fair visibility for new tutors."
      />
      <div className="mx-auto flex max-w-7xl flex-col gap-8 px-4 py-10 sm:px-6 lg:flex-row lg:px-8">
        <aside className="lg:w-72 lg:shrink-0">
          <form className="flex flex-col gap-4 rounded-xl border bg-card p-5 lg:sticky lg:top-24" aria-label="Filter tutors">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="filter-q" className="text-sm font-medium">
                Keyword
              </label>
              <input
                id="filter-q"
                name="q"
                type="search"
                defaultValue={filters.q}
                placeholder="Name, subject or course"
                className="h-10 rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              />
            </div>
            <FilterSelect name="subject" label="Subject" defaultValue={filters.subject} options={getSubjects().map((s) => ({ value: s.name, label: s.name }))} />
            <FilterSelect name="level" label="Education level" defaultValue={filters.level} options={EDUCATION_LEVELS.map((l) => ({ value: l, label: l }))} />
            <FilterSelect
              name="maxPrice"
              label="Starting price"
              defaultValue={filters.maxPrice}
              options={[
                { value: '1500', label: 'Up to KES 1,500' },
                { value: '2500', label: 'Up to KES 2,500' },
                { value: '4000', label: 'Up to KES 4,000' },
              ]}
            />
            <FilterSelect
              name="minRating"
              label="Minimum rating"
              defaultValue={filters.minRating}
              options={[
                { value: '4.5', label: '4.5 and above' },
                { value: '4.8', label: '4.8 and above' },
              ]}
            />
            <FilterSelect
              name="availability"
              label="Availability"
              defaultValue={filters.availability}
              options={['Weekdays', 'Evenings', 'Weekends', 'Flexible'].map((a) => ({ value: a, label: a }))}
            />
            <div className="flex gap-2 pt-1">
              <button type="submit" className={buttonVariants({ size: 'lg', className: 'flex-1' })}>
                Apply filters
              </button>
              <Link href="/tutors" className={buttonVariants({ variant: 'ghost', size: 'lg' })}>
                Reset
              </Link>
            </div>
          </form>
        </aside>
        <section aria-live="polite" className="flex flex-1 flex-col gap-4">
          <p className="text-sm text-muted-foreground">
            {results.length} verified {results.length === 1 ? 'tutor' : 'tutors'}
          </p>
          {results.length ? (
            <ul className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
              {results.map((t) => (
                <li key={t.id}>
                  <TutorCard tutor={t} />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No tutors match these filters" description="Try widening your price range or choosing a different subject or level." />
          )}
        </section>
      </div>
    </>
  )
}
