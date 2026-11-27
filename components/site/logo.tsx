import Link from 'next/link'
import { cn } from '@/lib/utils'

export function Logo({ className, inverted = false }: { className?: string; inverted?: boolean }) {
  return (
    <Link href="/" className={cn('flex items-center gap-3', className)} aria-label="Nexus E-Learning home">
      <span
        aria-hidden="true"
        className="flex size-9 items-center justify-center rounded-xl bg-primary font-heading text-lg font-bold text-primary-foreground shadow-[0_4px_14px_-4px] shadow-primary/60 ring-1 ring-inset ring-white/20"
      >
        N
      </span>
      <span className="flex flex-col leading-none">
        <span className={cn('font-heading text-lg font-bold', inverted ? 'text-white' : 'text-foreground')}>
          Nexus
        </span>
        <span
          className={cn(
            'font-mono text-[10px] uppercase tracking-[0.3em]',
            inverted ? 'text-white/70' : 'text-muted-foreground',
          )}
        >
          E-Learning
        </span>
      </span>
    </Link>
  )
}
