import Link from 'next/link'
import { ArrowRight, BookOpen, GraduationCap } from 'lucide-react'
import { CourseCard } from '@/components/marketplace/course-card'
import { TutorCard } from '@/components/marketplace/tutor-card'
import { SectionHeading } from '@/components/site/section-heading'
import { buttonVariants } from '@/components/ui/button'
import { getFeaturedTutors, getTrendingCourses } from '@/lib/catalog'

function ViewAll({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="flex items-center gap-1 text-sm font-semibold text-brand-royal hover:underline">
      {label}
      <ArrowRight className="size-4" aria-hidden="true" />
    </Link>
  )
}

export function FeaturedTutors() {
  const tutors = getFeaturedTutors(3)

  return (
    <section aria-labelledby="featured-heading" className="border-y bg-card">
      <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <SectionHeading
            id="featured-heading"
            eyebrow="Featured tutors"
            title="Learn from verified educators"
            description="Ranked by verified ratings, course quality and engagement — with fair visibility for newly verified tutors."
          />
          <ViewAll href="/tutors" label="Browse all tutors" />
        </div>
        {tutors.length ? (
          <ul className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {tutors.map((t) => (
              <li key={t.id}>
                <TutorCard tutor={t} />
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-10 flex flex-col items-start justify-between gap-4 rounded-xl border bg-background p-8 sm:flex-row sm:items-center">
            <div className="flex items-start gap-4">
              <GraduationCap className="mt-0.5 size-6 shrink-0 text-brand-teal" aria-hidden="true" />
              <div className="flex flex-col gap-1">
                <h3 className="font-semibold">Verified tutors joining soon</h3>
                <p className="text-sm text-muted-foreground">
                  Approved educator profiles appear here once identity and credential checks are completed.
                </p>
              </div>
            </div>
            <Link href="/become-a-tutor" className={buttonVariants({ variant: 'outline', size: 'lg' })}>
              Apply to teach
            </Link>
          </div>
        )}
      </div>
    </section>
  )
}

export function TrendingCourses() {
  const courses = getTrendingCourses(4)

  return (
    <section aria-labelledby="trending-heading" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <SectionHeading id="trending-heading" eyebrow="Trending courses" title="What students are enrolling in" />
        <ViewAll href="/explore" label="Explore all courses" />
      </div>
      {courses.length ? (
        <ul className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {courses.map((c) => (
            <li key={c.id}>
              <CourseCard course={c} />
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-10 flex flex-col items-start justify-between gap-4 rounded-xl border bg-card p-8 sm:flex-row sm:items-center">
          <div className="flex items-start gap-4">
            <BookOpen className="mt-0.5 size-6 shrink-0 text-brand-royal" aria-hidden="true" />
            <div className="flex flex-col gap-1">
              <h3 className="font-semibold">Courses are being published</h3>
              <p className="text-sm text-muted-foreground">
                Structured courses will appear here as soon as verified tutors publish their syllabi.
              </p>
            </div>
          </div>
          <Link href="/explore" className={buttonVariants({ variant: 'outline', size: 'lg' })}>
            Browse catalog
          </Link>
        </div>
      )}
    </section>
  )
}
