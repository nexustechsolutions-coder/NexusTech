import Link from 'next/link'
import { CalendarClock, Users } from 'lucide-react'
import { formatKes, getTutor, type Course } from '@/lib/catalog'

export function CourseCard({ course }: { course: Course }) {
  const tutor = getTutor(course.tutorId)
  const lowest = course.plans.length ? Math.min(...course.plans.map((p) => p.priceKes)) : 0

  return (
    <article className="group relative flex h-full flex-col gap-3 rounded-xl border bg-card p-5 shadow-xs transition-shadow hover:shadow-md">
      <div className="flex items-center justify-between gap-2">
        <span className="rounded-md bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">
          {course.subject}
        </span>
        <span className="text-xs text-muted-foreground">{course.level}</span>
      </div>
      <h3 className="text-lg font-semibold leading-snug">
        <Link href={`/courses/${course.id}`} className="after:absolute after:inset-0 focus-visible:outline-none">
          {course.title}
        </Link>
      </h3>
      <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">{course.summary}</p>
      {tutor && <p className="text-sm">by {tutor.name}</p>}
      <div className="mt-auto flex items-center justify-between gap-2 border-t pt-3 text-sm">
        <div className="flex items-center gap-3 text-muted-foreground">
          <span className="flex items-center gap-1">
            <Users className="size-4" aria-hidden="true" />
            {course.enrolledCount}
            <span className="sr-only">students enrolled</span>
          </span>
          <span className="flex items-center gap-1">
            <CalendarClock className="size-4" aria-hidden="true" />
            {course.liveClassesPerWeek}/wk
            <span className="sr-only">live classes per week</span>
          </span>
        </div>
        <span className="font-semibold">
          {formatKes(lowest)}
          <span className="font-normal text-muted-foreground">/{course.plans[0]?.label === 'Monthly' ? 'mo' : 'plan'}</span>
        </span>
      </div>
    </article>
  )
}
