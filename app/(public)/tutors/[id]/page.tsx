import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { BadgeCheck, Briefcase, Clock, GraduationCap, Star } from 'lucide-react'
import { CourseCard } from '@/components/marketplace/course-card'
import { TutorAvatar } from '@/components/marketplace/tutor-avatar'
import { EmptyState } from '@/components/site/page-header'
import { getTutor, getTutorCourses, getTutorReviews } from '@/lib/catalog'

type Props = { params: Promise<{ id: string }> }

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const tutor = getTutor((await params).id)
  return tutor ? { title: tutor.name, description: tutor.bio } : { title: 'Tutor not found' }
}

export default async function TutorProfilePage({ params }: Props) {
  const { id } = await params
  const tutor = getTutor(id)
  if (!tutor || !tutor.verified) notFound()

  const tutorCourses = getTutorCourses(tutor.id)
  const tutorReviews = getTutorReviews(tutor.id)

  return (
    <>
      <div className="border-b bg-card">
        <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-12 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <TutorAvatar name={tutor.name} size="lg" />
          <div className="flex flex-col gap-2">
            <h1 className="flex items-center gap-2 text-3xl font-bold">
              {tutor.name}
              <BadgeCheck className="size-6 text-brand-royal" aria-label="Verified tutor" />
            </h1>
            <p className="text-muted-foreground">{tutor.title}</p>
            <ul className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
              <li className="flex items-center gap-1">
                <Star className="size-4 fill-warning text-warning" aria-hidden="true" />
                <span className="font-medium">{tutor.rating.toFixed(1)}</span>
                <span className="text-muted-foreground">({tutor.reviewCount} verified reviews)</span>
              </li>
              <li className="flex items-center gap-1 text-muted-foreground">
                <Briefcase className="size-4" aria-hidden="true" />
                {tutor.experienceYears} years teaching
              </li>
              <li className="flex items-center gap-1 text-muted-foreground">
                <Clock className="size-4" aria-hidden="true" />
                Available {tutor.availability.toLowerCase()}
              </li>
            </ul>
          </div>
        </div>
      </div>

      <div className="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-10 sm:px-6 lg:flex-row lg:px-8">
        <div className="flex flex-1 flex-col gap-10">
          <section aria-labelledby="about-heading" className="flex flex-col gap-3">
            <h2 id="about-heading" className="text-xl font-semibold">About</h2>
            <p className="leading-relaxed text-muted-foreground">{tutor.bio}</p>
          </section>
          <section aria-labelledby="method-heading" className="flex flex-col gap-3">
            <h2 id="method-heading" className="text-xl font-semibold">Teaching methodology</h2>
            <p className="leading-relaxed text-muted-foreground">{tutor.methodology}</p>
          </section>
          <section aria-labelledby="courses-heading" className="flex flex-col gap-4">
            <h2 id="courses-heading" className="text-xl font-semibold">Available courses</h2>
            <ul className="grid gap-6 sm:grid-cols-2">
              {tutorCourses.map((c) => (
                <li key={c.id}>
                  <CourseCard course={c} />
                </li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="reviews-heading" className="flex flex-col gap-4">
            <h2 id="reviews-heading" className="text-xl font-semibold">Verified reviews</h2>
            {tutorReviews.length ? (
              <ul className="flex flex-col gap-4">
                {tutorReviews.map((r) => (
                  <li key={r.id} className="flex flex-col gap-2 rounded-xl border bg-card p-5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{r.studentName}</span>
                      <span className="flex items-center gap-1 text-sm" aria-label={`${r.rating} out of 5`}>
                        <Star className="size-4 fill-warning text-warning" aria-hidden="true" />
                        {r.rating}
                      </span>
                    </div>
                    <p className="text-sm leading-relaxed text-muted-foreground">{r.comment}</p>
                    <time dateTime={r.date} className="text-xs text-muted-foreground">
                      {new Date(r.date).toLocaleDateString('en-KE', { dateStyle: 'medium' })}
                    </time>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="No reviews yet" description="Reviews appear once enrolled students rate this tutor." />
            )}
          </section>
        </div>

        <aside className="flex flex-col gap-6 lg:w-80">
          <section aria-labelledby="quals-heading" className="flex flex-col gap-3 rounded-xl border bg-card p-5">
            <h2 id="quals-heading" className="flex items-center gap-2 font-semibold">
              <GraduationCap className="size-5 text-brand-teal" aria-hidden="true" />
              Qualifications
            </h2>
            <ul className="flex flex-col gap-2 text-sm text-muted-foreground">
              {tutor.qualifications.map((q) => (
                <li key={q} className="flex gap-2">
                  <BadgeCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
                  {q}
                </li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="levels-heading" className="flex flex-col gap-3 rounded-xl border bg-card p-5">
            <h2 id="levels-heading" className="font-semibold">Subjects & levels</h2>
            <ul className="flex flex-wrap gap-1.5">
              {[...tutor.subjects, ...tutor.levels].map((s) => (
                <li key={s} className="rounded-md bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground">
                  {s}
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </>
  )
}
