import Link from 'next/link'
import { buttonVariants } from '@/components/ui/button'

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center">
      <p className="text-sm font-semibold text-brand-teal">404</p>
      <h1 className="text-3xl font-bold">Page not found</h1>
      <p className="max-w-sm text-muted-foreground">
        The tutor, course or page you are looking for does not exist or is no longer published.
      </p>
      <Link href="/" className={buttonVariants({ size: 'lg' })}>
        Go to homepage
      </Link>
    </main>
  )
}
