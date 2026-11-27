import type { Metadata } from 'next'
import { Mail, MapPin } from 'lucide-react'
import { PageHeader } from '@/components/site/page-header'

export const metadata: Metadata = {
  title: 'About Us',
  description: 'Learn about Nexus E-Learning, our mission, policies and how to contact us.',
}

const VALUES = [
  { title: 'Trust', body: 'Every tutor is verified. Every payment is verified. Every grade is reviewed by a human.' },
  { title: 'Academic excellence', body: 'Structured courses, rubric-based assessment and records that follow learners for life.' },
  { title: 'Accessibility', body: 'Mobile-first design, M-Pesa payments and clear interfaces for every learner and guardian.' },
]

export default function AboutPage() {
  return (
    <>
      <PageHeader
        title="About Nexus E-Learning"
        description="We connect students with qualified, verified educators through one secure platform for learning, assessment and recognition."
      />
      <div className="mx-auto flex max-w-4xl flex-col gap-14 px-4 py-14 sm:px-6 lg:px-8">
        <section aria-labelledby="mission-heading" className="flex flex-col gap-4">
          <h2 id="mission-heading" className="text-2xl font-bold">Our mission</h2>
          <p className="leading-relaxed text-muted-foreground">
            Nexus E-Learning is a multi-tutor education marketplace. Independent teachers and educational
            institutions offer courses, run live classes and conduct examinations, while we handle payments,
            verification, records and certificates centrally — so students can learn with confidence and tutors
            can focus on teaching.
          </p>
          <ul className="grid gap-4 sm:grid-cols-3">
            {VALUES.map((v) => (
              <li key={v.title} className="flex flex-col gap-2 rounded-xl border bg-card p-5">
                <h3 className="font-semibold">{v.title}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">{v.body}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="policies" aria-labelledby="policies-heading" className="flex scroll-mt-24 flex-col gap-4">
          <h2 id="policies-heading" className="text-2xl font-bold">Terms & privacy</h2>
          <div className="flex flex-col gap-3 leading-relaxed text-muted-foreground">
            <p>
              All student payments are made to Nexus E-Learning. Tutors are paid under individually approved
              revenue-sharing agreements on a weekly schedule. Tutors may not solicit direct payments from students.
            </p>
            <p>
              We process personal data in line with the Kenya Data Protection Act, 2019. Identity documents are
              stored privately and never appear on public profiles. Information about minors is collected only with
              guardian consent and is restricted to the people who need it.
            </p>
            <p className="text-sm">
              Full terms of service and privacy policy will be published before launch.
            </p>
          </div>
        </section>

        <section id="contact" aria-labelledby="contact-heading" className="flex scroll-mt-24 flex-col gap-4">
          <h2 id="contact-heading" className="text-2xl font-bold">Contact us</h2>
          <ul className="flex flex-col gap-3 sm:flex-row sm:gap-8">
            <li className="flex items-center gap-2">
              <Mail className="size-5 text-brand-teal" aria-hidden="true" />
              <a href="mailto:support@nexus-elearning.example" className="font-medium hover:underline">
                support@nexus-elearning.example
              </a>
            </li>
            <li className="flex items-center gap-2">
              <MapPin className="size-5 text-brand-teal" aria-hidden="true" />
              <span>Nairobi, Kenya</span>
            </li>
          </ul>
        </section>
      </div>
    </>
  )
}
