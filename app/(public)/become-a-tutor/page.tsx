import type { Metadata } from 'next'
import Link from 'next/link'
import { FileText, Handshake, IdCard, ShieldCheck, Wallet } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { PageHeader } from '@/components/site/page-header'
import { getAuthenticatedUser } from '@/lib/server/domain'

export const metadata: Metadata = {
  title: 'Become a Tutor',
  description: 'Apply to teach on Nexus E-Learning. Learn about verification requirements, revenue sharing and weekly payouts.',
}
export const dynamic = 'force-dynamic'

const REQUIREMENTS = [
  {
    icon: IdCard,
    title: 'Identity information',
    items: ['Full legal name, phone and email', 'Residential address', 'National ID or passport', 'Profile photograph'],
  },
  {
    icon: FileText,
    title: 'Qualifications',
    items: ['Academic certificates and transcripts', 'CV and teaching experience', 'Professional references', 'TSC registration where applicable'],
  },
  {
    icon: ShieldCheck,
    title: 'Safeguarding',
    items: ['Certificate of Good Conduct where you teach minors', 'Agreement to the tutor code of conduct'],
  },
]

const WORKFLOW = ['Draft', 'Submitted', 'Under review', 'Additional info (if needed)', 'Approved']

export default async function BecomeTutorPage() {
  const user = await getAuthenticatedUser()
  const ctaHref = user
    ? user.roles.includes('tutor')
      ? '/tutor/dashboard'
      : '/tutor/application'
    : '/register/tutor'
  const ctaText = user
    ? user.roles.includes('tutor')
      ? 'Open Tutor Portal'
      : 'Continue Tutor Application'
    : 'Create tutor account'

  return (
    <>
      <PageHeader
        title="Teach on Nexus E-Learning"
        description="Reach motivated learners while we handle payments, scheduling, assessments and certificates. Requirements depend on the type of teaching you offer."
      />
      <div className="mx-auto flex max-w-7xl flex-col gap-14 px-4 py-14 sm:px-6 lg:px-8">
        <section aria-labelledby="req-heading" className="flex flex-col gap-6">
          <h2 id="req-heading" className="text-2xl font-bold">What you will need</h2>
          <ul className="grid gap-6 md:grid-cols-3">
            {REQUIREMENTS.map((r) => (
              <li key={r.title} className="flex flex-col gap-3 rounded-xl border bg-card p-6">
                <span className="flex size-10 items-center justify-center rounded-lg bg-secondary text-brand-royal">
                  <r.icon className="size-5" aria-hidden="true" />
                </span>
                <h3 className="font-semibold">{r.title}</h3>
                <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm text-muted-foreground">
                  {r.items.map((i) => (
                    <li key={i}>{i}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">
            Documents are stored in private, access-controlled storage and are never shown on your public profile.
          </p>
        </section>

        <section aria-labelledby="flow-heading" className="flex flex-col gap-6">
          <h2 id="flow-heading" className="text-2xl font-bold">Application process</h2>
          <ol className="flex flex-col gap-3 md:flex-row">
            {WORKFLOW.map((step, i) => (
              <li key={step} className="flex flex-1 items-center gap-3 rounded-xl border bg-card p-4">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                  {i + 1}
                </span>
                <span className="text-sm font-medium">{step}</span>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="money-heading" className="grid gap-6 md:grid-cols-2">
          <div className="flex flex-col gap-3 rounded-xl border bg-card p-6">
            <Handshake className="size-6 text-brand-teal" aria-hidden="true" />
            <h2 id="money-heading" className="text-xl font-semibold">Transparent revenue sharing</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              During onboarding our team agrees a revenue-sharing percentage with you (for example 75% tutor, 25%
              platform). You review and accept a versioned agreement before publishing paid courses, and every
              transaction records the agreement that applied to it.
            </p>
          </div>
          <div className="flex flex-col gap-3 rounded-xl border bg-card p-6">
            <Wallet className="size-6 text-brand-teal" aria-hidden="true" />
            <h2 className="text-xl font-semibold">Weekly payouts</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Students pay Nexus E-Learning centrally. Your earnings move from pending to available, and approved
              balances are paid weekly with a full transaction history in your dashboard.
            </p>
          </div>
        </section>

        <div className="flex flex-col items-start gap-4 rounded-2xl bg-primary p-8 text-primary-foreground sm:flex-row sm:items-center sm:justify-between">
          <p className="text-lg font-semibold">
            {user
              ? 'Your account is active. Open your verification form to complete and submit your credentials.'
              : 'Ready to apply? Sign in with Google or create an account to start your application.'}
          </p>
          <Link href={ctaHref} className={buttonVariants({ variant: 'secondary', size: 'lg', className: 'h-11 px-6' })}>
            {ctaText}
          </Link>
        </div>
      </div>
    </>
  )
}
