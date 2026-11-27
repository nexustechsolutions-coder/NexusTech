'use client'

import { useState } from 'react'
import { Award, CheckCircle2, Search, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/site/page-header'

type VerifyResult = {
  valid: boolean
  certificate?: {
    certificateNumber: string
    verificationCode: string
    studentInitialsOrName: string
    courseTitle: string
    tutorName: string
    kind: string
    issuedAt: string
    isRevoked: boolean
  }
}

export default function VerifyCertificatePage() {
  const [code, setCode] = useState('')
  const [result, setResult] = useState<VerifyResult | null>(null)
  const [loading, setLoading] = useState(false)

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault()
    if (!code.trim()) return
    setLoading(true)
    try {
      const res = await fetch(`/api/certificates/verify?code=${encodeURIComponent(code.trim())}`)
      const data = (await res.json()) as VerifyResult
      setResult(data)
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <PageHeader
        title="Verify a Certificate"
        description="Enter a Nexus E-Learning certificate number or verification code to confirm authenticity without exposing private student records."
      />
      <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-14 sm:px-6 lg:px-8">
        <form onSubmit={handleVerify} className="flex flex-col gap-3 rounded-xl border bg-card p-6 sm:flex-row sm:items-end">
          <div className="flex flex-1 flex-col gap-1.5">
            <label htmlFor="cert-code" className="text-sm font-medium">
              Certificate number or verification code
            </label>
            <input
              id="cert-code"
              type="text"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="e.g. VRF-XXXX-XXXX or NXL-CERT-2026-XXXXX"
              className="h-10 rounded-lg border border-input bg-background px-3 font-mono text-sm"
            />
          </div>
          <Button type="submit" size="lg" className="h-10 px-5" disabled={loading}>
            <Search className="size-4" aria-hidden="true" />
            {loading ? 'Checking...' : 'Verify'}
          </Button>
        </form>

        {result && (
          <div className="rounded-xl border bg-card p-6 shadow-xs">
            {result.certificate ? (
              <div className="flex flex-col gap-4">
                <div className="flex items-center gap-2 font-semibold">
                  {result.valid ? (
                    <>
                      <CheckCircle2 className="size-5 text-success" aria-hidden="true" />
                      <span className="text-success">Valid Nexus E-Learning Certificate</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="size-5 text-destructive" aria-hidden="true" />
                      <span className="text-destructive">Certificate Revoked</span>
                    </>
                  )}
                </div>
                <dl className="grid gap-3 border-t pt-4 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-muted-foreground">Recipient</dt>
                    <dd className="font-medium">{result.certificate.studentInitialsOrName}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Course</dt>
                    <dd className="font-medium">{result.certificate.courseTitle}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Issuing Tutor</dt>
                    <dd className="font-medium">{result.certificate.tutorName}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Issued Date</dt>
                    <dd className="font-medium tabular-nums">
                      {new Date(result.certificate.issuedAt).toLocaleDateString('en-KE', { dateStyle: 'medium' })}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Certificate Number</dt>
                    <dd className="font-mono text-xs">{result.certificate.certificateNumber}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Verification Code</dt>
                    <dd className="font-mono text-xs">{result.certificate.verificationCode}</dd>
                  </div>
                </dl>
              </div>
            ) : (
              <div className="flex items-center gap-3 text-sm text-muted-foreground">
                <Award className="size-5 shrink-0" aria-hidden="true" />
                No certificate matched that verification code. Check the code printed on the certificate and try again.
              </div>
            )}
          </div>
        )}
      </div>
    </>
  )
}
