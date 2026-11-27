import {
  Award,
  BadgeCheck,
  BrainCircuit,
  CreditCard,
  FileCheck2,
  Search,
  ShieldCheck,
  Video,
} from 'lucide-react'
import { SectionHeading } from '@/components/site/section-heading'

const STEPS = [
  { icon: Search, title: 'Find your tutor', body: 'Search verified tutors by subject, level, price, rating and availability.' },
  { icon: CreditCard, title: 'Subscribe securely', body: 'Pay Nexus E-Learning via M-Pesa or card. Access opens only after the payment is verified.' },
  { icon: Video, title: 'Learn live and on demand', body: 'Join live classes, watch recorded lessons and study protected materials.' },
  { icon: Award, title: 'Get results and certificates', body: 'Sit examinations, download result slips and earn verifiable certificates.' },
]

const REASONS = [
  { icon: BadgeCheck, title: 'Verified educators', body: 'Identity, qualifications and safeguarding checks are reviewed by our team before any tutor can publish.' },
  { icon: ShieldCheck, title: 'Protected payments', body: 'All payments are collected centrally. Tutors are paid weekly under transparent, approved agreements.' },
  { icon: BrainCircuit, title: 'Supervised AI marking', body: 'AI assists with marking written answers, but tutors review and approve every grade before release.' },
  { icon: FileCheck2, title: 'Records that last', body: 'Results, progress and certificates stay in your record even after a subscription ends.' },
]

export function HowItWorks() {
  return (
    <section aria-labelledby="how-heading" className="scroll-mt-20" id="how-it-works">
      <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
        <SectionHeading
          id="how-heading"
          eyebrow="How it works"
          title="From search to certificate in four steps"
          align="center"
        />
        <ol className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s, i) => (
            <li key={s.title} className="flex flex-col gap-3 rounded-xl border bg-card p-6">
              <div className="flex items-center justify-between">
                <span className="flex size-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <s.icon className="size-5" aria-hidden="true" />
                </span>
                <span className="font-heading text-3xl font-bold text-border" aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
              </div>
              <h3 className="font-semibold">{s.title}</h3>
              <p className="text-sm leading-relaxed text-muted-foreground">{s.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

export function WhyChoose() {
  return (
    <section aria-labelledby="why-heading" className="border-y bg-secondary/60">
      <div className="mx-auto flex max-w-7xl flex-col gap-12 px-4 py-20 sm:px-6 lg:flex-row lg:px-8">
        <div className="lg:w-1/3">
          <SectionHeading
            id="why-heading"
            eyebrow="Why Nexus E-Learning"
            title="Built on trust, designed for results"
            description="A single connected platform for students, guardians and tutors — with security and academic integrity at its core."
          />
        </div>
        <ul className="grid flex-1 gap-6 sm:grid-cols-2">
          {REASONS.map((r) => (
            <li key={r.title} className="flex gap-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-card text-brand-teal shadow-xs">
                <r.icon className="size-5" aria-hidden="true" />
              </span>
              <div className="flex flex-col gap-1">
                <h3 className="font-semibold">{r.title}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">{r.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
