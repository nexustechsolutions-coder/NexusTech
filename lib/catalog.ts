import { formatKes } from './format'
import { getStore } from './server/store'
import type { EducationLevel } from './types'

export { formatKes }
export type { EducationLevel }

export type Subject = {
  slug: string
  name: string
  courseCount: number
}

export type Tutor = {
  id: string
  name: string
  title: string
  verified: boolean
  subjects: string[]
  levels: EducationLevel[]
  bio: string
  methodology: string
  qualifications: string[]
  experienceYears: number
  rating: number
  reviewCount: number
  availability: 'Weekdays' | 'Weekends' | 'Evenings' | 'Flexible'
  joinedAt: string
}

export type CoursePlan = {
  label: string
  durationDays: number
  priceKes: number
}

export type Course = {
  id: string
  tutorId: string
  title: string
  subject: string
  level: EducationLevel
  summary: string
  objectives: string[]
  modules: { title: string; lessons: string[] }[]
  assessmentApproach: string
  plans: CoursePlan[]
  enrolledCount: number
  maxEnrollment?: number
  liveClassesPerWeek: number
}

export type Review = {
  id: string
  tutorId: string
  studentName: string
  rating: number
  comment: string
  date: string
}

export const SUBJECTS: Subject[] = [
  { slug: 'mathematics', name: 'Mathematics', courseCount: 0 },
  { slug: 'sciences', name: 'Sciences', courseCount: 0 },
  { slug: 'languages', name: 'Languages', courseCount: 0 },
  { slug: 'computer-science', name: 'Computer Science', courseCount: 0 },
  { slug: 'business', name: 'Business Studies', courseCount: 0 },
  { slug: 'humanities', name: 'Humanities', courseCount: 0 },
]

export const EDUCATION_LEVELS: EducationLevel[] = [
  'Primary',
  'Junior School',
  'Senior School',
  'University',
  'Professional',
]

function isTutorActive(tutorId: string): boolean {
  const store = getStore()
  const user = store.users.find((u) => u.id === tutorId || u.firebaseUid === tutorId)
  if (user?.isSuspended) return false
  const profile = store.tutorProfiles.find((t) => t.userId === tutorId || t.slug === tutorId)
  return Boolean(profile && profile.verified && !profile.suspended)
}

export function getSubjects() {
  const store = getStore()
  const published = store.courses.filter((c) => c.status === 'published' && isTutorActive(c.tutorId))
  return SUBJECTS.map((s) => ({
    ...s,
    courseCount: published.filter((c) => c.subject === s.name).length,
  }))
}

function toPublicTutor(t: ReturnType<typeof getStore>['tutorProfiles'][number]): Tutor {
  return {
    id: t.userId,
    name: t.name,
    title: t.title,
    verified: t.verified && !t.suspended,
    subjects: t.subjects,
    levels: t.levels,
    bio: t.bio,
    methodology: t.methodology,
    qualifications: t.qualifications,
    experienceYears: t.experienceYears,
    rating: t.rating,
    reviewCount: t.reviewCount,
    availability: t.availability,
    joinedAt: t.joinedAt,
  }
}

export function toPublicCourse(c: ReturnType<typeof getStore>['courses'][number]): Course {
  return {
    id: c.id,
    tutorId: c.tutorId,
    title: c.title,
    subject: c.subject,
    level: c.level,
    summary: c.summary,
    objectives: c.objectives,
    modules: c.modules.map((m) => ({
      title: m.title,
      lessons: m.lessons.map((l) => l.title),
    })),
    assessmentApproach: c.assessmentApproach,
    plans: c.plans.map((p) => ({
      label: p.label,
      durationDays: p.durationDays,
      priceKes: p.priceKes,
    })),
    enrolledCount: c.enrolledCount,
    maxEnrollment: c.maxEnrollment,
    liveClassesPerWeek: c.liveClassesPerWeek,
  }
}

export function getTutor(id: string) {
  const store = getStore()
  const t = store.tutorProfiles.find((item) => item.userId === id || item.slug === id)
  if (!t || !t.verified || t.suspended) return undefined
  const user = store.users.find((u) => u.id === t.userId || u.firebaseUid === t.userId)
  if (user?.isSuspended) return undefined
  return toPublicTutor(t)
}

export function getCourse(id: string) {
  const c = getStore().courses.find(
    (item) => item.id === id && item.status === 'published' && isTutorActive(item.tutorId),
  )
  return c ? toPublicCourse(c) : undefined
}

export function getCoursePlansRaw(courseId: string) {
  const c = getStore().courses.find(
    (item) => item.id === courseId && item.status === 'published' && isTutorActive(item.tutorId),
  )
  return c?.plans ?? []
}

export function getTutorCourses(tutorId: string) {
  if (!isTutorActive(tutorId)) return []
  return getStore()
    .courses.filter((c) => c.tutorId === tutorId && c.status === 'published')
    .map(toPublicCourse)
}

export function getTutorReviews(tutorId: string) {
  return getStore()
    .tutorReviews.filter((r) => r.tutorId === tutorId && !r.isHidden)
    .map((r) => ({
      id: r.id,
      tutorId: r.tutorId,
      studentName: r.studentName,
      rating: r.rating,
      comment: r.comment,
      date: r.date,
    }))
}

export function startingPrice(courseList: Course[]) {
  const prices = courseList.flatMap((c) => c.plans.map((p) => p.priceKes))
  return prices.length ? Math.min(...prices) : null
}

const NEW_TUTOR_WINDOW_DAYS = 120

export function isNewTutor(tutor: Tutor, now = new Date()) {
  const joined = new Date(tutor.joinedAt).getTime()
  return now.getTime() - joined < NEW_TUTOR_WINDOW_DAYS * 86_400_000
}

export function rankScore(tutor: Tutor, now = new Date()) {
  const priorMean = 4.5
  const priorWeight = 15
  const weighted =
    (tutor.rating * tutor.reviewCount + priorMean * priorWeight) /
    (tutor.reviewCount + priorWeight)
  return weighted + (isNewTutor(tutor, now) ? 0.25 : 0)
}

export type TutorFilters = {
  q?: string
  subject?: string
  level?: string
  minRating?: string
  maxPrice?: string
  availability?: string
}

export function searchTutors(filters: TutorFilters) {
  const store = getStore()
  const q = filters.q?.trim().toLowerCase()
  const minRating = Number(filters.minRating) || 0
  const maxPrice = Number(filters.maxPrice) || Infinity

  return store.tutorProfiles
    .filter((t) => {
      if (!t.verified || t.suspended) return false
      const owner = store.users.find((u) => u.id === t.userId || u.firebaseUid === t.userId)
      return !owner?.isSuspended
    })
    .map(toPublicTutor)
    .filter((t) => {
      const tutorCourses = getTutorCourses(t.id)
      const price = startingPrice(tutorCourses) ?? 0
      if (q) {
        const haystack = [t.name, t.title, t.bio, ...t.subjects, ...tutorCourses.map((c) => c.title)]
          .join(' ')
          .toLowerCase()
        if (!haystack.includes(q)) return false
      }
      if (filters.subject && !t.subjects.includes(filters.subject)) return false
      if (filters.level && !t.levels.includes(filters.level as EducationLevel)) return false
      if (filters.availability && t.availability !== filters.availability) return false
      if (t.rating < minRating) return false
      if (price > maxPrice) return false
      return true
    })
    .sort((a, b) => rankScore(b) - rankScore(a))
}

export type CourseFilters = {
  q?: string
  subject?: string
  level?: string
}

export function searchCourses(filters: CourseFilters) {
  const q = filters.q?.trim().toLowerCase()
  return getStore()
    .courses.filter((c) => c.status === 'published' && isTutorActive(c.tutorId))
    .map(toPublicCourse)
    .filter((c) => {
      if (q && !`${c.title} ${c.summary} ${c.subject}`.toLowerCase().includes(q)) return false
      if (filters.subject && c.subject !== filters.subject) return false
      if (filters.level && c.level !== filters.level) return false
      return true
    })
    .sort((a, b) => b.enrolledCount - a.enrolledCount)
}

export function getFeaturedTutors(limit = 3) {
  return searchTutors({}).slice(0, limit)
}

export function getTrendingCourses(limit = 4) {
  return searchCourses({}).slice(0, limit)
}

export function getPlatformStats() {
  const store = getStore()
  const published = store.courses.filter((c) => c.status === 'published' && isTutorActive(c.tutorId))
  return {
    tutors: store.tutorProfiles.filter((t) => {
      if (!t.verified || t.suspended) return false
      const owner = store.users.find((u) => u.id === t.userId || u.firebaseUid === t.userId)
      return !owner?.isSuspended
    }).length,
    courses: published.length,
    students: published.reduce((sum, c) => sum + c.enrolledCount, 0),
    subjects: SUBJECTS.length,
  }
}
