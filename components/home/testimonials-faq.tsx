import Link from 'next/link'
import { ChevronDown, Quote } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { SectionHeading } from '@/components/site/section-heading'
import { getStore } from '@/lib/server/store'

const FAQS = [
  {
    q: 'Who do I pay when I subscribe to a course?',
    a: 'You pay Nexus E-Learning directly through our secure payment provider. Tutors never collect payments from students. Your enrollment is created only after the payment has been verified on our servers.',
  },
  {
    q: 'How are tutors verified?',
    a: 'Applicants submit identity documents, academic certificates and, where relevant, TSC registration and a Certificate of Good Conduct. Our administrators review every application before approval.',
  },
  {
    q: 'What happens when my subscription expires?',
    a: 'Access to protected course content pauses, but your results, progress history and earned certificates remain in your record permanently.',
  },
  {
    q: 'Is AI used to mark my examinations?',
    a: 'Multiple-choice questions are marked automatically. For written answers, AI suggests a mark against the rubric, but your tutor reviews and approves every grade before it is released.',
  },
  {
    q: 'How do tutors get paid?',
    a: 'Each tutor signs an approved revenue-sharing agreement. Earnings are calculated per verified payment and paid out on a weekly schedule.',
  },
]

export function Testimonials() {
  const store = getStore()
  const verifiedReviews = store.tutorReviews
    .filter((r) => !r.isHidden && r.rating >= 4)
    .slice(0, 3)

  if (!verifiedReviews.length) {
    return null
  }

  return (
    <section aria-labelledby="testimonials-heading" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
      <SectionHeading id="testimonials-heading" eyebrow="Testimonials" title="Trusted by learners and educators" align="center" />
      <ul className="mt-12 grid gap-6 md:grid-cols-3">
        {verifiedReviews.map((review) => {
          const course = store.courses.find((c) => c.id === review.courseId)
          return (
            <li key={review.id}>
              <figure className="flex h-full flex-col gap-4 rounded-xl border bg-card p-6">
                <Quote className="size-6 text-brand-teal" aria-hidden="true" />
                <blockquote className="flex-1 leading-relaxed">{review.comment}</blockquote>
                <figcaption className="flex flex-col">
                  <span className="font-semibold">{review.studentName}</span>
                  <span className="text-sm text-muted-foreground">
                    {course ? `Verified learner · ${course.title}` : 'Verified learner'}
                  </span>
                </figcaption>
              </figure>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export function Faq() {
  return (
    <section aria-labelledby="faq-heading" className="border-t bg-card">
      <div className="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-20 sm:px-6 lg:flex-row lg:px-8">
        <div className="flex flex-col gap-6 lg:w-1/3">
          <SectionHeading id="faq-heading" eyebrow="FAQ" title="Frequently asked questions" />
          <Link href="/about#contact" className={buttonVariants({ variant: 'outline', size: 'lg', className: 'w-fit' })}>
            Still have questions? Contact us
          </Link>
        </div>
        <div className="flex flex-1 flex-col divide-y rounded-xl border">
          {FAQS.map((f) => (
            <details key={f.q} className="group px-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 font-medium [&::-webkit-details-marker]:hidden">
                {f.q}
                <ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <p className="pb-5 text-sm leading-relaxed text-muted-foreground">{f.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  )
}

export function TutorCta() {
  return (
    <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
      <div className="flex flex-col items-start justify-between gap-6 rounded-2xl bg-primary p-8 text-primary-foreground sm:p-12 lg:flex-row lg:items-center">
        <div className="flex max-w-2xl flex-col gap-3">
          <h2 className="text-3xl font-bold">Share your expertise with thousands of learners</h2>
          <p className="leading-relaxed text-primary-foreground/80">
            Apply to teach on Nexus E-Learning. We handle payments, scheduling, assessments and
            certificates so you can focus on teaching.
          </p>
        </div>
        <Link
          href="/become-a-tutor"
          className={buttonVariants({ variant: 'secondary', size: 'lg', className: 'h-11 px-6 text-base' })}
        >
          Apply to become a tutor
        </Link>
      </div>
    </section>
  )
}
