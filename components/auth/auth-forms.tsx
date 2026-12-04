'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  MailCheck,
  RefreshCw,
} from 'lucide-react'
import {
  getFriendlyFirebaseAuthMessage,
  useFirebase,
} from '@/components/firebase/firebase-provider'
import { Button } from '@/components/ui/button'
import type { EducationLevel } from '@/lib/types'

function isValidEmailFormat(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
}

function preventEnterSubmit(e: React.KeyboardEvent<HTMLFormElement>) {
  if (e.key !== 'Enter') return
  const target = e.target as HTMLElement | null
  const tag = target?.tagName
  if (tag === 'INPUT' || tag === 'SELECT') {
    e.preventDefault()
  }
}

function isValidPhoneFormat(phone: string): boolean {
  const trimmed = phone.trim()
  if (!/^[+0-9()\-\s]{7,24}$/.test(trimmed)) return false
  const digits = trimmed.replace(/\D/g, '')
  return digits.length >= 9 && digits.length <= 15
}

function evaluatePassword(password: string) {
  const hasMinLength = password.length >= 8
  const hasUpper = /[A-Z]/.test(password)
  const hasLower = /[a-z]/.test(password)
  const hasNumber = /\d/.test(password)
  const passed = [hasMinLength, hasUpper, hasLower, hasNumber].filter(Boolean).length
  const label =
    passed <= 1 ? 'Weak' : passed === 2 ? 'Fair' : passed === 3 ? 'Good' : 'Strong'
  const isAcceptable = hasMinLength && (hasUpper || hasLower) && hasNumber
  return {
    hasMinLength,
    hasUpper,
    hasLower,
    hasNumber,
    passed,
    label,
    isAcceptable,
  }
}

function PasswordStrengthChecklist({ password }: { password: string }) {
  if (!password) return null
  const checks = evaluatePassword(password)
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/30 p-2.5 text-xs">
      <div className="flex items-center justify-between">
        <span className="text-muted-foreground">Password strength</span>
        <span
          className={
            checks.passed >= 4
              ? 'font-semibold text-success'
              : checks.passed >= 3
                ? 'font-semibold text-brand-royal'
                : 'font-semibold text-amber-600'
          }
        >
          {checks.label}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-1 text-[11px] text-muted-foreground">
        <span className={checks.hasMinLength ? 'text-success' : ''}>
          {checks.hasMinLength ? '✓' : '•'} 8+ characters
        </span>
        <span className={checks.hasNumber ? 'text-success' : ''}>
          {checks.hasNumber ? '✓' : '•'} At least 1 number
        </span>
        <span className={checks.hasUpper ? 'text-success' : ''}>
          {checks.hasUpper ? '✓' : '•'} Uppercase letter
        </span>
        <span className={checks.hasLower ? 'text-success' : ''}>
          {checks.hasLower ? '✓' : '•'} Lowercase letter
        </span>
      </div>
    </div>
  )
}

function resolvePostAuthDestination(
  roleOrRoles: string | string[],
  nextUrl?: string,
  hasTutorApplication?: boolean,
  isVerifiedTutor?: boolean,
): string {
  const isAdmin = Array.isArray(roleOrRoles)
    ? roleOrRoles.includes('admin')
    : roleOrRoles === 'admin'
  const verifiedTutor = Boolean(isVerifiedTutor)
  const isTutorAccount =
    !isAdmin &&
    ((Array.isArray(roleOrRoles) ? roleOrRoles.includes('tutor') : roleOrRoles === 'tutor') ||
      Boolean(hasTutorApplication))
  const isUnverifiedTutor = isTutorAccount && !verifiedTutor
  if (
    nextUrl &&
    nextUrl.startsWith('/') &&
    !nextUrl.startsWith('//') &&
    (!nextUrl.startsWith('/admin') || isAdmin) &&
    (!nextUrl.startsWith('/student') || (!isTutorAccount && !isAdmin)) &&
    (!nextUrl.startsWith('/tutor') ||
      nextUrl.startsWith('/tutor/application') ||
      verifiedTutor ||
      isAdmin)
  ) {
    return nextUrl
  }
  if (isAdmin) return '/admin/dashboard'
  if (verifiedTutor) return '/tutor/dashboard'
  if (isUnverifiedTutor) return '/tutor/application'
  return '/student/dashboard'
}

export function LoginForm({
  nextUrl,
}: {
  nextUrl?: string
}) {
  const router = useRouter()
  const {
    authStatus,
    resolvedSession,
    signInWithGoogle,
    loginWithEmailPassword,
  } = useFirebase()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const submittingRef = useRef(false)
  const navigatingRef = useRef(false)

  function navigateAfterAuth(
    role: string,
    hasTutorApplication = false,
    isVerifiedTutor = false,
  ) {
    if (navigatingRef.current) return
    navigatingRef.current = true
    router.replace(
      resolvePostAuthDestination(role, nextUrl, hasTutorApplication, isVerifiedTutor),
    )
  }

  useEffect(() => {
    if (submittingRef.current || navigatingRef.current) return
    if (authStatus !== 'ready' || !resolvedSession) return
    navigatingRef.current = true
    if (!resolvedSession.user.emailVerified) {
      router.replace('/verify-email')
      return
    }
    router.replace(
      resolvePostAuthDestination(
        resolvedSession.user.roles.includes('admin')
          ? resolvedSession.user.roles
          : resolvedSession.user.activeRole,
        nextUrl,
        resolvedSession.hasTutorApplication,
        resolvedSession.isVerifiedTutor,
      ),
    )
  }, [authStatus, resolvedSession, nextUrl, router])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (submittingRef.current || loading) return
    setError('')

    if (!isValidEmailFormat(email)) {
      setError('Please enter a valid email address.')
      return
    }
    if (!password) {
      setError('Please enter your password.')
      return
    }

    submittingRef.current = true
    setLoading(true)
    try {
      const result = await loginWithEmailPassword(email, password)
      if (result.needsEmailVerification) {
        navigatingRef.current = true
        router.replace('/verify-email')
        return
      }
      if (!result.session) {
        setError('Unable to establish your session. Please try again.')
        setLoading(false)
        submittingRef.current = false
        return
      }
      navigateAfterAuth(
        result.session.user.roles.includes('admin')
          ? 'admin'
          : result.session.user.activeRole,
        result.session.hasTutorApplication,
        result.session.isVerifiedTutor,
      )
    } catch (err) {
      const friendly = getFriendlyFirebaseAuthMessage(err, 'login')
      setError(friendly || 'Unable to sign in right now. Please check your credentials and try again.')
      setLoading(false)
      submittingRef.current = false
    }
  }

  async function handleGoogleLogin() {
    if (submittingRef.current || loading) return
    setError('')
    submittingRef.current = true
    setLoading(true)
    try {
      const session = await signInWithGoogle()
      if (!session.user.emailVerified) {
        navigatingRef.current = true
        router.replace('/verify-email')
        return
      }
      navigateAfterAuth(
        session.user.roles.includes('admin') ? 'admin' : session.user.activeRole,
        session.hasTutorApplication,
        session.isVerifiedTutor,
      )
    } catch (err) {
      const friendly = getFriendlyFirebaseAuthMessage(err, 'google')
      if (friendly) setError(friendly)
      setLoading(false)
      submittingRef.current = false
    }
  }

  const isResolvingProfile =
    !submittingRef.current &&
    (authStatus === 'authenticated' || authStatus === 'profileLoading')

  return (
    <div className="flex flex-col gap-6 rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
      <div className="flex flex-col gap-1.5 text-center">
        <h1 className="text-2xl font-bold">Welcome back</h1>
        <p className="text-sm text-muted-foreground">
          Sign in to continue learning or teaching on Nexus E-Learning.
        </p>
      </div>

      {isResolvingProfile && (
        <div
          role="status"
          className="flex items-center justify-center gap-2 rounded-lg border border-brand-royal/30 bg-brand-royal/10 p-3 text-sm text-foreground"
        >
          <Loader2 className="size-4 animate-spin text-brand-royal" aria-hidden="true" />
          <span>Verifying your account profile and role...</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <Button
        type="button"
        size="lg"
        className="h-10 gap-2"
        disabled={loading || isResolvingProfile}
        onClick={handleGoogleLogin}
      >
        {loading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <LogIn className="size-4" aria-hidden="true" />}
        Continue with Google
      </Button>

      <div className="relative flex items-center py-0.5">
        <div className="grow border-t" />
        <span className="mx-3 shrink-0 text-xs text-muted-foreground">or sign in with email</span>
        <div className="grow border-t" />
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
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

        <Button
          type="submit"
          variant="outline"
          size="lg"
          className="h-10 gap-2"
          disabled={loading || isResolvingProfile}
        >
          {(loading || isResolvingProfile) && (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          )}
          {loading || isResolvingProfile ? 'Signing in...' : 'Sign in with password'}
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
  const router = useRouter()
  const { signInWithGoogle, registerWithEmailPassword } = useFirebase()
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [educationLevel, setEducationLevel] = useState<EducationLevel>('Senior School')
  const [isMinor, setIsMinor] = useState(false)
  const [guardianName, setGuardianName] = useState('')
  const [guardianRelationship, setGuardianRelationship] = useState('Parent')
  const [guardianPhone, setGuardianPhone] = useState('')
  const [guardianEmail, setGuardianEmail] = useState('')
  const [guardianConsent, setGuardianConsent] = useState(false)
  const [error, setError] = useState('')
  const [successMsg, setSuccessMsg] = useState('')
  const [loading, setLoading] = useState(false)
  const submittingRef = useRef(false)

  async function handleGoogleSignup() {
    if (submittingRef.current || loading) return
    setError('')
    submittingRef.current = true
    setLoading(true)
    try {
      const { user, hasTutorApplication, isVerifiedTutor } = await signInWithGoogle('student')
      router.replace(
        resolvePostAuthDestination(user.activeRole, undefined, hasTutorApplication, isVerifiedTutor),
      )
    } catch (err) {
      const friendly = getFriendlyFirebaseAuthMessage(err, 'google')
      if (friendly) setError(friendly)
      setLoading(false)
      submittingRef.current = false
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (submittingRef.current || loading) return
    setError('')
    setSuccessMsg('')

    if (fullName.trim().length < 2) {
      setError('Please enter your full name (at least 2 characters).')
      return
    }
    if (!isValidEmailFormat(email)) {
      setError('Please enter a valid email address.')
      return
    }
    if (phone.trim() && !isValidPhoneFormat(phone)) {
      setError('Please enter a valid phone number (9 to 15 digits, e.g. +254712345678).')
      return
    }
    const pwChecks = evaluatePassword(password)
    if (!pwChecks.isAcceptable) {
      setError('Password must be at least 8 characters and include letters and at least 1 number.')
      return
    }
    if (password !== confirmPassword) {
      setError('Password and confirmation password do not match.')
      return
    }
    if (isMinor) {
      if (guardianName.trim().length < 2 || !guardianRelationship.trim()) {
        setError('Please enter your parent or legal guardian details.')
        return
      }
      if (!isValidPhoneFormat(guardianPhone)) {
        setError('Please enter a valid parent or guardian phone number.')
        return
      }
      if (!isValidEmailFormat(guardianEmail)) {
        setError('Please enter a valid parent or guardian email address.')
        return
      }
      if (!guardianConsent) {
        setError('Guardian consent is required for learners under 18.')
        return
      }
    }

    submittingRef.current = true
    setLoading(true)
    try {
      const result = await registerWithEmailPassword({
        intendedRole: 'student',
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim() || undefined,
        password,
        educationLevel,
        isMinor,
        guardianName: isMinor ? guardianName.trim() : undefined,
        guardianRelationship: isMinor ? guardianRelationship.trim() : undefined,
        guardianPhone: isMinor ? guardianPhone.trim() : undefined,
        guardianEmail: isMinor ? guardianEmail.trim() : undefined,
        guardianConsent: isMinor ? guardianConsent : undefined,
      })

      if (result.needsEmailVerification) {
        setSuccessMsg('Account created! Redirecting to email verification...')
        router.replace('/verify-email?registered=student')
        return
      }
      router.replace('/student/dashboard')
    } catch (err) {
      const friendly = getFriendlyFirebaseAuthMessage(err, 'register')
      setError(friendly || 'Unable to create your student account right now. Please try again.')
      setLoading(false)
      submittingRef.current = false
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
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-success/30 bg-success/10 p-3 text-sm text-success"
        >
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{successMsg}</span>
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

      <form onSubmit={handleSubmit} onKeyDown={preventEnterSubmit} className="flex flex-col gap-4" noValidate>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="stu-name" className="text-sm font-medium">
            Full name <span className="text-destructive">*</span>
          </label>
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
            <label htmlFor="stu-email" className="text-sm font-medium">
              Email <span className="text-destructive">*</span>
            </label>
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
            <label htmlFor="stu-phone" className="text-sm font-medium">
              Phone (M-Pesa, optional)
            </label>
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
          <label htmlFor="stu-level" className="text-sm font-medium">
            Education level
          </label>
          <select
            id="stu-level"
            value={educationLevel}
            onChange={(e) => setEducationLevel(e.target.value as EducationLevel)}
            className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {(['Primary', 'Junior School', 'Senior School', 'University', 'Professional'] as EducationLevel[]).map(
              (l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ),
            )}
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
                placeholder="Guardian phone (+2547...)"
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
          <label htmlFor="stu-password" className="text-sm font-medium">
            Password <span className="text-destructive">*</span>
          </label>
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
          <PasswordStrengthChecklist password={password} />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="stu-confirm-password" className="text-sm font-medium">
            Confirm password <span className="text-destructive">*</span>
          </label>
          <input
            id="stu-confirm-password"
            type={showPassword ? 'text' : 'password'}
            required
            minLength={8}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          />
          {confirmPassword && confirmPassword !== password && (
            <p className="text-xs text-destructive">Passwords do not match.</p>
          )}
        </div>

        <Button type="submit" variant="outline" size="lg" className="h-10 gap-2" disabled={loading}>
          {loading && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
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
  const router = useRouter()
  const { signInWithGoogle, registerWithEmailPassword } = useFirebase()
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [teachingType, setTeachingType] = useState<
    'Academic School' | 'University / Tertiary' | 'Coding / Skills' | 'Languages'
  >('Academic School')
  const [primarySubject, setPrimarySubject] = useState('Mathematics')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [successMsg, setSuccessMsg] = useState('')
  const [loading, setLoading] = useState(false)
  const submittingRef = useRef(false)

  async function handleGoogleSignup() {
    if (submittingRef.current || loading) return
    setError('')
    submittingRef.current = true
    setLoading(true)
    try {
      const { user, hasTutorApplication, isVerifiedTutor } = await signInWithGoogle('tutor', {
        fullName,
        phone,
        teachingType,
        primarySubject,
      })
      router.replace(
        resolvePostAuthDestination(
          user.activeRole,
          undefined,
          hasTutorApplication || true,
          isVerifiedTutor,
        ),
      )
    } catch (err) {
      const friendly = getFriendlyFirebaseAuthMessage(err, 'google')
      if (friendly) setError(friendly)
      setLoading(false)
      submittingRef.current = false
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (submittingRef.current || loading) return
    setError('')
    setSuccessMsg('')

    if (fullName.trim().length < 2) {
      setError('Please enter your full legal name as shown on your National ID or passport.')
      return
    }
    if (!isValidEmailFormat(email)) {
      setError('Please enter a valid email address.')
      return
    }
    if (!isValidPhoneFormat(phone)) {
      setError('Please enter a valid contact phone number (9 to 15 digits, e.g. +254712345678).')
      return
    }
    if (primarySubject.trim().length < 2) {
      setError('Please specify your primary teaching subject.')
      return
    }
    const pwChecks = evaluatePassword(password)
    if (!pwChecks.isAcceptable) {
      setError('Password must be at least 8 characters and include letters and at least 1 number.')
      return
    }
    if (password !== confirmPassword) {
      setError('Password and confirmation password do not match.')
      return
    }

    submittingRef.current = true
    setLoading(true)
    try {
      const result = await registerWithEmailPassword({
        intendedRole: 'tutor',
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        teachingType,
        primarySubject: primarySubject.trim(),
        password,
      })
      if (result.needsEmailVerification) {
        setSuccessMsg('Tutor account created! Redirecting to email verification...')
        router.replace('/verify-email?registered=tutor')
        return
      }
      router.replace('/tutor/application')
    } catch (err) {
      const friendly = getFriendlyFirebaseAuthMessage(err, 'register')
      setError(friendly || 'Unable to create your tutor account right now. Please try again.')
      setLoading(false)
      submittingRef.current = false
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
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-success/30 bg-success/10 p-3 text-sm text-success"
        >
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{successMsg}</span>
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

      <form onSubmit={handleSubmit} onKeyDown={preventEnterSubmit} className="flex flex-col gap-4" noValidate>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="tut-name" className="text-sm font-medium">
            Full legal name <span className="text-destructive">*</span>
          </label>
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
            <label htmlFor="tut-email" className="text-sm font-medium">
              Email <span className="text-destructive">*</span>
            </label>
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
            <label htmlFor="tut-phone" className="text-sm font-medium">
              Phone (M-Pesa / Contact) <span className="text-destructive">*</span>
            </label>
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
            <label htmlFor="tut-type" className="text-sm font-medium">
              Teaching category
            </label>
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
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="tut-subject" className="text-sm font-medium">
              Primary subject <span className="text-destructive">*</span>
            </label>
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
          <label htmlFor="tut-password" className="text-sm font-medium">
            Password <span className="text-destructive">*</span>
          </label>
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
          <PasswordStrengthChecklist password={password} />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="tut-confirm-password" className="text-sm font-medium">
            Confirm password <span className="text-destructive">*</span>
          </label>
          <input
            id="tut-confirm-password"
            type={showPassword ? 'text' : 'password'}
            required
            minLength={8}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          />
          {confirmPassword && confirmPassword !== password && (
            <p className="text-xs text-destructive">Passwords do not match.</p>
          )}
        </div>

        <Button type="submit" variant="outline" size="lg" className="h-10 gap-2" disabled={loading}>
          {loading && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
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

export function VerifyEmailForm({
  registeredRole,
}: {
  registeredRole?: 'student' | 'tutor'
}) {
  const router = useRouter()
  const {
    firebaseUser,
    authReady,
    profileError,
    profileSyncing,
    resendVerificationEmail,
    refreshVerificationAndSync,
    retryProfileSync,
    signOutFirebase,
  } = useFirebase()
  const [statusMessage, setStatusMessage] = useState('')
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const [resending, setResending] = useState(false)
  const [cooldownSec, setCooldownSec] = useState(0)

  useEffect(() => {
    if (cooldownSec <= 0) return
    const timer = setTimeout(() => setCooldownSec((prev) => Math.max(0, prev - 1)), 1000)
    return () => clearTimeout(timer)
  }, [cooldownSec])

  async function handleCheckVerification() {
    if (checking) return
    setError('')
    setStatusMessage('')
    setChecking(true)
    try {
      const { verified, session } = await refreshVerificationAndSync()
      if (!verified) {
        setStatusMessage(
          'Your email is not verified yet. Please click the verification link in your inbox (or spam folder), then click this button again.',
        )
        setChecking(false)
        return
      }
      if (session) {
        const dest = resolvePostAuthDestination(
          session.user.activeRole,
          undefined,
          session.hasTutorApplication || registeredRole === 'tutor',
          session.isVerifiedTutor,
        )
        router.replace(dest)
        return
      }
      router.replace(registeredRole === 'tutor' ? '/tutor/application' : '/student/dashboard')
    } catch (err) {
      const friendly = getFriendlyFirebaseAuthMessage(err, 'verify')
      setError(friendly || 'Unable to check verification status right now.')
      setChecking(false)
    }
  }

  async function handleResend() {
    if (resending || cooldownSec > 0) return
    setError('')
    setStatusMessage('')
    setResending(true)
    try {
      await resendVerificationEmail()
      setStatusMessage('A fresh verification link has been sent to your email address.')
      setCooldownSec(60)
    } catch (err) {
      const friendly = getFriendlyFirebaseAuthMessage(err, 'verify')
      setError(friendly || 'Unable to resend verification email right now.')
    } finally {
      setResending(false)
    }
  }

  async function handleRetryProfile() {
    setError('')
    try {
      const session = await retryProfileSync()
      if (session && session.user.emailVerified) {
        const dest = resolvePostAuthDestination(
          session.user.roles,
          undefined,
          session.hasTutorApplication,
          session.isVerifiedTutor,
        )
        router.replace(dest)
      } else {
        setStatusMessage('Your profile record is now saved. Verify your email link to continue.')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile right now. Please try again.')
    }
  }

  async function handleSignOut() {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {})
    await signOutFirebase().catch(() => {})
    router.replace('/login')
    router.refresh()
  }

  return (
    <div className="flex flex-col gap-6 rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
      <div className="flex flex-col items-center gap-2 text-center">
        <div className="flex size-12 items-center justify-center rounded-full bg-brand-royal/10 text-brand-royal">
          <MailCheck className="size-6" aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-bold">Verify your email address</h1>
        <p className="text-sm text-muted-foreground">
          {firebaseUser?.email
            ? `We sent a verification link to ${firebaseUser.email}. Verify your email to activate your ${registeredRole === 'tutor' ? 'tutor onboarding' : 'Nexus E-Learning'} account.`
            : 'Open the verification link sent to your email address to activate your Nexus E-Learning account.'}
        </p>
      </div>

      {profileError && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 text-sm text-amber-900 dark:text-amber-200"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{profileError}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRetryProfile}
            disabled={profileSyncing}
            className="w-fit gap-2"
          >
            {profileSyncing && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
            Retry profile setup
          </Button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {statusMessage && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-brand-royal/30 bg-brand-royal/10 p-3 text-sm text-foreground"
        >
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand-royal" aria-hidden="true" />
          <span>{statusMessage}</span>
        </div>
      )}

      {!authReady ? (
        <div className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Checking account status...
        </div>
      ) : firebaseUser ? (
        <div className="flex flex-col gap-3">
          <Button
            type="button"
            size="lg"
            className="h-10 gap-2"
            disabled={checking || profileSyncing}
            onClick={handleCheckVerification}
          >
            {checking ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="size-4" aria-hidden="true" />
            )}
            {checking ? 'Checking verification...' : "I've verified my email"}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="lg"
            className="h-10"
            disabled={resending || cooldownSec > 0}
            onClick={handleResend}
          >
            {resending
              ? 'Sending link...'
              : cooldownSec > 0
                ? `Resend email available in ${cooldownSec}s`
                : 'Resend verification email'}
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-2 text-muted-foreground"
            onClick={handleSignOut}
          >
            <LogOut className="size-4" aria-hidden="true" />
            Sign out or use a different email
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3 text-center">
          <p className="text-sm text-muted-foreground">
            Sign in with your registered email and password to resend or confirm your verification link.
          </p>
          <Link href="/login" className="inline-flex h-10 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground">
            Go to sign in
          </Link>
        </div>
      )}
    </div>
  )
}

export function ForgotPasswordForm() {
  const { sendPasswordReset } = useFirebase()
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [devToken, setDevToken] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setMessage('')
    setDevToken('')
    if (!isValidEmailFormat(email)) {
      setError('Please enter a valid email address.')
      return
    }

    setLoading(true)
    try {
      try {
        await sendPasswordReset(email)
        setMessage(
          'If an account matches that email, a password reset link has been sent. Please check your inbox and spam folder.',
        )
      } catch (fbErr) {
        const res = await fetch('/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email.trim() }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          const friendly = getFriendlyFirebaseAuthMessage(fbErr, 'reset')
          setError(friendly || data.error || 'Unable to send recovery instructions.')
          return
        }
        setMessage(
          data.message ||
            'If an account matches that email, reset instructions have been issued.',
        )
        if (data.resetToken) setDevToken(data.resetToken)
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex flex-col gap-6 rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
      <div className="flex flex-col gap-1.5 text-center">
        <h1 className="text-2xl font-bold">Reset your password</h1>
        <p className="text-sm text-muted-foreground">
          Enter your account email to receive a password reset link.
        </p>
      </div>
      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {message && (
        <div role="status" className="flex flex-col gap-2 rounded-lg border border-success/30 bg-success/10 p-3 text-sm">
          <div className="flex items-start gap-2 font-medium text-success">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{message}</span>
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
      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="fp-email" className="text-sm font-medium">
            Email
          </label>
          <input
            id="fp-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          />
        </div>
        <Button type="submit" size="lg" className="h-10 gap-2" disabled={loading}>
          {loading && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
          {loading ? 'Sending...' : 'Send recovery link'}
        </Button>
      </form>
      <Link href="/login" className="text-center text-sm font-medium text-brand-royal hover:underline">
        Back to sign in
      </Link>
    </div>
  )
}

export function ResetPasswordForm({
  initialToken = '',
  oobCode = '',
  mode = '',
}: {
  initialToken?: string
  oobCode?: string
  mode?: string
}) {
  const router = useRouter()
  const { confirmPasswordResetCode } = useFirebase()
  const [token, setToken] = useState(initialToken)
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [loading, setLoading] = useState(false)

  const isFirebaseCodeMode = Boolean(oobCode && (!mode || mode === 'resetPassword'))

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')

    const pwChecks = evaluatePassword(password)
    if (!pwChecks.isAcceptable) {
      setError('New password must be at least 8 characters and include letters and at least 1 number.')
      return
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    setLoading(true)
    try {
      if (isFirebaseCodeMode) {
        await confirmPasswordResetCode(oobCode, password)
        setDone(true)
        setTimeout(() => router.push('/login'), 1400)
        return
      }

      if (!token.trim()) {
        setError('Reset token is required. Use the reset link sent to your email.')
        return
      }
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token.trim(), password }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || 'Reset failed.')
        return
      }
      setDone(true)
      setTimeout(() => router.push('/login'), 1400)
    } catch (err) {
      const friendly = getFriendlyFirebaseAuthMessage(err, 'reset')
      setError(friendly || 'Unable to reset password. Request a new recovery link and try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex flex-col gap-6 rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
      <div className="flex flex-col gap-1.5 text-center">
        <h1 className="text-2xl font-bold">Choose a new password</h1>
        <p className="text-sm text-muted-foreground">
          {isFirebaseCodeMode
            ? 'Set a strong new password for your Nexus E-Learning account.'
            : 'Enter your recovery token and a strong new password.'}
        </p>
      </div>
      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {done && (
        <div role="status" className="flex items-center gap-2 rounded-lg bg-success/10 p-3 text-sm text-success">
          <KeyRound className="size-4 shrink-0" aria-hidden="true" />
          Password updated! Redirecting to sign in...
        </div>
      )}
      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        {!isFirebaseCodeMode && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="rp-token" className="text-sm font-medium">
              Reset token
            </label>
            <input
              id="rp-token"
              type="text"
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
              className="h-10 rounded-lg border border-input bg-background px-3 font-mono text-sm"
            />
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="rp-password" className="text-sm font-medium">
            New password
          </label>
          <div className="relative">
            <input
              id="rp-password"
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
          <PasswordStrengthChecklist password={password} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="rp-confirm-password" className="text-sm font-medium">
            Confirm new password
          </label>
          <input
            id="rp-confirm-password"
            type={showPassword ? 'text' : 'password'}
            required
            minLength={8}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          />
          {confirmPassword && confirmPassword !== password && (
            <p className="text-xs text-destructive">Passwords do not match.</p>
          )}
        </div>
        <Button type="submit" size="lg" className="h-10 gap-2" disabled={loading || done}>
          {loading && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
          {loading ? 'Updating...' : 'Update password'}
        </Button>
      </form>
      <Link href="/login" className="text-center text-sm font-medium text-brand-royal hover:underline">
        Back to sign in
      </Link>
    </div>
  )
}
