'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import {
  Award,
  BarChart3,
  Bell,
  BookOpen,
  CalendarClock,
  CheckCheck,
  ClipboardCheck,
  Compass,
  CreditCard,
  FileBadge2,
  FileCheck2,
  FileText,
  FolderLock,
  GraduationCap,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  Percent,
  Receipt,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  UserCheck,
  Users,
  Video,
  Wallet,
  X,
} from 'lucide-react'
import { useFirebase } from '@/components/firebase/firebase-provider'
import { Logo } from '@/components/site/logo'
import { ThemeToggle } from '@/components/site/theme-toggle'
import { Button } from '@/components/ui/button'
import type { AppRole, NotificationItem } from '@/lib/types'
import { cn } from '@/lib/utils'

export type NavItem = {
  href: string
  label: string
  icon: string
}

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  LayoutDashboard,
  BookOpen,
  Video,
  FileText,
  ClipboardCheck,
  FileCheck2,
  FileBadge2,
  Award,
  HelpCircle,
  MessageSquare,
  Settings,
  UserCheck,
  GraduationCap,
  Users,
  CalendarClock,
  FolderLock,
  Sparkles,
  Wallet,
  Megaphone,
  ShieldCheck,
  CreditCard,
  Percent,
  Receipt,
  Star,
  ShieldAlert,
  BarChart3,
  Compass,
}

export const STUDENT_NAV: NavItem[] = [
  { href: '/student/dashboard', label: 'Overview', icon: 'LayoutDashboard' },
  { href: '/student/courses', label: 'My Courses', icon: 'BookOpen' },
  { href: '/student/classes', label: 'Live Classes', icon: 'Video' },
  { href: '/student/materials', label: 'Materials & Videos', icon: 'FolderLock' },
  { href: '/student/assessments', label: 'Assessments', icon: 'ClipboardCheck' },
  { href: '/student/results', label: 'Results', icon: 'FileCheck2' },
  { href: '/student/certificates', label: 'Certificates', icon: 'FileBadge2' },
  { href: '/student/achievements', label: 'Achievements', icon: 'Award' },
  { href: '/student/questions', label: 'Q&A', icon: 'HelpCircle' },
  { href: '/student/messages', label: 'Announcements & Chat', icon: 'MessageSquare' },
  { href: '/student/settings', label: 'Profile & Settings', icon: 'Settings' },
]

export const TUTOR_NAV: NavItem[] = [
  { href: '/tutor/dashboard', label: 'Overview', icon: 'LayoutDashboard' },
  { href: '/tutor/profile', label: 'Public Profile', icon: 'GraduationCap' },
  { href: '/tutor/courses', label: 'Courses', icon: 'BookOpen' },
  { href: '/tutor/students', label: 'Enrolled Students', icon: 'Users' },
  { href: '/tutor/classes', label: 'Live Classes', icon: 'Video' },
  { href: '/tutor/content', label: 'Content & Videos', icon: 'FolderLock' },
  { href: '/tutor/assessments', label: 'Assessments & AI', icon: 'Sparkles' },
  { href: '/tutor/question-bank', label: 'Question Bank', icon: 'FileText' },
  { href: '/tutor/marking', label: 'Marking Supervision', icon: 'ClipboardCheck' },
  { href: '/tutor/results', label: 'Published Results', icon: 'FileCheck2' },
  { href: '/tutor/earnings', label: 'Earnings & Agreement', icon: 'Wallet' },
  { href: '/tutor/announcements', label: 'Announcements', icon: 'Megaphone' },
  { href: '/tutor/messages', label: 'Q&A & Admin Chat', icon: 'MessageSquare' },
  { href: '/tutor/settings', label: 'Settings', icon: 'Settings' },
]

export const ADMIN_NAV: NavItem[] = [
  { href: '/admin/dashboard', label: 'Overview', icon: 'LayoutDashboard' },
  { href: '/admin/tutor-applications', label: 'Tutor Verification', icon: 'UserCheck' },
  { href: '/admin/tutors', label: 'Approved Tutors', icon: 'GraduationCap' },
  { href: '/admin/courses', label: 'Course Approval', icon: 'BookOpen' },
  { href: '/admin/students', label: 'Students', icon: 'Users' },
  { href: '/admin/users', label: 'User Access', icon: 'ShieldCheck' },
  { href: '/admin/payments', label: 'Payments & Refunds', icon: 'CreditCard' },
  { href: '/admin/commissions', label: 'Commissions', icon: 'Percent' },
  { href: '/admin/payouts', label: 'Weekly Payouts', icon: 'Wallet' },
  { href: '/admin/subscriptions', label: 'Subscriptions', icon: 'Receipt' },
  { href: '/admin/assessments', label: 'Exam Oversight', icon: 'ClipboardCheck' },
  { href: '/admin/results', label: 'Results Supervision', icon: 'FileCheck2' },
  { href: '/admin/certificates', label: 'Certificates', icon: 'FileBadge2' },
  { href: '/admin/rewards', label: 'Rewards & Tokens', icon: 'Award' },
  { href: '/admin/reviews', label: 'Ratings & Reviews', icon: 'Star' },
  { href: '/admin/complaints', label: 'Complaints & Reports', icon: 'ShieldAlert' },
  { href: '/admin/messages', label: 'Tutor Support Chat', icon: 'MessageSquare' },
  { href: '/admin/analytics', label: 'Analytics', icon: 'BarChart3' },
  { href: '/admin/audit-logs', label: 'Audit Logs', icon: 'FileText' },
  { href: '/admin/settings', label: 'Platform Settings', icon: 'Settings' },
]

export function DashboardShell({
  role,
  userName,
  userEmail,
  userRoles = [],
  notifications: initialNotifications,
  children,
}: {
  role: AppRole
  userName: string
  userEmail: string
  userRoles?: AppRole[]
  notifications: NotificationItem[]
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const router = useRouter()
  const { authStatus, firebaseUser, signOutFirebase } = useFirebase()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [notifications, setNotifications] = useState(initialNotifications)
  const [switchingRole, setSwitchingRole] = useState(false)

  useEffect(() => {
    if (authStatus === 'ready' && firebaseUser && !firebaseUser.emailVerified && role !== 'admin') {
      router.replace('/verify-email')
    }
  }, [authStatus, firebaseUser, role, router])

  const navItems = role === 'admin' ? ADMIN_NAV : role === 'tutor' ? TUTOR_NAV : STUDENT_NAV
  const roleLabel =
    role === 'admin' ? 'Administrator Console' : role === 'tutor' ? 'Tutor Portal' : 'Student Portal'
  const unreadCount = notifications.filter((n) => !n.readAt).length

  async function markAllRead() {
    await fetch('/api/notifications', { method: 'PATCH' })
    setNotifications((prev) => prev.map((n) => ({ ...n, readAt: n.readAt || new Date().toISOString() })))
  }

  async function handleSwitchRole(targetRole: AppRole) {
    if (switchingRole || targetRole === role) return
    setSwitchingRole(true)
    try {
      const res = await fetch('/api/auth/switch-role', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: targetRole }),
      })
      if (res.ok) {
        router.push(
          targetRole === 'admin'
            ? '/admin/dashboard'
            : targetRole === 'tutor'
              ? '/tutor/dashboard'
              : '/student/dashboard',
        )
        router.refresh()
        return
      }
    } finally {
      setSwitchingRole(false)
    }
  }

  async function handleLogout() {
    await signOutFirebase().catch(() => {})
    await fetch('/api/auth/logout', { method: 'POST' })
    router.replace('/login')
    router.refresh()
  }

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center justify-between border-b px-4">
        <Logo />
        <button
          type="button"
          className="inline-flex size-9 items-center justify-center rounded-md lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-label="Close navigation"
        >
          <X className="size-5" />
        </button>
      </div>
      <div className="border-b px-4 py-3">
        <p className="text-xs font-medium text-muted-foreground">{roleLabel}</p>
        <p className="truncate text-sm font-semibold">{userName}</p>
      </div>
      <nav aria-label={roleLabel} className="flex-1 overflow-y-auto px-3 py-4">
        <ul className="flex flex-col gap-1">
          {navItems.map((item) => {
            const Icon = ICONS[item.icon] || LayoutDashboard
            const active = pathname === item.href || (item.href !== `/${role}/dashboard` && pathname.startsWith(`${item.href}/`))
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={() => setSidebarOpen(false)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors',
                    active
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  <Icon className="size-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>
      <div className="flex flex-col gap-1 border-t p-3">
        {userRoles.includes('admin') && role !== 'admin' && (
          <button
            type="button"
            disabled={switchingRole}
            onClick={() => handleSwitchRole('admin')}
            className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium text-brand-royal hover:bg-muted"
          >
            <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />
            Switch to Admin Console
          </button>
        )}
        <Link
          href="/explore"
          className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Compass className="size-4 shrink-0" aria-hidden="true" />
          Browse Marketplace
        </Link>
        <button
          type="button"
          onClick={handleLogout}
          className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <LogOut className="size-4 shrink-0" aria-hidden="true" />
          Sign out
        </button>
      </div>
    </div>
  )

  return (
    <div className="flex min-h-dvh bg-background">
      <aside className="hidden w-64 shrink-0 border-r bg-sidebar lg:block">{sidebarContent}</aside>

      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-72 border-r bg-sidebar shadow-xl">{sidebarContent}</div>
          <button
            type="button"
            aria-label="Close overlay"
            className="flex-1 bg-black/40"
            onClick={() => setSidebarOpen(false)}
          />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b bg-background/90 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="inline-flex size-10 items-center justify-center rounded-lg border bg-card lg:hidden"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu className="size-5" />
            </button>
            <div className="flex flex-col">
              <span className="text-xs text-muted-foreground">{roleLabel}</span>
              <span className="text-sm font-semibold">
                {navItems.find((i) => pathname === i.href || pathname.startsWith(`${i.href}/`))?.label || 'Workspace'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            <div className="relative">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="relative size-9"
                aria-label="Notifications"
                aria-expanded={notifOpen}
                onClick={() => setNotifOpen((v) => !v)}
              >
                <Bell className="size-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </Button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border bg-popover p-3 shadow-lg sm:w-96">
                  <div className="flex items-center justify-between border-b pb-2">
                    <span className="text-sm font-semibold">Notifications</span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={markAllRead}
                        className="flex items-center gap-1 text-xs font-medium text-brand-royal hover:underline"
                      >
                        <CheckCheck className="size-3.5" aria-hidden="true" />
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="mt-2 flex max-h-80 flex-col gap-2 overflow-y-auto">
                    {notifications.length ? (
                      notifications.slice(0, 10).map((n) => (
                        <div
                          key={n.id}
                          className={cn(
                            'flex flex-col gap-1 rounded-lg p-2.5 text-xs',
                            n.readAt ? 'bg-muted/30 text-muted-foreground' : 'bg-secondary/70 text-foreground',
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold">{n.title}</span>
                            <span className="text-[10px] text-muted-foreground">
                              {new Date(n.createdAt).toLocaleDateString('en-KE')}
                            </span>
                          </div>
                          <p className="leading-relaxed text-muted-foreground">{n.body}</p>
                          {n.link && (
                            <Link
                              href={n.link}
                              onClick={() => setNotifOpen(false)}
                              className="self-start font-medium text-brand-royal hover:underline"
                            >
                              Open
                            </Link>
                          )}
                        </div>
                      ))
                    ) : (
                      <p className="py-6 text-center text-xs text-muted-foreground">No notifications yet.</p>
                    )}
                  </div>
                </div>
              )}
            </div>
            <div className="hidden text-right sm:block">
              <p className="text-xs font-medium">{userName}</p>
              <p className="text-[11px] text-muted-foreground">{userEmail}</p>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  )
}

export function TutorVerificationShell({
  userName,
  userEmail,
  notifications: initialNotifications,
  children,
}: {
  userName: string
  userEmail: string
  notifications: NotificationItem[]
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const router = useRouter()
  const { authStatus, firebaseUser, signOutFirebase } = useFirebase()
  const [notifOpen, setNotifOpen] = useState(false)
  const [notifications, setNotifications] = useState(initialNotifications)
  const unreadCount = notifications.filter((n) => !n.readAt).length
  const isSupportView = pathname.startsWith('/tutor/messages')

  useEffect(() => {
    if (authStatus === 'ready' && firebaseUser && !firebaseUser.emailVerified) {
      router.replace('/verify-email')
    }
  }, [authStatus, firebaseUser, router])

  async function markAllRead() {
    await fetch('/api/notifications', { method: 'PATCH' })
    setNotifications((prev) => prev.map((n) => ({ ...n, readAt: n.readAt || new Date().toISOString() })))
  }

  async function handleLogout() {
    await signOutFirebase().catch(() => {})
    await fetch('/api/auth/logout', { method: 'POST' })
    router.replace('/login')
    router.refresh()
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Logo />
            <span className="hidden h-5 w-px bg-border sm:inline-block" aria-hidden="true" />
            <div className="hidden flex-col sm:flex">
              <span className="text-[11px] font-medium text-muted-foreground">Independent Onboarding</span>
              <span className="text-xs font-semibold">Educator Verification</span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {isSupportView && (
              <Link
                href="/tutor/application"
                className="rounded-lg border bg-card px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 hover:bg-muted"
              >
                Back to Verification
              </Link>
            )}
            <Link
              href="/explore"
              className="hidden items-center gap-1.5 rounded-lg border bg-card px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 text-muted-foreground hover:bg-muted hover:text-foreground sm:inline-flex"
            >
              <Compass className="size-3.5" aria-hidden="true" />
              Marketplace
            </Link>
            <ThemeToggle />
            <div className="relative">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="relative size-9"
                aria-label="Notifications"
                aria-expanded={notifOpen}
                onClick={() => setNotifOpen((v) => !v)}
              >
                <Bell className="size-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </Button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border bg-popover p-3 shadow-lg sm:w-96">
                  <div className="flex items-center justify-between border-b pb-2">
                    <span className="text-sm font-semibold">Notifications</span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={markAllRead}
                        className="flex items-center gap-1 text-xs font-medium text-brand-royal hover:underline"
                      >
                        <CheckCheck className="size-3.5" aria-hidden="true" />
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="mt-2 flex max-h-80 flex-col gap-2 overflow-y-auto">
                    {notifications.length ? (
                      notifications.slice(0, 10).map((n) => (
                        <div
                          key={n.id}
                          className={cn(
                            'flex flex-col gap-1 rounded-lg p-2.5 text-xs',
                            n.readAt ? 'bg-muted/30 text-muted-foreground' : 'bg-secondary/70 text-foreground',
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold">{n.title}</span>
                            <span className="text-[10px] text-muted-foreground">
                              {new Date(n.createdAt).toLocaleDateString('en-KE')}
                            </span>
                          </div>
                          <p className="leading-relaxed text-muted-foreground">{n.body}</p>
                        </div>
                      ))
                    ) : (
                      <p className="py-6 text-center text-xs text-muted-foreground">No notifications yet.</p>
                    )}
                  </div>
                </div>
              )}
            </div>
            <div className="hidden text-right md:block">
              <p className="text-xs font-medium">{userName}</p>
              <p className="text-[11px] text-muted-foreground">{userEmail}</p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 whitespace-nowrap shrink-0"
              onClick={handleLogout}
            >
              <LogOut className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Sign out</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-8">{children}</main>
    </div>
  )
}
