import { Search } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'

export function SearchBar({
  action = '/explore',
  defaultValue,
  placeholder = 'Search courses, subjects or tutors',
}: {
  action?: string
  defaultValue?: string
  placeholder?: string
}) {
  return (
    <form action={action} role="search" className="flex w-full items-center gap-2 rounded-xl border bg-card p-2 shadow-sm">
      <label htmlFor="site-search" className="sr-only">
        Search
      </label>
      <Search className="ml-2 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <input
        id="site-search"
        name="q"
        type="search"
        defaultValue={defaultValue}
        placeholder={placeholder}
        className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
      />
      <button type="submit" className={buttonVariants({ size: 'lg', className: 'h-10 px-5' })}>
        Search
      </button>
    </form>
  )
}
