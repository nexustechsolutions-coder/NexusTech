'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { AlertCircle, CheckCircle2, KeyRound, LogIn, Shield } from 'lucide-react'
import { useFirebase } from '@/components/firebase/firebase-provider'
import { Button } from '@/components/ui/button'

export function LoginForm({
  adminClaimed,
  canClaimAdmin = !adminClaimed,
  nextUrl,
}: {
  adminClaimed: boolean
  canClaimAdmin?: boolean
  nextUrl?: string
}) {
  const router = useRouter()
  const { signInWithGoogle } = useFirebase()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const [showAdminClaim, setShowAdminClaim] = useState(false)
  const [isClaimed, setIsClaimed] = useState(adminClaimed)
  const [claimPassword, setClaimPassword] = useState('')
  const [claimLoading, setClaimLoading] = useState(false)

  function formatGoogleAuthError(err: unknown, fallback: string): string {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : ''
    const message = err instanceof Error ? err.message : fallback
    if (code === 'auth/unauthorized-domain' || message.includes('auth/unauthorized-domain')) {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain'
      return `Google sign-in is blocked because "${host}" is not yet in Firebase Authorized Domains. Add "${host}" in Firebase Console -> Authentication -> Settings -> Authorized domains, then try again.`
    }
    return message || fallback
  }

  function routeAfterAuth(role: string) {
    if (nextUrl && nextUrl.startsWith('/')) {
      router.push(nextUrl)
      router.refresh()
      return
    }
    if (role === 'admin') router.push('/admin/dashboard')
    else if (role === 'tutor') router.push('/tutor/dashboard')
    else router.push('/student/dashboard')
    router.refresh()
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || 'Sign in failed.')
        return
      }
      const verifyRes = await fetch('/api/auth/login', { cache: 'no-store' })
      const verifyData = await verifyRes.json().catch(() => ({}))
      if (!verifyData?.user) {
        setError(
          'Credentials matched, but your session cookie could not be verified across server instances. Set SESSION_SECRET in your Vercel Environment Variables, or sign in with Google.',
        )
        return
      }
      routeAfterAuth(data.user.activeRole)
    } catch {
      setError('Network error while signing in.')
    } finally {
      setLoading(false)
    }
  }

  async function handleGoogleLogin() {
    setError('')
    setLoading(true)
    try {
      const { user } = await signInWithGoogle()
      routeAfterAuth(user.activeRole)
    } catch (err) {
      setError(formatGoogleAuthError(err, 'Google sign in failed.'))
    } finally {
      setLoading(false)
    }
  }

  async function handleClaimAdmin(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setClaimLoading(true)
    try {
      const res = await fetch('/api/auth/claim-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: claimPassword }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (typeof data.error === 'string' && data.error.toLowerCase().includes('already been claimed')) {
          setIsClaimed(true)
          setShowAdminClaim(false)
          setEmail('nexustech8601@gmail.com')
        }
        setError(data.error || 'Unable to claim administrator account.')
        return
      }
      setIsClaimed(true)
      setShowAdminClaim(false)
      setEmail('nexustech8601@gmail.com')
      const verifyRes = await fetch('/api/auth/login', { cache: 'no-store' })
      const verifyData = await verifyRes.json().catch(() => ({}))
      if (!verifyData?.user) {
        setError(
          'Admin password was saved, but the session cookie could not be verified across server instances. Set SESSION_SECRET and ADMIN_BOOTSTRAP_PASSWORD in Vercel Environment Variables, or sign in with Google (nexustech8601@gmail.com).',
        )
        return
      }
      routeAfterAuth('admin')
    } catch {
      setError('Network error.')
    } finally {
      setClaimLoading(false)
    }
  }

  return (
    <div className="flex flex-col gap-6 rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
      <div className="flex flex-col gap-1.5 text-center">
        <h1 className="text-2xl font-bold">Welcome back</h1>
        <p className="text-sm text-muted-foreground">Sign in to continue learning or teaching on Nexus E-Learning.</p>
      </div>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <Button
        type="button"
        size="lg"
        className="h-10 gap-2"
        disabled={loading}
        onClick={handleGoogleLogin}
      >
        <LogIn className="size-4" aria-hidden="true" />
        Continue with Google
      </Button>

      <div className="relative flex items-center py-0.5">
        <div className="grow border-t" />
        <span className="mx-3 shrink-0 text-xs text-muted-foreground">or sign in with email</span>
        <div className="grow border-t" />
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="login-email" className="text-sm font-medium">
            Email
          </label>
          <input
            id="login-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="login-password" className="text-sm font-medium">
              Password
            </label>
            <Link href="/forgot-password" className="text-xs font-medium text-brand-royal hover:underline">
              Forgot password?
            </Link>
          </div>
          <input
            id="login-password"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          />
        </div>

        <Button type="submit" variant="outline" size="lg" className="h-10" disabled={loading}>
          {loading ? 'Signing in...' : 'Sign in with password'}
        </Button>
      </form>

      {!isClaimed && canClaimAdmin && (
        <div className="rounded-xl border bg-muted/50 p-3">
          {!showAdminClaim ? (
            <button
              type="button"
              onClick={() => setShowAdminClaim(true)}
              className="flex w-full items-center justify-center gap-2 text-xs font-medium text-brand-royal hover:underline"
            >
              <Shield className="size-3.5" aria-hidden="true" />
              First-run setup: Claim Administrator Account
            </button>
          ) : (
            <form onSubmit={handleClaimAdmin} className="flex flex-col gap-2.5">
              <p className="text-xs text-muted-foreground">
                Set the initial password for <span className="font-mono font-medium">nexustech8601@gmail.com</span>. This one-time setup locks immediately after claiming.
              </p>
              <input
                type="password"
                required
                minLength={8}
                value={claimPassword}
                onChange={(e) => setClaimPassword(e.target.value)}
                placeholder="Choose admin password (8+ chars)"
                className="h-9 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              />
              <div className="flex gap-2">
                <Button type="submit" size="sm" className="flex-1" disabled={claimLoading}>
                  {claimLoading ? 'Claiming...' : 'Set Admin Password'}
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setShowAdminClaim(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          )}
        </div>
      )}

      <div className="text-center text-sm text-muted-foreground">
        {'New to Nexus E-Learning? '}
        <Link href="/register" className="font-medium text-brand-royal hover:underline">
          Create an account
        </Link>
      </div>
      <Link href="/" className="text-center text-sm font-medium text-brand-royal hover:underline">
        Back to home
      </Link>
    </div>
  )
}

export function RegisterForm({ defaultRole = 'student' }: { defaultRole?: 'student' | 'tutor' }) {
  const router = useRouter()
  const { signInWithGoogle } = useFirebase()
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [intendedRole, setIntendedRole] = useState<'student' | 'tutor'>(defaultRole)
  const [educationLevel, setEducationLevel] = useState('Senior School')
  const [isMinor, setIsMinor] = useState(false)
  const [guardianName, setGuardianName] = useState('')
  const [guardianRelationship, setGuardianRelationship] = useState('Parent')
  const [guardianPhone, setGuardianPhone] = useState('')
  const [guardianEmail, setGuardianEmail] = useState('')
  const [guardianConsent, setGuardianConsent] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleGoogleSignup() {
    setError('')
    setLoading(true)
    try {
      const { user } = await signInWithGoogle(intendedRole)
      if (user.activeRole === 'admin') router.push('/admin/dashboard')
      else if (user.activeRole === 'tutor') router.push('/tutor/dashboard')
      else router.push(intendedRole === 'tutor' ? '/tutor/application' : '/student/dashboard')
      router.refresh()
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : ''
      const message = err instanceof Error ? err.message : 'Google sign up failed.'
      if (code === 'auth/unauthorized-domain' || message.includes('auth/unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain'
        setError(
          `Google sign-in is blocked because "${host}" is not yet in Firebase Authorized Domains. Add "${host}" in Firebase Console -> Authentication -> Settings -> Authorized domains, then try again.`,
        )
      } else {
        setError(message)
      }
    } finally {
      setLoading(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          email,
          phone,
          password,
          intendedRole,
          educationLevel,
          isMinor: intendedRole === 'student' ? isMinor : false,
          guardianName,
          guardianRelationship,
          guardianPhone,
          guardianEmail,
          guardianConsent,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || 'Unable to create account.')
        return
      }
      router.push(intendedRole === 'tutor' ? '/tutor/application' : '/student/dashboard')
      router.refresh()
    } catch {
      setError('Network error during registration.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex flex-col gap-6 rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
      <div className="flex flex-col gap-1.5 text-center">
        <h1 className="text-2xl font-bold">
          {intendedRole === 'tutor' ? 'Start your tutor application' : 'Create your student account'}
        </h1>
        <p className="text-sm text-muted-foreground">
          {intendedRole === 'tutor'
            ? 'Create an account first, then submit your identity and qualification checks.'
            : 'Join verified tutors and structured courses in minutes.'}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1" role="tablist" aria-label="Account type">
        <button
          type="button"
          role="tab"
          aria-selected={intendedRole === 'student'}
          onClick={() => setIntendedRole('student')}
          className={`h-9 rounded-md text-sm font-medium transition-colors ${
            intendedRole === 'student' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          I am a Student
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={intendedRole === 'tutor'}
          onClick={() => setIntendedRole('tutor')}
          className={`h-9 rounded-md text-sm font-medium transition-colors ${
            intendedRole === 'tutor' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          Apply as Tutor
        </button>
      </div>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="reg-name" className="text-sm font-medium">Full name</label>
          <input
            id="reg-name"
            type="text"
            required
            autoComplete="name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="reg-email" className="text-sm font-medium">Email</label>
            <input
              id="reg-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="reg-phone" className="text-sm font-medium">Phone (M-Pesa)</label>
            <input
              id="reg-phone"
              type="tel"
              placeholder="+2547..."
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          </div>
        </div>

        {intendedRole === 'student' && (
          <>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="reg-level" className="text-sm font-medium">Education level</label>
              <select
                id="reg-level"
                value={educationLevel}
                onChange={(e) => setEducationLevel(e.target.value)}
                className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {['Primary', 'Junior School', 'Senior School', 'University', 'Professional'].map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            </div>

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={isMinor}
                onChange={(e) => setIsMinor(e.target.checked)}
                className="size-4 accent-[var(--brand-royal)]"
              />
              Learner is under 18 (requires guardian consent)
            </label>

            {isMinor && (
              <div className="flex flex-col gap-3 rounded-xl border bg-muted/40 p-4">
                <p className="text-xs font-semibold text-foreground">Parent / Guardian Details</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <input
                    type="text"
                    required
                    placeholder="Guardian full name"
                    value={guardianName}
                    onChange={(e) => setGuardianName(e.target.value)}
                    className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Relationship (e.g. Mother)"
                    value={guardianRelationship}
                    onChange={(e) => setGuardianRelationship(e.target.value)}
                    className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
                  />
                  <input
                    type="tel"
                    required
                    placeholder="Guardian phone"
                    value={guardianPhone}
                    onChange={(e) => setGuardianPhone(e.target.value)}
                    className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
                  />
                  <input
                    type="email"
                    required
                    placeholder="Guardian email"
                    value={guardianEmail}
                    onChange={(e) => setGuardianEmail(e.target.value)}
                    className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
                  />
                </div>
                <label className="flex items-start gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    required
                    checked={guardianConsent}
                    onChange={(e) => setGuardianConsent(e.target.checked)}
                    className="mt-0.5 size-4 accent-[var(--brand-royal)]"
                  />
                  I confirm I am the parent or legal guardian and consent to the learner using Nexus E-Learning under Kenyan data protection safeguards.
                </label>
              </div>
            )}
          </>
        )}

        <div className="flex flex-col gap-1.5">
          <label htmlFor="reg-password" className="text-sm font-medium">Password (8+ characters)</label>
          <input
            id="reg-password"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          />
        </div>

        <Button type="submit" size="lg" className="h-10" disabled={loading}>
          {loading ? 'Creating account...' : intendedRole === 'tutor' ? 'Create account & continue' : 'Create account'}
        </Button>
      </form>

      <Button
        type="button"
        variant="outline"
        size="lg"
        className="h-10 gap-2"
        disabled={loading}
        onClick={handleGoogleSignup}
      >
        <LogIn className="size-4" aria-hidden="true" />
        Continue with Google
      </Button>

      <div className="text-center text-sm text-muted-foreground">
        {'Already have an account? '}
        <Link href="/login" className="font-medium text-brand-royal hover:underline">
          Sign in
        </Link>
      </div>
      <Link href="/" className="text-center text-sm font-medium text-brand-royal hover:underline">
        Back to home
      </Link>
    </div>
  )
}

export function ForgotPasswordForm() {
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [devToken, setDevToken] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setMessage('')
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      const data = await res.json()
      setMessage(data.message || 'Reset instructions sent.')
      if (data.resetToken) setDevToken(data.resetToken)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex flex-col gap-6 rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
      <div className="flex flex-col gap-1.5 text-center">
        <h1 className="text-2xl font-bold">Reset your password</h1>
        <p className="text-sm text-muted-foreground">Enter your account email to receive a password recovery token.</p>
      </div>
      {message && (
        <div role="status" className="flex flex-col gap-2 rounded-lg border border-success/30 bg-success/10 p-3 text-sm">
          <div className="flex items-center gap-2 font-medium text-success">
            <CheckCircle2 className="size-4" aria-hidden="true" />
            {message}
          </div>
          {devToken && (
            <p className="font-mono text-xs text-muted-foreground">
              Dev token: {devToken} ·{' '}
              <Link href={`/reset-password?token=${encodeURIComponent(devToken)}`} className="text-brand-royal underline">
                Open reset form
              </Link>
            </p>
          )}
        </div>
      )}
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="fp-email" className="text-sm font-medium">Email</label>
          <input
            id="fp-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
          />
        </div>
        <Button type="submit" size="lg" className="h-10" disabled={loading}>
          {loading ? 'Sending...' : 'Send recovery instructions'}
        </Button>
      </form>
      <Link href="/login" className="text-center text-sm font-medium text-brand-royal hover:underline">
        Back to sign in
      </Link>
    </div>
  )
}

export function ResetPasswordForm({ initialToken = '' }: { initialToken?: string }) {
  const router = useRouter()
  const [token, setToken] = useState(initialToken)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || 'Reset failed.')
        return
      }
      setDone(true)
      setTimeout(() => router.push('/login'), 1200)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex flex-col gap-6 rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
      <div className="flex flex-col gap-1.5 text-center">
        <h1 className="text-2xl font-bold">Choose a new password</h1>
        <p className="text-sm text-muted-foreground">Enter your recovery token and a strong new password.</p>
      </div>
      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
          <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
          {error}
        </div>
      )}
      {done && (
        <div role="status" className="flex items-center gap-2 rounded-lg bg-success/10 p-3 text-sm text-success">
          <KeyRound className="size-4 shrink-0" aria-hidden="true" />
          Password updated! Redirecting to sign in...
        </div>
      )}
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="rp-token" className="text-sm font-medium">Reset token</label>
          <input
            id="rp-token"
            type="text"
            required
            value={token}
            onChange={(e) => setToken(e.target.value)}
            className="h-10 rounded-lg border border-input bg-background px-3 font-mono text-sm"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="rp-password" className="text-sm font-medium">New password</label>
          <input
            id="rp-password"
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
          />
        </div>
        <Button type="submit" size="lg" className="h-10" disabled={loading}>
          {loading ? 'Updating...' : 'Update password'}
        </Button>
      </form>
    </div>
  )
}
