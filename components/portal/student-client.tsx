'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Clock,
  FileText,
  FolderLock,
  HelpCircle,
  Lock,
  MessageSquare,
  Send,
  ShieldAlert,
  Star,
  Video,
} from 'lucide-react'
import { useFirebase } from '@/components/firebase/firebase-provider'
import { LiveClassroomModal, SignedMaterialModal } from '@/components/portal/shared-modals'
import { Button } from '@/components/ui/button'
import { formatDateShort, formatDateTime } from '@/lib/format'
import type {
  Assessment,
  AssessmentAttempt,
  Complaint,
  Conversation,
  Course,
  CourseQuestion,
  CourseResource,
  LiveClass,
  Question,
  StudentProfile,
  TutorReview,
} from '@/lib/types'

export function StudentMaterialsClient({
  materials,
}: {
  materials: { resource: CourseResource; courseTitle: string; signedToken: string }[]
}) {
  const [active, setActive] = useState<{ token: string; title: string } | null>(null)

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {materials.map(({ resource, courseTitle, signedToken }) => (
          <div key={resource.id} className="flex flex-col justify-between gap-3 rounded-xl border bg-card p-5">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span className="uppercase">{resource.kind}</span>
                <span className="flex items-center gap-1">
                  <Lock className="size-3.5" aria-hidden="true" />
                  Protected
                </span>
              </div>
              <h3 className="font-semibold">{resource.title}</h3>
              <p className="text-xs text-brand-royal">{courseTitle}</p>
              <p className="text-sm text-muted-foreground">{resource.description}</p>
            </div>
            <div className="flex items-center justify-between border-t pt-3">
              <span className="font-mono text-xs text-muted-foreground">{resource.fileName}</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setActive({ token: signedToken, title: resource.title })}
              >
                {resource.kind === 'video' ? 'Watch Video' : 'Open Material'}
              </Button>
            </div>
          </div>
        ))}
      </div>

      {active && (
        <SignedMaterialModal
          key={active.token}
          signedToken={active.token}
          title={active.title}
          onClose={() => setActive(null)}
        />
      )}
    </>
  )
}

export function StudentClassesClient({
  classes,
}: {
  classes: { cls: LiveClass; courseTitle: string; tutorName: string; recordingToken?: string }[]
}) {
  const router = useRouter()
  const [classList, setClassList] = useState(classes)
  const [tab, setTab] = useState<'upcoming' | 'completed' | 'cancelled'>('upcoming')
  const [activeClass, setActiveClass] = useState<{ id: string; title: string; courseTitle: string } | null>(null)
  const [activeRecording, setActiveRecording] = useState<{ token: string; title: string } | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  useEffect(() => {
    setClassList(classes)
  }, [classes])

  async function refreshLiveClasses() {
    setRefreshing(true)
    try {
      const res = await fetch('/api/classes', { cache: 'no-store' })
      if (res.ok) {
        const data = (await res.json()) as { classes?: LiveClass[] }
        if (Array.isArray(data.classes)) {
          setClassList((prev) =>
            prev.map((item) => {
              const updated = data.classes!.find((c) => c.id === item.cls.id)
              return updated ? { ...item, cls: updated } : item
            }),
          )
        }
      }
      router.refresh()
    } finally {
      setRefreshing(false)
    }
  }

  const upcomingItems = classList.filter((item) =>
    item.cls.status === 'live' || item.cls.status === 'scheduled' || item.cls.status === 'postponed',
  )
  const completedItems = classList.filter((item) => item.cls.status === 'completed')
  const cancelledItems = classList.filter((item) => item.cls.status === 'cancelled')

  const visibleItems =
    tab === 'upcoming' ? upcomingItems : tab === 'completed' ? completedItems : cancelledItems

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant={tab === 'upcoming' ? 'default' : 'outline'} onClick={() => setTab('upcoming')}>
            Upcoming & Live ({upcomingItems.length})
          </Button>
          <Button type="button" size="sm" variant={tab === 'completed' ? 'default' : 'outline'} onClick={() => setTab('completed')}>
            Completed ({completedItems.length})
          </Button>
          <Button type="button" size="sm" variant={tab === 'cancelled' ? 'default' : 'outline'} onClick={() => setTab('cancelled')}>
            Cancelled ({cancelledItems.length})
          </Button>
        </div>
        <Button type="button" size="sm" variant="ghost" disabled={refreshing} onClick={refreshLiveClasses}>
          {refreshing ? 'Refreshing...' : 'Refresh Status'}
        </Button>
      </div>

      <div className="flex flex-col gap-4">
        {visibleItems.length === 0 ? (
          <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
            No classes in this category.
          </div>
        ) : (
          visibleItems.map(({ cls, courseTitle, tutorName, recordingToken }) => (
            <div key={cls.id} className="flex flex-col justify-between gap-4 rounded-xl border bg-card p-5 sm:flex-row sm:items-center">
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span
                    className={`rounded px-2 py-0.5 font-medium capitalize ${
                      cls.status === 'live'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-muted text-foreground'
                    }`}
                  >
                    {cls.status === 'live' ? 'Live Now' : cls.status}
                  </span>
                  <span>·</span>
                  <span>{courseTitle}</span>
                  <span>·</span>
                  <span>Tutor: {tutorName}</span>
                </div>
                <h3 className="text-base font-semibold">{cls.title}</h3>
                {cls.description && <p className="text-sm text-muted-foreground">{cls.description}</p>}
                <p className="text-xs text-muted-foreground">
                  {formatDateTime(cls.scheduledStart)} · {cls.durationMinutes} minutes
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {(cls.status === 'live' || cls.status === 'scheduled' || cls.status === 'postponed') && (
                  <Button
                    type="button"
                    onClick={() => setActiveClass({ id: cls.id, title: cls.title, courseTitle })}
                  >
                    <Video className="size-4" aria-hidden="true" />
                    {cls.status === 'live' ? 'Join Live Class' : 'Join Class'}
                  </Button>
                )}
                {cls.status === 'completed' && recordingToken && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setActiveRecording({ token: recordingToken, title: `${cls.title} (Recording)` })}
                  >
                    <FolderLock className="size-4" aria-hidden="true" />
                    Watch Recording
                  </Button>
                )}
                {cls.status === 'cancelled' && (
                  <span className="rounded-md bg-destructive/10 px-3 py-1.5 text-xs font-medium text-destructive">
                    Cancelled
                  </span>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {activeClass && (
        <LiveClassroomModal
          key={activeClass.id}
          classId={activeClass.id}
          classTitle={activeClass.title}
          courseTitle={activeClass.courseTitle}
          onStatusUpdated={(updated) =>
            setClassList((prev) =>
              prev.map((item) => (item.cls.id === updated.id ? { ...item, cls: updated } : item)),
            )
          }
          onClose={() => setActiveClass(null)}
        />
      )}

      {activeRecording && (
        <SignedMaterialModal
          key={activeRecording.token}
          signedToken={activeRecording.token}
          title={activeRecording.title}
          onClose={() => setActiveRecording(null)}
        />
      )}
    </>
  )
}

export function CoursePlayerClient({
  course,
  completedLessonIds: initialCompleted,
  resourcesWithTokens,
  questions: initialQuestions,
  existingReview,
  tutorId,
  tutorName,
}: {
  course: Course
  completedLessonIds: string[]
  resourcesWithTokens: { resource: CourseResource; signedToken: string }[]
  questions: CourseQuestion[]
  existingReview?: TutorReview
  tutorId: string
  tutorName: string
}) {
  const router = useRouter()
  const { scheduleSyncToFirestore } = useFirebase()
  const [completed, setCompleted] = useState<string[]>(initialCompleted)
  const [busyLesson, setBusyLesson] = useState<string | null>(null)
  const [activeMaterial, setActiveMaterial] = useState<{ token: string; title: string } | null>(null)

  const [questions, setQuestions] = useState(initialQuestions)
  const [qTitle, setQTitle] = useState('')
  const [qBody, setQBody] = useState('')
  const [qLessonId, setQLessonId] = useState('')
  const [qStatus, setQStatus] = useState('')

  const [reviewSubmitted, setReviewSubmitted] = useState(Boolean(existingReview))
  const [tq, setTq] = useState(5)
  const [cl, setCl] = useState(5)
  const [rs, setRs] = useState(5)
  const [og, setOg] = useState(5)
  const [comment, setComment] = useState('')
  const [revMsg, setRevMsg] = useState('')

  const allLessons = course.modules.flatMap((m) => m.lessons)
  const progressPct = allLessons.length ? Math.round((completed.length / allLessons.length) * 100) : 0

  async function markComplete(lessonId: string) {
    setBusyLesson(lessonId)
    try {
      const res = await fetch('/api/student/progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ courseId: course.id, lessonId }),
      })
      const data = await res.json()
      if (res.ok && Array.isArray(data.completedLessonIds)) {
        setCompleted(data.completedLessonIds)
        scheduleSyncToFirestore()
        router.refresh()
      }
    } finally {
      setBusyLesson(null)
    }
  }

  async function submitQuestion(e: React.FormEvent) {
    e.preventDefault()
    setQStatus('')
    const res = await fetch('/api/student/questions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'ask',
        courseId: course.id,
        lessonId: qLessonId || undefined,
        title: qTitle,
        body: qBody,
      }),
    })
    const data = await res.json()
    if (!res.ok) {
      setQStatus(data.error || 'Could not post question.')
      return
    }
    setQuestions((prev) => [data.question, ...prev])
    setQTitle('')
    setQBody('')
    setQStatus('Question posted to your tutor.')
    scheduleSyncToFirestore()
  }

  async function submitReview(e: React.FormEvent) {
    e.preventDefault()
    setRevMsg('')
    const res = await fetch('/api/student/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tutorId,
        courseId: course.id,
        teachingQuality: tq,
        clarity: cl,
        responsiveness: rs,
        organization: og,
        comment,
      }),
    })
    const data = await res.json()
    if (!res.ok) {
      setRevMsg(data.error || 'Unable to save review.')
      return
    }
    setReviewSubmitted(true)
    setRevMsg('Verified review published!')
    scheduleSyncToFirestore()
    router.refresh()
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="rounded-2xl border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs text-muted-foreground">Course Progress</p>
            <p className="text-lg font-bold tabular-nums">
              {completed.length} of {allLessons.length} lessons completed ({progressPct}%)
            </p>
          </div>
          <div className="flex gap-2">
            <Link href="/student/assessments" className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-muted">
              Open Assessments
            </Link>
            <Link href="/student/classes" className="rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground">
              Live Classes
            </Link>
          </div>
        </div>
        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full bg-brand-teal transition-all" style={{ width: `${progressPct}%` }} />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <h2 className="text-lg font-semibold">Curriculum & Lesson Checklist</h2>
          {course.modules.map((mod) => (
            <div key={mod.id} className="rounded-xl border bg-card p-5">
              <h3 className="font-semibold">
                Module {mod.position}: {mod.title}
              </h3>
              <ul className="mt-3 flex flex-col gap-2">
                {mod.lessons.map((lesson) => {
                  const isDone = completed.includes(lesson.id)
                  const lessonResources = resourcesWithTokens.filter((r) => r.resource.lessonId === lesson.id)
                  return (
                    <li key={lesson.id} className="flex flex-col justify-between gap-2 rounded-lg border bg-muted/20 p-3 sm:flex-row sm:items-center">
                      <div className="flex items-start gap-2.5">
                        <CheckCircle2
                          className={`mt-0.5 size-4 shrink-0 ${isDone ? 'text-success' : 'text-muted-foreground/40'}`}
                          aria-hidden="true"
                        />
                        <div>
                          <p className="text-sm font-medium">{lesson.title}</p>
                          <p className="text-xs text-muted-foreground">{lesson.durationMinutes || 30} min</p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {lessonResources.map(({ resource, signedToken }) => (
                          <Button
                            key={resource.id}
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setActiveMaterial({ token: signedToken, title: resource.title })}
                          >
                            {resource.kind === 'video' ? 'Video' : 'Notes'}
                          </Button>
                        ))}
                        {!isDone ? (
                          <Button
                            type="button"
                            size="sm"
                            disabled={busyLesson === lesson.id}
                            onClick={() => markComplete(lesson.id)}
                          >
                            {busyLesson === lesson.id ? 'Saving...' : 'Mark Complete'}
                          </Button>
                        ) : (
                          <span className="text-xs font-medium text-success">Completed</span>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}

          <section className="rounded-xl border bg-card p-5">
            <h2 className="text-lg font-semibold">Course Q&A</h2>
            <form onSubmit={submitQuestion} className="mt-4 flex flex-col gap-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  required
                  value={qTitle}
                  onChange={(e) => setQTitle(e.target.value)}
                  placeholder="Question title..."
                  className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
                />
                <select
                  value={qLessonId}
                  onChange={(e) => setQLessonId(e.target.value)}
                  className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="">General course question</option>
                  {allLessons.map((l) => (
                    <option key={l.id} value={l.id}>{l.title}</option>
                  ))}
                </select>
              </div>
              <textarea
                required
                rows={2}
                value={qBody}
                onChange={(e) => setQBody(e.target.value)}
                placeholder="Ask your tutor for clarification..."
                className="rounded-lg border border-input bg-background p-3 text-sm"
              />
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">{qStatus}</span>
                <Button type="submit" size="sm">
                  <HelpCircle className="size-4" aria-hidden="true" />
                  Ask Tutor
                </Button>
              </div>
            </form>

            <div className="mt-5 flex flex-col gap-3">
              {questions.map((q) => (
                <div key={q.id} className="rounded-lg border bg-muted/20 p-3.5 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{q.title}</span>
                    <span className="text-xs text-muted-foreground">
                      {q.isResolved ? 'Resolved' : 'Open'} · {formatDateShort(q.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1 text-muted-foreground">{q.body}</p>
                  {q.replies.map((rep) => (
                    <div key={rep.id} className="mt-2 rounded-md bg-background p-2.5 text-xs">
                      <span className="font-semibold text-brand-royal">{rep.authorName}</span>: {rep.body}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </section>
        </div>

        <div className="flex flex-col gap-6">
          <div className="rounded-xl border bg-card p-5">
            <h2 className="font-semibold">Protected Materials ({resourcesWithTokens.length})</h2>
            <ul className="mt-3 flex flex-col gap-2">
              {resourcesWithTokens.map(({ resource, signedToken }) => (
                <li key={resource.id} className="flex items-center justify-between gap-2 rounded-lg border p-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{resource.title}</p>
                    <p className="text-xs text-muted-foreground uppercase">{resource.kind}</p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setActiveMaterial({ token: signedToken, title: resource.title })}
                  >
                    Open
                  </Button>
                </li>
              ))}
              {!resourcesWithTokens.length && (
                <p className="text-xs text-muted-foreground">No materials published yet.</p>
              )}
            </ul>
          </div>

          <div className="rounded-xl border bg-card p-5">
            <h2 className="flex items-center gap-2 font-semibold">
              <Star className="size-4 text-warning" aria-hidden="true" />
              Rate {tutorName}
            </h2>
            {reviewSubmitted ? (
              <p className="mt-2 text-sm text-success">
                {revMsg || 'Thank you — your verified student review is recorded.'}
              </p>
            ) : (
              <form onSubmit={submitReview} className="mt-3 flex flex-col gap-3 text-sm">
                {[
                  { label: 'Teaching Quality', val: tq, set: setTq },
                  { label: 'Clarity', val: cl, set: setCl },
                  { label: 'Responsiveness', val: rs, set: setRs },
                  { label: 'Course Organization', val: og, set: setOg },
                ].map((metric) => (
                  <div key={metric.label} className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">{metric.label}</span>
                    <select
                      value={metric.val}
                      onChange={(e) => metric.set(Number(e.target.value))}
                      className="h-8 rounded border border-input bg-background px-2 text-xs"
                    >
                      {[5, 4, 3, 2, 1].map((n) => (
                        <option key={n} value={n}>{n} / 5</option>
                      ))}
                    </select>
                  </div>
                ))}
                <textarea
                  required
                  rows={3}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Share honest feedback about this tutor..."
                  className="rounded-lg border border-input bg-background p-2.5 text-xs"
                />
                {revMsg && <p className="text-xs text-destructive">{revMsg}</p>}
                <Button type="submit" size="sm">Submit Verified Review</Button>
              </form>
            )}
          </div>
        </div>
      </div>

      {activeMaterial && (
        <SignedMaterialModal
          key={activeMaterial.token}
          signedToken={activeMaterial.token}
          title={activeMaterial.title}
          onClose={() => setActiveMaterial(null)}
        />
      )}
    </div>
  )
}

export function AssessmentsRunnerClient({
  assessments,
  questionsById,
  attempts: initialAttempts,
  coursesById,
}: {
  assessments: Assessment[]
  questionsById: Record<string, Question>
  attempts: AssessmentAttempt[]
  coursesById: Record<string, string>
}) {
  const router = useRouter()
  const { scheduleSyncToFirestore } = useFirebase()
  const [attempts, setAttempts] = useState(initialAttempts)
  const [activeAttempt, setActiveAttempt] = useState<AssessmentAttempt | null>(null)
  const [activeAssessment, setActiveAssessment] = useState<Assessment | null>(null)
  const [answers, setAnswers] = useState<Record<string, { selectedOptionId?: string; textResponse?: string; fileName?: string }>>({})
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null)
  const [statusMsg, setStatusMsg] = useState('')
  const [busy, setBusy] = useState(false)

  // Server-enforced countdown + autosave + tab-switch tracking
  useEffect(() => {
    if (!activeAttempt?.serverDeadlineAt || activeAttempt.status !== 'in_progress') {
      setSecondsLeft(null)
      return
    }
    const deadlineMs = new Date(activeAttempt.serverDeadlineAt).getTime()
    const tick = () => {
      const diff = Math.max(0, Math.floor((deadlineMs - Date.now()) / 1000))
      setSecondsLeft(diff)
    }
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [activeAttempt?.id, activeAttempt?.serverDeadlineAt, activeAttempt?.status])

  useEffect(() => {
    if (!activeAttempt || activeAttempt.status !== 'in_progress') return
    const attemptId = activeAttempt.id
    const onHide = () => {
      if (document.hidden) {
        fetch('/api/student/assessments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'save',
            attemptId,
            answers: [],
            suspiciousEvent: 'Browser tab focus lost during active assessment',
          }),
        }).catch(() => {})
      }
    }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [activeAttempt?.id, activeAttempt?.status])

  async function startOrResume(assessment: Assessment) {
    setStatusMsg('')
    setBusy(true)
    try {
      const res = await fetch('/api/student/assessments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'start', assessmentId: assessment.id }),
      })
      const data = await res.json()
      if (!res.ok) {
        setStatusMsg(data.error || 'Cannot start assessment.')
        return
      }
      const att = data.attempt as AssessmentAttempt
      const prefilled: Record<string, { selectedOptionId?: string; textResponse?: string; fileName?: string }> = {}
      for (const a of att.answers) {
        prefilled[a.questionId] = {
          selectedOptionId: a.selectedOptionId,
          textResponse: a.textResponse,
          fileName: a.fileName,
        }
      }
      setAnswers(prefilled)
      setActiveAssessment(assessment)
      setActiveAttempt(att)
      scheduleSyncToFirestore()
    } finally {
      setBusy(false)
    }
  }

  function buildAnswerList(asm: Assessment) {
    return asm.questionIds.map((qId) => ({
      questionId: qId,
      selectedOptionId: answers[qId]?.selectedOptionId,
      textResponse: answers[qId]?.textResponse,
      fileName: answers[qId]?.fileName,
    }))
  }

  async function saveDraft() {
    if (!activeAttempt || !activeAssessment) return
    setBusy(true)
    try {
      const res = await fetch('/api/student/assessments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save',
          attemptId: activeAttempt.id,
          answers: buildAnswerList(activeAssessment),
        }),
      })
      if (res.ok) {
        setStatusMsg('Progress saved to server.')
        scheduleSyncToFirestore()
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleSubmit() {
    if (!activeAttempt || !activeAssessment) return
    setBusy(true)
    setStatusMsg('')
    try {
      const res = await fetch('/api/student/assessments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'submit',
          attemptId: activeAttempt.id,
          answers: buildAnswerList(activeAssessment),
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setStatusMsg(data.error || 'Submission failed.')
        return
      }
      const updated = data.attempt as AssessmentAttempt
      setAttempts((prev) => [updated, ...prev.filter((a) => a.id !== updated.id)])
      setActiveAttempt(null)
      setActiveAssessment(null)
      setStatusMsg(
        updated.status === 'marked'
          ? `Submitted! Objective score: ${updated.finalScore}/${activeAssessment.totalMarks} (${updated.percentage}%).`
          : 'Submitted! Written answers queued for AI-assisted tutor review before results are released.',
      )
      scheduleSyncToFirestore()
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  if (activeAttempt && activeAssessment) {
    const mins = secondsLeft !== null ? Math.floor(secondsLeft / 60) : null
    const secs = secondsLeft !== null ? secondsLeft % 60 : null

    return (
      <div className="flex flex-col gap-6 rounded-2xl border bg-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
          <div>
            <p className="text-xs text-muted-foreground">
              {coursesById[activeAssessment.courseId]} · Attempt #{activeAttempt.attemptNumber}
            </p>
            <h2 className="text-xl font-bold">{activeAssessment.title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{activeAssessment.instructions}</p>
          </div>
          <div className="flex items-center gap-3">
            {mins !== null && secs !== null && (
              <div className="flex items-center gap-2 rounded-lg border bg-secondary px-3 py-2 font-mono text-sm font-semibold tabular-nums">
                <Clock className="size-4 text-brand-royal" aria-hidden="true" />
                {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
              </div>
            )}
            <Button type="button" variant="outline" size="sm" onClick={saveDraft} disabled={busy}>
              Save Draft
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-6">
          {activeAssessment.questionIds.map((qId, idx) => {
            const q = questionsById[qId]
            if (!q) return null
            const current = answers[qId] || {}
            return (
              <div key={qId} className="rounded-xl border bg-muted/20 p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-brand-royal uppercase">
                    Question {idx + 1} · {q.kind.replace('_', ' ')}
                  </span>
                  <span className="text-xs font-medium text-muted-foreground tabular-nums">{q.marks} marks</span>
                </div>
                <p className="mt-2 font-medium">{q.prompt}</p>

                {(q.kind === 'mcq' || q.kind === 'true_false') && (
                  <div className="mt-3 flex flex-col gap-2">
                    {q.options.map((opt) => (
                      <label
                        key={opt.id}
                        className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 text-sm transition-colors ${
                          current.selectedOptionId === opt.id ? 'border-brand-royal bg-primary/5' : 'bg-card hover:bg-muted/40'
                        }`}
                      >
                        <input
                          type="radio"
                          name={`q-${qId}`}
                          checked={current.selectedOptionId === opt.id}
                          onChange={() =>
                            setAnswers((prev) => ({
                              ...prev,
                              [qId]: { ...prev[qId], selectedOptionId: opt.id },
                            }))
                          }
                          className="size-4 accent-[var(--brand-royal)]"
                        />
                        <span>{opt.label}</span>
                      </label>
                    ))}
                  </div>
                )}

                {(q.kind === 'short_answer' || q.kind === 'essay' || q.kind === 'application') && (
                  <textarea
                    rows={q.kind === 'essay' ? 6 : 3}
                    value={current.textResponse || ''}
                    onChange={(e) =>
                      setAnswers((prev) => ({
                        ...prev,
                        [qId]: { ...prev[qId], textResponse: e.target.value },
                      }))
                    }
                    placeholder="Write your full answer and reasoning..."
                    className="mt-3 w-full rounded-lg border border-input bg-background p-3 text-sm"
                  />
                )}

                {q.kind === 'file_submission' && (
                  <div className="mt-3 flex flex-col gap-2">
                    <input
                      type="text"
                      value={current.fileName || ''}
                      onChange={(e) =>
                        setAnswers((prev) => ({
                          ...prev,
                          [qId]: { ...prev[qId], fileName: e.target.value },
                        }))
                      }
                      placeholder="Attach assignment filename (e.g. lab-report.pdf)"
                      className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
                    />
                  </div>
                )}
              </div>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <Button type="button" variant="outline" onClick={() => setActiveAttempt(null)}>
            Exit Without Submitting
          </Button>
          <Button type="button" size="lg" onClick={handleSubmit} disabled={busy}>
            {busy ? 'Submitting...' : 'Submit Assessment'}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      {statusMsg && (
        <div role="status" className="rounded-xl border border-brand-royal/30 bg-primary/5 p-4 text-sm font-medium">
          {statusMsg}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {assessments.map((asm) => {
          const myAttempts = attempts.filter((a) => a.assessmentId === asm.id)
          const latest = myAttempts[0]
          const canStart = myAttempts.filter((a) => a.status !== 'in_progress').length < asm.maxAttempts
          return (
            <div key={asm.id} className="flex flex-col justify-between gap-4 rounded-xl border bg-card p-5">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{coursesById[asm.courseId]}</span>
                  <span className="uppercase">{asm.kind.replace('_', ' ')}</span>
                </div>
                <h3 className="text-base font-semibold">{asm.title}</h3>
                <p className="text-sm text-muted-foreground">{asm.description}</p>
                <div className="mt-1 flex flex-wrap gap-3 text-xs text-muted-foreground tabular-nums">
                  <span>{asm.totalMarks} marks</span>
                  <span>Pass: {asm.passMark}</span>
                  <span>{asm.isTimed ? `${asm.timeLimitMinutes} min timed` : 'Untimed'}</span>
                  <span>Attempts: {myAttempts.length}/{asm.maxAttempts}</span>
                </div>
              </div>

              <div className="flex items-center justify-between border-t pt-3">
                <div className="text-xs">
                  {latest ? (
                    <span className="font-medium capitalize text-brand-royal">
                      Latest: {latest.status.replace('_', ' ')}
                      {latest.finalScore !== undefined ? ` (${latest.finalScore}/${asm.totalMarks})` : ''}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">Not started</span>
                  )}
                </div>
                {canStart || latest?.status === 'in_progress' ? (
                  <Button type="button" size="sm" disabled={busy} onClick={() => startOrResume(asm)}>
                    {latest?.status === 'in_progress' ? 'Resume Attempt' : 'Start Assessment'}
                  </Button>
                ) : (
                  <Link href="/student/results" className="text-xs font-medium text-brand-royal hover:underline">
                    View Results
                  </Link>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function StudentQuestionsClient({
  courses,
  questions: initialQuestions,
}: {
  courses: Course[]
  questions: CourseQuestion[]
}) {
  const { scheduleSyncToFirestore } = useFirebase()
  const [questions, setQuestions] = useState(initialQuestions)
  const [courseId, setCourseId] = useState(courses[0]?.id || '')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [attachmentName, setAttachmentName] = useState('')
  const [msg, setMsg] = useState('')

  async function handleAsk(e: React.FormEvent) {
    e.preventDefault()
    setMsg('')
    const res = await fetch('/api/student/questions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'ask',
        courseId,
        title,
        body,
        attachmentName: attachmentName || undefined,
      }),
    })
    const data = await res.json()
    if (!res.ok) {
      setMsg(data.error || 'Failed to submit question.')
      return
    }
    setQuestions((prev) => [data.question, ...prev])
    setTitle('')
    setBody('')
    setAttachmentName('')
    setMsg('Question submitted!')
    scheduleSyncToFirestore()
  }

  async function markResolved(questionId: string) {
    const res = await fetch('/api/student/questions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'resolve', questionId }),
    })
    if (res.ok) {
      setQuestions((prev) => prev.map((q) => (q.id === questionId ? { ...q, isResolved: true } : q)))
      scheduleSyncToFirestore()
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <form onSubmit={handleAsk} className="flex flex-col gap-4 rounded-xl border bg-card p-5 lg:col-span-1">
        <h2 className="font-semibold">Ask a Course Question</h2>
        <select
          required
          value={courseId}
          onChange={(e) => setCourseId(e.target.value)}
          className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
        >
          {courses.map((c) => (
            <option key={c.id} value={c.id}>{c.title}</option>
          ))}
        </select>
        <input
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Topic or question summary"
          className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
        />
        <textarea
          required
          rows={4}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Explain where you got stuck..."
          className="rounded-lg border border-input bg-background p-3 text-sm"
        />
        <input
          value={attachmentName}
          onChange={(e) => setAttachmentName(e.target.value)}
          placeholder="Optional attachment filename (e.g. working.pdf)"
          className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
        />
        {msg && <p className="text-xs text-brand-royal">{msg}</p>}
        <Button type="submit" disabled={!courses.length}>Post Question</Button>
      </form>

      <div className="flex flex-col gap-4 lg:col-span-2">
        {questions.map((q) => {
          const courseName = courses.find((c) => c.id === q.courseId)?.title || q.courseId
          return (
            <div key={q.id} className="rounded-xl border bg-card p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs text-muted-foreground">
                    {courseName} {q.lessonTitle ? `· ${q.lessonTitle}` : ''} · {formatDateShort(q.createdAt)}
                  </p>
                  <h3 className="mt-1 font-semibold">{q.title}</h3>
                </div>
                {q.isResolved ? (
                  <span className="text-xs font-medium text-success">Resolved</span>
                ) : (
                  <Button type="button" size="sm" variant="outline" onClick={() => markResolved(q.id)}>
                    Mark Resolved
                  </Button>
                )}
              </div>
              <p className="mt-2 text-sm text-muted-foreground">{q.body}</p>
              {q.replies.length > 0 && (
                <div className="mt-4 flex flex-col gap-2 border-t pt-3">
                  {q.replies.map((rep) => (
                    <div key={rep.id} className="rounded-lg bg-muted/40 p-3 text-xs">
                      <span className="font-semibold text-brand-royal">{rep.authorName}</span>
                      <span className="ml-2 text-muted-foreground">{formatDateTime(rep.createdAt)}</span>
                      <p className="mt-1 text-foreground">{rep.body}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function StudentMessagesClient({
  conversations: initialConversations,
  complaints: initialComplaints,
}: {
  conversations: Conversation[]
  complaints: Complaint[]
}) {
  const { scheduleSyncToFirestore } = useFirebase()
  const [conversations, setConversations] = useState(initialConversations)
  const [complaints, setComplaints] = useState(initialComplaints)
  const [replyByConv, setReplyByConv] = useState<Record<string, string>>({})

  const [category, setCategory] = useState<Complaint['category']>('Payment & Billing')
  const [subject, setSubject] = useState('')
  const [description, setDescription] = useState('')
  const [cmpMsg, setCmpMsg] = useState('')

  async function sendReply(conversationId: string) {
    const body = (replyByConv[conversationId] || '').trim()
    if (!body) return
    const res = await fetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'send', conversationId, body }),
    })
    const data = await res.json()
    if (res.ok) {
      setConversations((prev) => prev.map((c) => (c.id === conversationId ? data.conversation : c)))
      setReplyByConv((prev) => ({ ...prev, [conversationId]: '' }))
      scheduleSyncToFirestore()
    }
  }

  async function submitComplaint(e: React.FormEvent) {
    e.preventDefault()
    setCmpMsg('')
    const res = await fetch('/api/student/complaints', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category, subject, description }),
    })
    const data = await res.json()
    if (!res.ok) {
      setCmpMsg(data.error || 'Could not submit report.')
      return
    }
    setComplaints((prev) => [data.complaint, ...prev])
    setSubject('')
    setDescription('')
    setCmpMsg('Support report submitted to platform administration.')
    scheduleSyncToFirestore()
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="flex flex-col gap-4">
        <h2 className="flex items-center gap-2 font-semibold">
          <MessageSquare className="size-4 text-brand-royal" aria-hidden="true" />
          Direct Messages
        </h2>
        {conversations.map((conv) => (
          <div key={conv.id} className="rounded-xl border bg-card p-5">
            <h3 className="font-semibold">{conv.subject}</h3>
            <div className="mt-3 flex flex-col gap-2">
              {conv.messages.map((m) => (
                <div key={m.id} className="rounded-lg bg-muted/40 p-3 text-xs">
                  <div className="flex justify-between">
                    <span className="font-semibold">{m.senderName}</span>
                    <span className="text-muted-foreground">{formatDateTime(m.createdAt)}</span>
                  </div>
                  <p className="mt-1 text-sm">{m.body}</p>
                </div>
              ))}
            </div>
            <div className="mt-3 flex gap-2">
              <input
                value={replyByConv[conv.id] || ''}
                onChange={(e) => setReplyByConv((prev) => ({ ...prev, [conv.id]: e.target.value }))}
                placeholder="Write a reply..."
                className="h-9 flex-1 rounded-lg border border-input bg-background px-3 text-sm"
              />
              <Button type="button" size="sm" onClick={() => sendReply(conv.id)}>
                <Send className="size-4" aria-hidden="true" />
                Send
              </Button>
            </div>
          </div>
        ))}
        {!conversations.length && <p className="text-sm text-muted-foreground">No direct message threads yet.</p>}
      </div>

      <div className="flex flex-col gap-4">
        <h2 className="flex items-center gap-2 font-semibold">
          <ShieldAlert className="size-4 text-warning" aria-hidden="true" />
          Support & Safeguarding Reports
        </h2>
        <form onSubmit={submitComplaint} className="flex flex-col gap-3 rounded-xl border bg-card p-5">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as Complaint['category'])}
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
          >
            {['Payment & Billing', 'Tutor Conduct', 'Academic Marking', 'Safeguarding', 'Technical'].map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <input
            required
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Report subject"
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
          />
          <textarea
            required
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Provide full context so administrators can assist..."
            className="rounded-lg border border-input bg-background p-3 text-sm"
          />
          {cmpMsg && <p className="text-xs text-brand-royal">{cmpMsg}</p>}
          <Button type="submit" variant="outline">Submit Confidential Report</Button>
        </form>

        {complaints.map((c) => (
          <div key={c.id} className="rounded-xl border bg-card p-4 text-sm">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>{c.category}</span>
              <span className="font-medium capitalize text-foreground">{c.status}</span>
            </div>
            <p className="mt-1 font-semibold">{c.subject}</p>
            <p className="mt-1 text-xs text-muted-foreground">{c.description}</p>
            {c.resolutionNotes && (
              <p className="mt-2 rounded bg-muted/50 p-2 text-xs">Resolution: {c.resolutionNotes}</p>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

export function StudentSettingsClient({
  fullName: initName,
  phone: initPhone,
  profile,
}: {
  fullName: string
  phone?: string
  profile: StudentProfile
}) {
  const router = useRouter()
  const { scheduleSyncToFirestore } = useFirebase()
  const [fullName, setFullName] = useState(initName)
  const [phone, setPhone] = useState(initPhone || '')
  const [educationLevel, setEducationLevel] = useState(profile.educationLevel)
  const [interestsText, setInterestsText] = useState(profile.learningInterests.join(', '))
  const [academicNotes, setAcademicNotes] = useState(profile.academicNotes || '')
  const [isMinor, setIsMinor] = useState(profile.isMinor)
  const [guardianName, setGuardianName] = useState(profile.guardian?.fullName || '')
  const [guardianRelationship, setGuardianRelationship] = useState(profile.guardian?.relationship || 'Parent')
  const [guardianPhone, setGuardianPhone] = useState(profile.guardian?.phone || '')
  const [guardianEmail, setGuardianEmail] = useState(profile.guardian?.email || '')
  const [guardianConsent, setGuardianConsent] = useState(Boolean(profile.guardian?.consentGranted))
  const [msg, setMsg] = useState('')
  const [saving, setSaving] = useState(false)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setMsg('')
    try {
      const res = await fetch('/api/student/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          phone,
          educationLevel,
          learningInterests: interestsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          academicNotes,
          isMinor,
          guardianName,
          guardianRelationship,
          guardianPhone,
          guardianEmail,
          guardianConsent,
        }),
      })
      const data = await res.json()
      setMsg(res.ok ? 'Profile settings saved.' : data.error || 'Could not update.')
      if (res.ok) {
        scheduleSyncToFirestore()
        router.refresh()
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} className="flex max-w-2xl flex-col gap-5 rounded-2xl border bg-card p-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium">Full name</label>
          <input
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium">Phone number</label>
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium">Education level</label>
          <select
            value={educationLevel}
            onChange={(e) => setEducationLevel(e.target.value as StudentProfile['educationLevel'])}
            className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
          >
            {['Primary', 'Junior School', 'Senior School', 'University', 'Professional'].map((l) => (
              <option key={l} value={l}>{l}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium">Learning interests (comma separated)</label>
          <input
            value={interestsText}
            onChange={(e) => setInterestsText(e.target.value)}
            className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
          />
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-sm font-medium">Academic notes / goals</label>
        <textarea
          rows={3}
          value={academicNotes}
          onChange={(e) => setAcademicNotes(e.target.value)}
          className="rounded-lg border border-input bg-background p-3 text-sm"
        />
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={isMinor}
          onChange={(e) => setIsMinor(e.target.checked)}
          className="size-4 accent-[var(--brand-royal)]"
        />
        Learner is under 18 (maintain parent / guardian consent details)
      </label>

      {isMinor && (
        <div className="grid gap-3 rounded-xl border bg-muted/40 p-4 sm:grid-cols-2">
          <input
            placeholder="Guardian name"
            value={guardianName}
            onChange={(e) => setGuardianName(e.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
          />
          <input
            placeholder="Relationship"
            value={guardianRelationship}
            onChange={(e) => setGuardianRelationship(e.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
          />
          <input
            placeholder="Guardian phone"
            value={guardianPhone}
            onChange={(e) => setGuardianPhone(e.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
          />
          <input
            placeholder="Guardian email"
            value={guardianEmail}
            onChange={(e) => setGuardianEmail(e.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
          />
          <label className="flex items-center gap-2 text-xs sm:col-span-2">
            <input
              type="checkbox"
              checked={guardianConsent}
              onChange={(e) => setGuardianConsent(e.target.checked)}
              className="size-4"
            />
            Guardian consent verified & active
          </label>
        </div>
      )}

      {msg && <p className="text-sm font-medium text-brand-royal">{msg}</p>}
      <Button type="submit" disabled={saving} className="self-start">
        {saving ? 'Saving...' : 'Save Profile Changes'}
      </Button>
    </form>
  )
}
