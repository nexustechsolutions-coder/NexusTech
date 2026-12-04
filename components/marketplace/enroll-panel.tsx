'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { AlertCircle, CheckCircle2, CreditCard, ShieldCheck, Smartphone } from 'lucide-react'
import { useFirebase } from '@/components/firebase/firebase-provider'
import { Button, buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

type Plan = { id: string; label: string; durationDays: number; priceKes: number; priceLabel: string }

export function EnrollPanel({
  courseId,
  courseTitle,
  plans,
  isAuthenticated,
  alreadyEnrolled,
  providerConfigured,
  providerLabel,
}: {
  courseId: string
  courseTitle: string
  plans: Plan[]
  isAuthenticated: boolean
  alreadyEnrolled: boolean
  providerConfigured: boolean
  providerLabel: string
}) {
  const router = useRouter()
  const { scheduleSyncToFirestore, syncNowToFirestore } = useFirebase()
  const [selectedPlanId, setSelectedPlanId] = useState(plans[0]?.id || '')
  const [channel, setChannel] = useState<'mpesa' | 'card'>('mpesa')
  const [phone, setPhone] = useState('')
  const [pendingTx, setPendingTx] = useState<{
    id: string
    providerReference: string
    mode: 'live' | 'dev_sandbox'
    instructions: string
  } | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  if (alreadyEnrolled) {
    return (
      <div className="flex flex-col gap-4 rounded-xl border bg-card p-6 shadow-sm">
        <div className="flex items-center gap-2 font-semibold text-success">
          <CheckCircle2 className="size-5" aria-hidden="true" />
          Active Subscription
        </div>
        <p className="text-sm text-muted-foreground">
          You are currently enrolled in <span className="font-medium text-foreground">{courseTitle}</span>.
        </p>
        <Link href={`/student/courses/${courseId}`} className={buttonVariants({ size: 'lg', className: 'h-11 text-base' })}>
          Open Course Classroom
        </Link>
      </div>
    )
  }

  async function handleInitiate() {
    setError('')
    setLoading(true)
    try {
      const idempotencyKey = `idem-${courseId}-${selectedPlanId}-${Date.now()}`
      const res = await fetch('/api/payments/initiate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          courseId,
          planId: selectedPlanId,
          idempotencyKey,
          channel,
          phone,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || 'Could not initiate payment.')
        return
      }
      setPendingTx({
        id: data.transaction.id,
        providerReference: data.transaction.providerReference,
        mode: data.mode,
        instructions: data.instructions,
      })
      scheduleSyncToFirestore()
    } catch {
      setError('Network error initiating checkout.')
    } finally {
      setLoading(false)
    }
  }

  async function handleVerifySandbox() {
    if (!pendingTx) return
    setError('')
    setLoading(true)
    try {
      const res = await fetch('/api/payments/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentId: pendingTx.id,
          providerReference: pendingTx.providerReference,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || 'Verification failed.')
        return
      }
      await syncNowToFirestore().catch(() => {})
      router.push(`/student/courses/${courseId}`)
      router.refresh()
    } catch {
      setError('Network error verifying payment.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex flex-col gap-5 rounded-xl border bg-card p-6 shadow-sm">
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 font-semibold">Choose a subscription plan</legend>
        {plans.map((p) => (
          <label
            key={p.id}
            className={cn(
              'flex cursor-pointer items-center justify-between gap-3 rounded-lg border p-4 transition-colors has-focus-visible:ring-3 has-focus-visible:ring-ring/50',
              selectedPlanId === p.id ? 'border-brand-royal bg-secondary' : 'hover:bg-muted',
            )}
          >
            <span className="flex items-center gap-3">
              <input
                type="radio"
                name="plan"
                value={p.id}
                checked={selectedPlanId === p.id}
                onChange={() => setSelectedPlanId(p.id)}
                className="size-4 accent-[var(--brand-royal)]"
              />
              <span className="flex flex-col">
                <span className="font-medium">{p.label}</span>
                <span className="text-xs text-muted-foreground">{p.durationDays} days of access</span>
              </span>
            </span>
            <span className="font-semibold tabular-nums">{p.priceLabel}</span>
          </label>
        ))}
      </fieldset>

      {isAuthenticated ? (
        <>
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-muted-foreground">Payment method</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setChannel('mpesa')}
                className={cn(
                  'flex h-10 items-center justify-center gap-2 rounded-lg border text-sm font-medium',
                  channel === 'mpesa' ? 'border-brand-royal bg-secondary text-foreground' : 'text-muted-foreground hover:bg-muted',
                )}
              >
                <Smartphone className="size-4" aria-hidden="true" />
                M-Pesa
              </button>
              <button
                type="button"
                onClick={() => setChannel('card')}
                className={cn(
                  'flex h-10 items-center justify-center gap-2 rounded-lg border text-sm font-medium',
                  channel === 'card' ? 'border-brand-royal bg-secondary text-foreground' : 'text-muted-foreground hover:bg-muted',
                )}
              >
                <CreditCard className="size-4" aria-hidden="true" />
                Card
              </button>
            </div>
            {channel === 'mpesa' && (
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="M-Pesa phone e.g. +254712345678"
                className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
              />
            )}
          </div>

          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-lg bg-destructive/10 p-3 text-xs text-destructive">
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {!pendingTx ? (
            <Button size="lg" className="h-11 text-base" disabled={loading} onClick={handleInitiate}>
              {loading ? 'Preparing checkout...' : 'Proceed to centralized payment'}
            </Button>
          ) : (
            <div className="flex flex-col gap-3 rounded-xl border bg-muted/50 p-4">
              <p className="text-xs font-semibold">
                Reference: <span className="font-mono">{pendingTx.providerReference}</span>
              </p>
              <p className="text-xs leading-relaxed text-muted-foreground">{pendingTx.instructions}</p>
              {pendingTx.mode === 'dev_sandbox' && (
                <Button size="lg" className="h-10" disabled={loading} onClick={handleVerifySandbox}>
                  {loading ? 'Verifying...' : 'Confirm Sandbox Payment & Enroll'}
                </Button>
              )}
            </div>
          )}
        </>
      ) : (
        <Link
          href={`/login?next=${encodeURIComponent(`/courses/${courseId}`)}`}
          className={buttonVariants({ size: 'lg', className: 'h-11 text-base' })}
        >
          Sign in to enroll
        </Link>
      )}

      <p className="flex gap-2 text-xs leading-relaxed text-muted-foreground">
        <ShieldCheck className="size-4 shrink-0 text-success" aria-hidden="true" />
        You pay Nexus E-Learning centrally, never the tutor directly. Access activates only after server-verified payment.
      </p>
      <p className="text-[11px] text-muted-foreground">
        Gateway: {providerConfigured ? providerLabel : providerLabel}
      </p>
    </div>
  )
}
