import Link from 'next/link'
import { Atom, Briefcase, Calculator, Code2, Landmark, Languages, type LucideIcon } from 'lucide-react'
import { SectionHeading } from '@/components/site/section-heading'
import { getSubjects } from '@/lib/catalog'

const ICONS: Record<string, LucideIcon> = {
  mathematics: Calculator,
  sciences: Atom,
  languages: Languages,
  'computer-science': Code2,
  business: Briefcase,
  humanities: Landmark,
}

export function PopularSubjects() {
  return (
    <section aria-labelledby="subjects-heading" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
      <SectionHeading
        id="subjects-heading"
        eyebrow="Popular subjects"
        title="Find expert help in every subject"
        description="From primary foundations to professional skills, browse courses taught by verified educators."
      />
      <ul className="mt-10 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
        {getSubjects().map((s) => {
          const Icon = ICONS[s.slug] ?? Calculator
          return (
            <li key={s.slug}>
              <Link
                href={`/explore?subject=${encodeURIComponent(s.name)}`}
                className="flex h-full flex-col gap-3 rounded-xl border bg-card p-5 transition-colors hover:border-brand-royal/40 hover:bg-secondary"
              >
                <span className="flex size-10 items-center justify-center rounded-lg bg-secondary text-brand-royal">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <span className="font-semibold">{s.name}</span>
                <span className="text-sm text-muted-foreground">{s.courseCount} courses</span>
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
