import Link from 'next/link'
import { BadgeCheck, BookOpen, Star } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { formatKes, getTutorCourses, isNewTutor, startingPrice, type Tutor } from '@/lib/catalog'
import { TutorAvatar } from './tutor-avatar'

export function TutorCard({ tutor }: { tutor: Tutor }) {
  const tutorCourses = getTutorCourses(tutor.id)
  const price = startingPrice(tutorCourses)

  return (
    <article className="flex h-full flex-col gap-4 rounded-xl border bg-card p-5 shadow-xs transition-shadow hover:shadow-md">
      <div className="flex items-start gap-3">
        <TutorAvatar name={tutor.name} />
        <div className="flex min-w-0 flex-col">
          <h3 className="flex items-center gap-1.5 font-semibold">
            <span className="truncate">{tutor.name}</span>
            {tutor.verified && (
              <BadgeCheck className="size-4 shrink-0 text-brand-royal" aria-label="Verified tutor" />
            )}
          </h3>
          <p className="truncate text-sm text-muted-foreground">{tutor.title}</p>
        </div>
        {isNewTutor(tutor) && (
          <span className="ml-auto shrink-0 rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">
            New
          </span>
        )}
      </div>

      <ul className="flex flex-wrap gap-1.5" aria-label="Subjects">
        {tutor.subjects.map((s) => (
          <li key={s} className="rounded-md bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground">
            {s}
          </li>
        ))}
      </ul>

      <p className="line-clamp-3 text-sm leading-relaxed text-muted-foreground">{tutor.bio}</p>

      <dl className="mt-auto flex items-center gap-4 text-sm">
        <div className="flex items-center gap-1">
          <Star className="size-4 fill-warning text-warning" aria-hidden="true" />
          <dt className="sr-only">Rating</dt>
          <dd className="font-medium">{tutor.rating.toFixed(1)}</dd>
          <dd className="text-muted-foreground">({tutor.reviewCount} verified)</dd>
        </div>
        <div className="flex items-center gap-1 text-muted-foreground">
          <BookOpen className="size-4" aria-hidden="true" />
          <dt className="sr-only">Courses</dt>
          <dd>{tutorCourses.length} courses</dd>
        </div>
      </dl>

      <div className="flex items-center justify-between gap-3 border-t pt-4">
        <p className="text-sm">
          <span className="text-muted-foreground">From </span>
          <span className="font-semibold">{price ? formatKes(price) : '—'}</span>
        </p>
        <Link href={`/tutors/${tutor.id}`} className={buttonVariants({ variant: 'outline' })}>
          View Profile
          <span className="sr-only">{` of ${tutor.name}`}</span>
        </Link>
      </div>
    </article>
  )
}
