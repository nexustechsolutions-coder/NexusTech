import { cn } from '@/lib/utils'

const TONES = [
  'bg-primary text-primary-foreground',
  'bg-brand-royal text-white',
  'bg-brand-teal text-white',
]

export function TutorAvatar({ name, size = 'md' }: { name: string; size?: 'md' | 'lg' }) {
  const initials = name
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
  const tone = TONES[name.length % TONES.length]

  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full font-heading font-semibold',
        size === 'lg' ? 'size-20 text-2xl' : 'size-12 text-base',
        tone,
      )}
    >
      {initials}
    </span>
  )
}
