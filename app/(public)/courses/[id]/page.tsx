import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { BadgeCheck, CalendarClock, CheckCircle2, ClipboardCheck, Lock, PlayCircle, Users } from 'lucide-react'
import { EnrollPanel } from '@/components/marketplace/enroll-panel'
import { formatKes, getCourse, getCoursePlansRaw, getTutor } from '@/lib/catalog'
import { getConfiguredPaymentProvider } from '@/lib/integrations/payments'
import { getAuthenticatedUser, hasActiveEnrollment } from '@/lib/server/domain'

type Props = { params: Promise<{ id: string }> }

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const course = getCourse((await params).id)
  return course ? { title: course.title, description: course.summary } : { title: 'Course not found' }
}

export default async function CoursePage({ params }: Props) {
  const { id } = await params
  const course = getCourse(id)
  if (!course) notFound()

  const tutor = getTutor(course.tutorId)
  const rawPlans = getCoursePlansRaw(course.id)
  const user = await getAuthenticatedUser()
  const alreadyEnrolled = user ? hasActiveEnrollment(user.id, course.id) : false
  const provider = getConfiguredPaymentProvider()

  return (
    <>
      <div className="border-b bg-brand-navy text-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-12 sm:px-6 lg:px-8">
          <p className="text-sm font-medium text-brand-teal">
            {course.subject} · {course.level}
          </p>
          <h1 className="max-w-3xl text-3xl font-bold sm:text-4xl">{course.title}</h1>
          <p className="max-w-2xl leading-relaxed text-white/80">{course.summary}</p>
          <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-white/80">
            {tutor && (
              <li>
                <Link href={`/tutors/${tutor.id}`} className="flex items-center gap-1 font-medium text-white hover:underline">
                  {tutor.name}
                  <BadgeCheck className="size-4 text-brand-teal" aria-label="Verified tutor" />
                </Link>
              </li>
            )}
            <li className="flex items-center gap-1">
              <Users className="size-4" aria-hidden="true" />
              {course.enrolledCount} enrolled{course.maxEnrollment ? ` of ${course.maxEnrollment}` : ''}
            </li>
            <li className="flex items-center gap-1">
              <CalendarClock className="size-4" aria-hidden="true" />
              {course.liveClassesPerWeek} live classes per week
            </li>
          </ul>
        </div>
      </div>

      <div className="mx-auto flex max-w-7xl flex-col-reverse gap-10 px-4 py-10 sm:px-6 lg:flex-row lg:px-8">
        <div className="flex flex-1 flex-col gap-10">
          <section aria-labelledby="objectives-heading" className="flex flex-col gap-4">
            <h2 id="objectives-heading" className="text-xl font-semibold">What you will learn</h2>
            <ul className="grid gap-3 sm:grid-cols-2">
              {course.objectives.map((o) => (
                <li key={o} className="flex gap-2 text-sm">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
                  {o}
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="outline-heading" className="flex flex-col gap-4">
            <h2 id="outline-heading" className="text-xl font-semibold">Course outline</h2>
            <ol className="flex flex-col divide-y rounded-xl border bg-card">
              {course.modules.map((m, i) => (
                <li key={m.title} className="flex flex-col gap-2 p-5">
                  <h3 className="font-semibold">
                    <span className="text-muted-foreground">Module {i + 1}: </span>
                    {m.title}
                  </h3>
                  <ul className="flex flex-col gap-1.5">
                    {m.lessons.map((l, li) => (
                      <li key={l} className="flex items-center gap-2 text-sm text-muted-foreground">
                        {li === 0 && i === 0 ? (
                          <PlayCircle className="size-3.5 text-brand-royal" aria-label="Preview available" />
                        ) : (
                          <Lock className="size-3.5" aria-label="Enrolled students only" />
                        )}
                        {l}
                        {li === 0 && i === 0 && (
                          <span className="text-xs font-medium text-brand-royal">· Free preview</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          </section>

          <section aria-labelledby="assessment-heading" className="flex gap-3 rounded-xl border bg-secondary/60 p-5">
            <ClipboardCheck className="size-5 shrink-0 text-brand-royal" aria-hidden="true" />
            <div className="flex flex-col gap-1">
              <h2 id="assessment-heading" className="font-semibold">Assessment approach</h2>
              <p className="text-sm leading-relaxed text-muted-foreground">{course.assessmentApproach}</p>
            </div>
          </section>
        </div>

        <aside className="lg:w-96">
          <div className="lg:sticky lg:top-24">
            <EnrollPanel
              courseId={course.id}
              courseTitle={course.title}
              plans={rawPlans.map((p) => ({
                id: p.id,
                label: p.label,
                durationDays: p.durationDays,
                priceKes: p.priceKes,
                priceLabel: formatKes(p.priceKes),
              }))}
              isAuthenticated={Boolean(user)}
              alreadyEnrolled={alreadyEnrolled}
              providerConfigured={provider.configured}
              providerLabel={provider.label}
            />
          </div>
        </aside>
      </div>
    </>
  )
}
