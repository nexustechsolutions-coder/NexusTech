import Link from 'next/link'
import { redirect } from 'next/navigation'
import { PrintButton, VerificationQrSvg } from '@/components/portal/shared-modals'
import { formatDateShort } from '@/lib/format'
import { getAuthenticatedUser, getUserIdsSet } from '@/lib/server/domain'
import { getStore } from '@/lib/server/store'

export default async function StudentCertificatesPage() {
  const user = await getAuthenticatedUser()
  if (!user) redirect('/login')

  const store = getStore()
  const userIds = getUserIdsSet(user)
  const certs = store.certificates.filter((c) => userIds.has(c.studentId))

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Certificates</h1>
          <p className="text-sm text-muted-foreground">
            Verifiable academic certificates issued by Nexus E-Learning.
          </p>
        </div>
        <PrintButton label="Print / Download Certificate" />
      </div>

      <div className="flex flex-col gap-6">
        {certs.map((cert) => (
          <article
            key={cert.id}
            className="flex flex-col justify-between gap-6 rounded-2xl border-2 border-brand-navy/20 bg-card p-8 shadow-sm sm:flex-row sm:items-center"
          >
            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold tracking-widest text-brand-royal uppercase">
                Nexus E-Learning · Official Certificate
              </p>
              <h2 className="text-2xl font-bold">{cert.courseTitle}</h2>
              <p className="text-sm text-muted-foreground">
                Awarded to <span className="font-semibold text-foreground">{cert.studentName}</span> · Instructed by {cert.tutorName}
              </p>
              <div className="mt-2 flex flex-wrap gap-4 text-xs text-muted-foreground">
                <span>Certificate No: <span className="font-mono font-medium text-foreground">{cert.certificateNumber}</span></span>
                <span>Verification Code: <span className="font-mono font-medium text-foreground">{cert.verificationCode}</span></span>
                <span>Issued: {formatDateShort(cert.issuedAt)}</span>
              </div>
              <div className="mt-2">
                {cert.isRevoked ? (
                  <span className="text-xs font-semibold text-destructive">Revoked</span>
                ) : (
                  <Link
                    href={`/verify-certificate?code=${encodeURIComponent(cert.verificationCode)}`}
                    className="text-xs font-medium text-brand-royal hover:underline"
                  >
                    Open Public Verification Record
                  </Link>
                )}
              </div>
            </div>
            <div className="flex flex-col items-center gap-2">
              <VerificationQrSvg code={cert.verificationCode} />
              <span className="font-mono text-[10px] text-muted-foreground">{cert.verificationCode}</span>
            </div>
          </article>
        ))}
        {!certs.length && (
          <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
            Complete a course or pass a verified assessment to earn your first certificate.
          </div>
        )}
      </div>
    </div>
  )
}
