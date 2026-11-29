import Image from 'next/image'
import Link from 'next/link'
import { ArrowRight, BadgeCheck, ShieldCheck, Smartphone } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { SearchBar } from '@/components/marketplace/search-bar'

const TRUST = [
  { icon: BadgeCheck, label: 'Verified tutors' },
  { icon: ShieldCheck, label: 'M-Pesa & card payments' },
  { icon: Smartphone, label: 'Fast on any phone' },
]

export function Hero() {
  return (
    <section className="relative isolate overflow-hidden border-b">
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-20 bg-[linear-gradient(to_right,var(--border)_1px,transparent_1px),linear-gradient(to_bottom,var(--border)_1px,transparent_1px)] bg-[size:72px_72px] opacity-50 [mask-image:linear-gradient(to_right,black,transparent_60%)]"
      />
      <div className="absolute inset-y-0 right-0 -z-10 w-full lg:w-[62%]">
        <Image
          src="/images/hero-student.png"
          alt=""
          fill
          priority
          sizes="(min-width: 1024px) 62vw, 100vw"
          className="object-cover object-right opacity-35 lg:opacity-100 dark:opacity-25 lg:dark:opacity-90"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-background via-background/70 to-transparent"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-background via-transparent to-background/40"
        />
      </div>

      <div className="mx-auto flex max-w-7xl flex-col gap-8 px-4 py-20 sm:px-6 lg:min-h-[640px] lg:justify-center lg:px-8 lg:py-28">
        <p className="font-mono text-xs uppercase tracking-[0.3em] text-muted-foreground">
          Built for Kenyan learners
        </p>
        <h1 className="max-w-4xl text-5xl font-extrabold leading-[0.95] tracking-tighter text-foreground sm:text-6xl lg:text-7xl xl:text-8xl">
          Learn without limits,
          <span className="block text-primary">with the right tutors.</span>
        </h1>
        <p className="max-w-xl text-pretty text-lg leading-relaxed text-muted-foreground">
          One secure marketplace for verified tutors, interactive courses, live classes and
          certificates. Clear on any screen, in any light.
        </p>
        <div className="w-full max-w-xl">
          <SearchBar />
        </div>
        <div className="flex flex-wrap gap-3">
          <Link
            href="/register"
            className={buttonVariants({
              size: 'lg',
              className: 'h-12 rounded-xl px-6 text-base shadow-lg shadow-primary/30',
            })}
          >
            Create student account
            <ArrowRight data-icon="inline-end" aria-hidden="true" />
          </Link>
          <Link
            href="/become-a-tutor"
            className={buttonVariants({
              variant: 'outline',
              size: 'lg',
              className: 'h-12 rounded-xl bg-background/60 px-6 text-base backdrop-blur',
            })}
          >
            Apply as a tutor
          </Link>
        </div>
        <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
          {TRUST.map(({ icon: Icon, label }) => (
            <li key={label} className="flex items-center gap-2">
              <Icon className="size-4 text-primary" aria-hidden="true" />
              {label}
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
