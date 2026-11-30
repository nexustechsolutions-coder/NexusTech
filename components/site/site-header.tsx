'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useState } from 'react'
import { Menu, X } from 'lucide-react'
import { useFirebase } from '@/components/firebase/firebase-provider'
import { Button, buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { Logo } from './logo'
import { ThemeToggle } from './theme-toggle'

const NAV = [
  { href: '/', label: 'Home' },
  { href: '/explore', label: 'Explore Courses' },
  { href: '/tutors', label: 'Find Tutors' },
  { href: '/verify-certificate', label: 'Verify Certificate' },
  { href: '/about', label: 'About Us' },
]

export type HeaderUser = {
  fullName: string
  activeRole: 'student' | 'tutor' | 'admin'
  hasTutorApplication?: boolean
  isVerifiedTutor?: boolean
} | null

function dashboardPath(user: NonNullable<HeaderUser>) {
  if (user.activeRole === 'admin') return '/admin/dashboard'
  if (user.isVerifiedTutor) return '/tutor/dashboard'
  if (user.activeRole === 'tutor' || user.hasTutorApplication) return '/tutor/application'
  return '/student/dashboard'
}

export function SiteHeader({ currentUser = null }: { currentUser?: HeaderUser }) {
  const pathname = usePathname()
  const router = useRouter()
  const { signOutFirebase } = useFirebase()
  const [open, setOpen] = useState(false)

  async function handleLogout() {
    await signOutFirebase().catch(() => {})
    await fetch('/api/auth/logout', { method: 'POST' })
    setOpen(false)
    router.refresh()
  }

  return (
    <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Logo />
        <nav aria-label="Main" className="hidden items-center gap-1 lg:flex">
          {NAV.map((item) => {
            const active = item.href === pathname
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground',
                  active && 'text-foreground',
                )}
              >
                {item.label}
              </Link>
            )
          })}
        </nav>
        <div className="hidden items-center gap-2 lg:flex">
          <ThemeToggle />
          {currentUser ? (
            <>
              <Link
                href={dashboardPath(currentUser)}
                className={buttonVariants({ size: 'lg', className: 'px-4 whitespace-nowrap' })}
              >
                {currentUser.activeRole === 'admin'
                  ? 'Admin Console'
                  : currentUser.isVerifiedTutor
                    ? 'Tutor Portal'
                    : currentUser.activeRole === 'tutor' || currentUser.hasTutorApplication
                      ? 'Tutor Application'
                      : 'Student Portal'}
              </Link>
              <Button variant="ghost" size="lg" onClick={handleLogout}>
                Sign out
              </Button>
            </>
          ) : (
            <>
              <Link href="/login" className={buttonVariants({ variant: 'ghost', size: 'lg' })}>
                Login
              </Link>
              <Link href="/become-a-tutor" className={buttonVariants({ variant: 'outline', size: 'lg' })}>
                Become a Tutor
              </Link>
              <Link href="/register" className={buttonVariants({ size: 'lg', className: 'px-4 whitespace-nowrap' })}>
                Student Sign Up
              </Link>
            </>
          )}
        </div>
        <div className="flex items-center gap-1 lg:hidden">
          <ThemeToggle />
          <button
            type="button"
            className="inline-flex size-10 items-center justify-center rounded-md"
            aria-expanded={open}
            aria-controls="mobile-nav"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
            <span className="sr-only">{open ? 'Close menu' : 'Open menu'}</span>
          </button>
        </div>
      </div>
      {open && (
        <nav id="mobile-nav" aria-label="Mobile" className="border-t px-4 pb-4 lg:hidden">
          <ul className="flex flex-col py-2">
            {NAV.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={() => setOpen(false)}
                  className="block rounded-md px-2 py-3 text-sm font-medium hover:bg-muted"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
          {currentUser ? (
            <div className="flex flex-col gap-2">
              <Link
                href={dashboardPath(currentUser)}
                onClick={() => setOpen(false)}
                className={buttonVariants({ size: 'lg' })}
              >
                Open Portal ({currentUser.fullName})
              </Link>
              <Button variant="outline" size="lg" onClick={handleLogout}>
                Sign out
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <Link href="/become-a-tutor" onClick={() => setOpen(false)} className={buttonVariants({ variant: 'outline', size: 'lg' })}>
                Become a Tutor
              </Link>
              <div className="flex gap-2">
                <Link href="/login" onClick={() => setOpen(false)} className={buttonVariants({ variant: 'secondary', size: 'lg', className: 'flex-1' })}>
                  Login
                </Link>
                <Link href="/register" onClick={() => setOpen(false)} className={buttonVariants({ size: 'lg', className: 'flex-1' })}>
                  Student Sign Up
                </Link>
              </div>
            </div>
          )}
        </nav>
      )}
    </header>
  )
}
