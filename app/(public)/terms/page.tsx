import type { Metadata } from 'next'
import { PageHeader } from '@/components/site/page-header'

export const metadata: Metadata = {
  title: 'Terms of Service',
  description: 'Platform terms governing student subscriptions, tutor revenue sharing, assessments and safeguarding.',
}

export default function TermsPage() {
  return (
    <>
      <PageHeader
        title="Terms of Service"
        description="Rules governing centralized payments, tutor revenue sharing, academic integrity and safeguarding on Nexus E-Learning."
      />
      <div className="mx-auto flex max-w-3xl flex-col gap-8 px-4 py-14 text-sm leading-relaxed text-muted-foreground sm:px-6 lg:px-8">
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold text-foreground">1. Centralized Marketplace Payments</h2>
          <p>
            All student course subscriptions are paid exclusively to Nexus E-Learning through authorized payment providers (IntaSend / Paystack for M-Pesa and Cards). Tutors may not solicit or accept direct off-platform payments from learners. Access activates strictly upon server-side payment verification.
          </p>
        </section>
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold text-foreground">2. Tutor Verification & Commission Agreements</h2>
          <p>
            Independent educators must complete identity, qualification, and safeguarding verification before publishing courses. Each tutor explicitly accepts a versioned revenue-sharing agreement specifying platform commission and tutor share prior to publishing paid courses. Every financial transaction stores an immutable snapshot of the active agreement.
          </p>
        </section>
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold text-foreground">3. Subscriptions, Expiry & Academic Records</h2>
          <p>
            Subscriptions grant access to live classes, recordings, and protected learning materials for the purchased duration. When a subscription expires, access to protected course resources is restricted, while historical grades, result slips, and earned certificates remain permanently preserved.
          </p>
        </section>
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold text-foreground">4. Academic Integrity & AI Supervision</h2>
          <p>
            Examinations use server-side timing and attempt limits. Where AI-assisted question generation or prose marking is used, human tutors must review, approve, and supervise marks before results are published.
          </p>
        </section>
      </div>
    </>
  )
}
