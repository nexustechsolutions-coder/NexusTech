import Link from 'next/link'
import { Logo } from './logo'

const COLUMNS = [
  {
    title: 'Learn',
    links: [
      { href: '/explore', label: 'Explore Courses' },
      { href: '/tutors', label: 'Find Tutors' },
      { href: '/verify-certificate', label: 'Verify Certificate' },
      { href: '/register', label: 'Create Student Account' },
    ],
  },
  {
    title: 'Teach',
    links: [
      { href: '/register/tutor', label: 'Create Tutor Account' },
      { href: '/become-a-tutor', label: 'Tutor Requirements' },
      { href: '/#how-it-works', label: 'How It Works' },
      { href: '/login', label: 'Tutor Login' },
    ],
  },
  {
    title: 'Company',
    links: [
      { href: '/about', label: 'About Us' },
      { href: '/terms', label: 'Terms of Service' },
      { href: '/privacy', label: 'Privacy Policy' },
      { href: '/contact', label: 'Contact Support' },
    ],
  },
]

export function SiteFooter() {
  return (
    <footer className="bg-brand-navy text-white">
      <div className="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-14 sm:px-6 lg:flex-row lg:justify-between lg:px-8">
        <div className="flex max-w-sm flex-col gap-4">
          <Logo inverted />
          <p className="text-sm leading-relaxed text-white/70">
            A trusted marketplace connecting students with verified tutors for courses, live classes,
            examinations and recognised certificates.
          </p>
          <address className="text-sm not-italic leading-relaxed text-white/70">
            Nairobi, Kenya
            <br />
            <a href="mailto:support@nexus-elearning.example" className="underline-offset-4 hover:underline">
              support@nexus-elearning.example
            </a>
          </address>
        </div>
        <div className="grid grid-cols-2 gap-8 sm:grid-cols-3">
          {COLUMNS.map((col) => (
            <div key={col.title} className="flex flex-col gap-3">
              <h2 className="text-sm font-semibold">{col.title}</h2>
              <ul className="flex flex-col gap-2">
                {col.links.map((l) => (
                  <li key={l.label}>
                    <Link href={l.href} className="text-sm text-white/70 transition-colors hover:text-white">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
      <div className="border-t border-white/10">
        <p className="mx-auto max-w-7xl px-4 py-6 text-xs text-white/60 sm:px-6 lg:px-8">
          {'© 2026 Nexus E-Learning. All rights reserved.'}
        </p>
      </div>
    </footer>
  )
}
