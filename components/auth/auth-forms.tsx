'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound, LogIn } from 'lucide-react'
import { AccountRoleConflictError, useFirebase } from '@/components/firebase/firebase-provider'
import { Button } from '@/components/ui/button'

function getFriendlyGoogleAuthMessage(err: unknown): string | null {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : ''
  const message = err instanceof Error ? err.message : ''

  if (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    message.includes('popup-closed-by-user') ||
    message.includes('cancelled-popup-request')
  ) {
    return null
  }
  if (code === 'auth/popup-blocked' || message.includes('popup-blocked')) {
    return 'Your browser blocked the sign-in window. Please allow pop-ups for this site and try again.'
  }
  if (code === 'auth/unauthorized-domain' || message.includes('auth/unauthorized-domain')) {
    if (typeof window !== 'undefined') {
      console.warn('[Auth] Domain is not in Firebase Authorized Domains:', window.location.hostname)
    }
    return 'Google sign-in is unavailable on this preview link. Please sign in with your email and password below, or open our main site.'
  }
  if (code === 'auth/network-request-failed' || message.includes('network-request-failed')) {
    return 'Unable to reach the sign-in service. Check your internet connection and try again.'
  }
  if (
    err instanceof AccountRoleConflictError ||
    message.includes('already registered') ||
    message.includes('separate email') ||
    message.includes('suspended')
  ) {
    return message
  }
  console.error('[Auth] Google sign-in error:', err)
  return 'Unable to complete Google sign-in right now. Please try again or use your email and password.'
}

function resolvePostAuthDestination(
  role: string,
  nextUrl?: string,
  hasTutorApplication?: boolean,
  isVerifiedTutor?: boolean,
): string {
  const verifiedTutor = Boolean(isVerifiedTutor)
  const isTutorAccount = role === 'tutor' || Boolean(hasTutorApplication)
  const isUnverifiedTutor = isTutorAccount && role !== 'admin' && !verifiedTutor
  if (
    nextUrl &&
    nextUrl.startsWith('/') &&
    !nextUrl.startsWith('//') &&
    (!nextUrl.startsWith('/admin') || role === 'admin') &&
    (!nextUrl.startsWith('/student') || !isTutorAccount) &&
    (!nextUrl.startsWith('/tutor') ||
      nextUrl.startsWith('/tutor/application') ||
      verifiedTutor ||
      role === 'admin')
  ) {
    return nextUrl
  }
  if (role === 'admin') return '/admin/dashboard'
  if (verifiedTutor) return '/tutor/dashboard'
  if (isUnverifiedTutor) return '/tutor/application'
  return '/student/dashboard'
}

export function LoginForm({
  nextUrl,
}: {
  nextUrl?: string
}) {
  const { signInWithGoogle } = useFirebase()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  function navigateAfterAuth(
    role: string,
    hasTutorApplication = false,
    isVerifiedTutor = false,
  ) {
    window.location.assign(
      resolvePostAuthDestination(role, nextUrl, hasTutorApplication, isVerifiedTutor),
    )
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
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || 'Invalid email or password.')
        setLoading(false)
        return
      }
      navigateAfterAuth(
        data.user?.activeRole || 'student',
        Boolean(data.hasTutorApplication),
        Boolean(data.isVerifiedTutor),
      )
    } catch {
      setError('Unable to sign in right now. Please check your connection and try again.')
      setLoading(false)
    }
  }

  async function handleGoogleLogin() {
    setError('')
    setLoading(true)
    try {
      const { user, hasTutorApplication, isVerifiedTutor } = await signInWithGoogle()
      navigateAfterAuth(user.activeRole, hasTutorApplication, isVerifiedTutor)
    } catch (err) {
      const friendly = getFriendlyGoogleAuthMessage(err)
      if (friendly) setError(friendly)
      setLoading(false)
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
          <div className="relative">
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-10 w-full rounded-lg border border-input bg-background px-3 pr-10 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
            >
              {showPassword ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
            </button>
          </div>
        </div>

        <Button type="submit" variant="outline" size="lg" className="h-10" disabled={loading}>
          {loading ? 'Signing in...' : 'Sign in with password'}
        </Button>
      </form>

      <div className="flex flex-col items-center gap-1.5 text-center text-sm text-muted-foreground">
        <span>New to Nexus E-Learning?</span>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
          <Link href="/register" className="font-medium text-brand-royal hover:underline">
            Student sign up
          </Link>
          <span aria-hidden="true" className="text-border">·</span>
          <Link href="/register/tutor" className="font-medium text-brand-royal hover:underline">
            Tutor sign up
          </Link>
        </div>
      </div>
      <Link href="/" className="text-center text-sm font-medium text-brand-royal hover:underline">
        Back to home
      </Link>
    </div>
  )
}

export function StudentRegisterForm() {
  const { signInWithGoogle } = useFirebase()
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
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
      const { user } = await signInWithGoogle('student')
      window.location.assign(resolvePostAuthDestination(user.activeRole))
    } catch (err) {
      const friendly = getFriendlyGoogleAuthMessage(err)
      if (friendly) setError(friendly)
      setLoading(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await fetch('/api/auth/register/student', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          email,
          phone,
          password,
          educationLevel,
          isMinor,
          guardianName,
          guardianRelationship,
          guardianPhone,
          guardianEmail,
          guardianConsent,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || 'Unable to create your student account.')
        setLoading(false)
        return
      }
      window.location.assign('/student/dashboard')
    } catch {
      setError('Unable to create your student account right now. Please try again.')
      setLoading(false)
    }
  }

  return (
    <div className="flex flex-col gap-6 rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
      <div className="flex flex-col gap-1.5 text-center">
        <span className="mx-auto text-xs font-semibold uppercase tracking-wider text-brand-royal">
          Student Account
        </span>
        <h1 className="text-2xl font-bold">Create your student account</h1>
        <p className="text-sm text-muted-foreground">
          Join verified tutors, structured courses, and live classes in minutes.
        </p>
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
        onClick={handleGoogleSignup}
      >
        <LogIn className="size-4" aria-hidden="true" />
        Continue with Google
      </Button>

      <div className="relative flex items-center py-0.5">
        <div className="grow border-t" />
        <span className="mx-3 shrink-0 text-xs text-muted-foreground">or register student account with email</span>
        <div className="grow border-t" />
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="stu-name" className="text-sm font-medium">Full name</label>
          <input
            id="stu-name"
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
            <label htmlFor="stu-email" className="text-sm font-medium">Email</label>
            <input
              id="stu-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="stu-phone" className="text-sm font-medium">Phone (M-Pesa, optional)</label>
            <input
              id="stu-phone"
              type="tel"
              placeholder="+2547..."
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="stu-level" className="text-sm font-medium">Education level</label>
          <select
            id="stu-level"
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

        <div className="flex flex-col gap-1.5">
          <label htmlFor="stu-password" className="text-sm font-medium">Password (8+ characters)</label>
          <div className="relative">
            <input
              id="stu-password"
              type={showPassword ? 'text' : 'password'}
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-10 w-full rounded-lg border border-input bg-background px-3 pr-10 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
            >
              {showPassword ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
            </button>
          </div>
        </div>

        <Button type="submit" variant="outline" size="lg" className="h-10" disabled={loading}>
          {loading ? 'Creating student account...' : 'Create student account'}
        </Button>
      </form>

      <div className="flex flex-col gap-2 border-t pt-4 text-center text-sm text-muted-foreground">
        <div>
          {'Already have an account? '}
          <Link href="/login" className="font-medium text-brand-royal hover:underline">
            Sign in
          </Link>
        </div>
        <div>
          {'Applying to teach? '}
          <Link href="/register/tutor" className="font-medium text-brand-royal hover:underline">
            Create a tutor account
          </Link>
        </div>
      </div>
      <Link href="/" className="text-center text-sm font-medium text-brand-royal hover:underline">
        Back to home
      </Link>
    </div>
  )
}

export function TutorRegisterForm() {
  const { signInWithGoogle } = useFirebase()
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [teachingType, setTeachingType] = useState<
    'Academic School' | 'University / Tertiary' | 'Coding / Skills' | 'Languages'
  >('Academic School')
  const [primarySubject, setPrimarySubject] = useState('Mathematics')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleGoogleSignup() {
    setError('')
    setLoading(true)
    try {
      const { user, isVerifiedTutor } = await signInWithGoogle('tutor', {
        fullName,
        phone,
        teachingType,
        primarySubject,
      })
      if (user.activeRole === 'admin') {
        window.location.assign('/admin/dashboard')
      } else if (isVerifiedTutor) {
        window.location.assign('/tutor/dashboard')
      } else {
        window.location.assign('/tutor/application')
      }
    } catch (err) {
      const friendly = getFriendlyGoogleAuthMessage(err)
      if (friendly) setError(friendly)
      setLoading(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await fetch('/api/auth/register/tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          email,
          phone,
          teachingType,
          primarySubject,
          password,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || 'Unable to create your tutor account.')
        setLoading(false)
        return
      }
      window.location.assign('/tutor/application')
    } catch {
      setError('Unable to create your tutor account right now. Please try again.')
      setLoading(false)
    }
  }

  return (
    <div className="flex flex-col gap-6 rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
      <div className="flex flex-col gap-3 text-center">
        <div className="mx-auto flex items-center gap-2 text-xs font-semibold">
          <span className="rounded-md bg-primary/10 px-2.5 py-1 text-primary">Step 1: Create Account</span>
          <span aria-hidden="true" className="text-muted-foreground">→</span>
          <span className="rounded-md bg-muted px-2.5 py-1 text-muted-foreground">Step 2: Verification Application</span>
        </div>
        <h1 className="text-2xl font-bold">Create your tutor account</h1>
        <p className="text-sm text-muted-foreground">
          Set up your educator credentials first, then submit your ID and academic qualifications for review.
        </p>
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
        onClick={handleGoogleSignup}
      >
        <LogIn className="size-4" aria-hidden="true" />
        Continue with Google to Apply
      </Button>

      <div className="relative flex items-center py-0.5">
        <div className="grow border-t" />
        <span className="mx-3 shrink-0 text-xs text-muted-foreground">or create tutor account with email</span>
        <div className="grow border-t" />
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="tut-name" className="text-sm font-medium">Full legal name</label>
          <input
            id="tut-name"
            type="text"
            required
            autoComplete="name"
            placeholder="As shown on your National ID or passport"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="tut-email" className="text-sm font-medium">Email</label>
            <input
              id="tut-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="tut-phone" className="text-sm font-medium">Phone (M-Pesa / Contact)</label>
            <input
              id="tut-phone"
              type="tel"
              required
              placeholder="+2547..."
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="tut-type" className="text-sm font-medium">Teaching category</label>
            <select
              id="tut-type"
              value={teachingType}
              onChange={(e) =>
                setTeachingType(
                  e.target.value as 'Academic School' | 'University / Tertiary' | 'Coding / Skills' | 'Languages',
                )
              }
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {['Academic School', 'University / Tertiary', 'Coding / Skills', 'Languages'].map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="tut-subject" className="text-sm font-medium">Primary subject</label>
            <input
              id="tut-subject"
              type="text"
              required
              placeholder="e.g. Mathematics, Physics, Python"
              value={primarySubject}
              onChange={(e) => setPrimarySubject(e.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="tut-password" className="text-sm font-medium">Password (8+ characters)</label>
          <div className="relative">
            <input
              id="tut-password"
              type={showPassword ? 'text' : 'password'}
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-10 w-full rounded-lg border border-input bg-background px-3 pr-10 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
            >
              {showPassword ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
            </button>
          </div>
        </div>

        <Button type="submit" variant="outline" size="lg" className="h-10" disabled={loading}>
          {loading ? 'Creating tutor account...' : 'Create tutor account & continue'}
        </Button>
      </form>

      <div className="flex flex-col gap-2 border-t pt-4 text-center text-sm text-muted-foreground">
        <div>
          {'Already have an account? '}
          <Link href="/login" className="font-medium text-brand-royal hover:underline">
            Sign in
          </Link>
        </div>
        <div>
          {'Looking to learn instead? '}
          <Link href="/register" className="font-medium text-brand-royal hover:underline">
            Create a student account
          </Link>
        </div>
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
  const [showPassword, setShowPassword] = useState(false)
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
          <div className="relative">
            <input
              id="rp-password"
              type={showPassword ? 'text' : 'password'}
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-10 w-full rounded-lg border border-input bg-background px-3 pr-10 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
            >
              {showPassword ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
            </button>
          </div>
        </div>
        <Button type="submit" size="lg" className="h-10" disabled={loading}>
          {loading ? 'Updating...' : 'Update password'}
        </Button>
      </form>
    </div>
  )
}
