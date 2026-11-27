import type { Metadata } from 'next'
import { PageHeader } from '@/components/site/page-header'

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description: 'How Nexus E-Learning protects personal data, verification documents, and minor learner records.',
}

export default function PrivacyPage() {
  return (
    <>
      <PageHeader
        title="Privacy Policy"
        description="Committed to the Kenya Data Protection Act, 2019 and strict safeguarding of learner and educator records."
      />
      <div className="mx-auto flex max-w-3xl flex-col gap-8 px-4 py-14 text-sm leading-relaxed text-muted-foreground sm:px-6 lg:px-8">
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold text-foreground">1. Private Verification Documents</h2>
          <p>
            National IDs, passports, academic transcripts, and Certificates of Good Conduct submitted during tutor verification are stored in private, access-controlled storage buckets. They are accessible only to the applicant and authorized verification administrators via short-lived signed URLs and never appear on public profiles.
          </p>
        </section>
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold text-foreground">2. Safeguarding Minors</h2>
          <p>
            Learners under 18 require verified parent or guardian consent during registration. Guardian contact details are restricted to safeguarding, billing, and academic progress notifications.
          </p>
        </section>
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold text-foreground">3. Certificate Verification Privacy</h2>
          <p>
            Public certificate verification confirms only the certificate validity, course title, issuing tutor, and issue date without exposing private phone numbers, addresses, or assessment transcripts.
          </p>
        </section>
      </div>
    </>
  )
}
