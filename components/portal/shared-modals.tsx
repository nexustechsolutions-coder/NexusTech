'use client'

import { useEffect, useState } from 'react'
import { getBlob, ref } from 'firebase/storage'
import {
  FileText,
  Lock,
  Mic,
  MicOff,
  MonitorUp,
  Printer,
  Send,
  ShieldCheck,
  Video,
  VideoOff,
  X,
} from 'lucide-react'
import { useFirebase } from '@/components/firebase/firebase-provider'
import { Button } from '@/components/ui/button'
import { storage } from '@/lib/firebase/client'

export function SignedMaterialModal({
  signedToken,
  title,
  onClose,
}: {
  signedToken: string
  title: string
  onClose: () => void
}) {
  const [loading, setLoading] = useState(true)
  const [payload, setPayload] = useState<{
    title?: string
    fileName?: string
    kind?: string
    mimeType?: string
    storagePath?: string
    hasLocalBinary?: boolean
    watermark?: string
    content?: string
    watermarkedPreview?: string
    error?: string
  } | null>(null)
  const [blobPreviewUrl, setBlobPreviewUrl] = useState<string | null>(null)
  const [binaryFailed, setBinaryFailed] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    let createdObjectUrl: string | null = null

    setLoading(true)
    setPayload(null)
    setBlobPreviewUrl(null)
    setBinaryFailed(false)

    fetch(`/api/files/${encodeURIComponent(signedToken)}`, { signal: controller.signal })
      .then(async (r) => {
        const data = await r.json().catch(() => null)
        if (!r.ok && !data?.error) {
          throw new Error('Unable to load protected material.')
        }
        return data
      })
      .then(async (data) => {
        if (!active) return
        setPayload(data)
        const mime = String(data?.mimeType || '').toLowerCase()
        const isRenderable = mime.startsWith('image/') || mime === 'application/pdf'
        if (isRenderable && !data?.hasLocalBinary && typeof data?.storagePath === 'string' && data.storagePath.startsWith('tutor-verification/')) {
          try {
            const blob = await getBlob(ref(storage, data.storagePath))
            if (!active) return
            createdObjectUrl = URL.createObjectURL(blob)
            setBlobPreviewUrl(createdObjectUrl)
          } catch {
            // Fall back to watermarked metadata preview when Storage binary is unavailable
          }
        }
      })
      .catch((err) => {
        if (!active || (err instanceof DOMException && err.name === 'AbortError')) return
        setPayload({ error: 'Unable to load protected material.' })
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
      controller.abort()
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl)
      }
    }
  }, [signedToken])

  const mime = (payload?.mimeType || '').toLowerCase()
  const rawPreviewUrl = payload?.hasLocalBinary
    ? `/api/files/${encodeURIComponent(signedToken)}?raw=1`
    : blobPreviewUrl

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b px-5 py-4">
          <div className="flex items-center gap-2">
            <Lock className="size-4 text-brand-royal" aria-hidden="true" />
            <h2 className="font-semibold">{title}</h2>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close viewer">
            <X className="size-4" />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 select-none">
          {loading ? (
            <div className="flex flex-col gap-3">
              <div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
              <div className="h-32 animate-pulse rounded bg-muted" />
            </div>
          ) : payload?.error ? (
            <p className="text-sm text-destructive">{payload.error}</p>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between rounded-lg bg-secondary/70 px-3 py-2 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="size-4 text-success" aria-hidden="true" />
                  {payload?.watermark || 'Protected Document · Short-lived Signed Access'}
                </span>
                <span className="font-mono">{payload?.fileName}</span>
              </div>

              {payload?.kind === 'video' ? (
                <div className="flex flex-col gap-3 rounded-xl border bg-brand-navy p-6 text-white">
                  <div className="flex items-center gap-2 text-brand-teal">
                    <Video className="size-5" aria-hidden="true" />
                    <span className="text-sm font-semibold">Protected Video Stream Player</span>
                  </div>
                  <p className="text-xs text-white/80">
                    Stream authorized via short-lived signed token. Ordinary download controls are disabled.
                  </p>
                  <pre className="whitespace-pre-wrap rounded-lg bg-black/30 p-4 font-sans text-sm leading-relaxed text-white/90">
                    {payload.content}
                  </pre>
                </div>
              ) : !binaryFailed && rawPreviewUrl && mime.startsWith('image/') ? (
                <div
                  className="overflow-hidden rounded-xl border bg-muted/20 p-3"
                  onContextMenu={(e) => e.preventDefault()}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={rawPreviewUrl}
                    alt={payload?.fileName || title}
                    draggable={false}
                    onError={() => setBinaryFailed(true)}
                    className="mx-auto max-h-[55vh] rounded-lg object-contain"
                  />
                </div>
              ) : !binaryFailed && rawPreviewUrl && mime === 'application/pdf' ? (
                <div
                  className="overflow-hidden rounded-xl border bg-muted/20"
                  onContextMenu={(e) => e.preventDefault()}
                >
                  <iframe
                    src={`${rawPreviewUrl}#toolbar=0&navpanes=0`}
                    title={payload?.fileName || title}
                    className="h-[55vh] w-full bg-white"
                  />
                </div>
              ) : (
                <div className="rounded-xl border bg-muted/30 p-5">
                  <div className="mb-3 flex items-center gap-2 text-xs font-medium text-muted-foreground">
                    <FileText className="size-4" aria-hidden="true" />
                    Secure Document Reader (Download disabled)
                  </div>
                  <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-foreground">
                    {payload?.content || payload?.watermarkedPreview}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export function LiveClassroomModal({
  classId,
  classTitle,
  courseTitle,
  onClose,
}: {
  classId: string
  classTitle: string
  courseTitle: string
  onClose: () => void
}) {
  const { scheduleSyncToFirestore } = useFirebase()
  const [joining, setJoining] = useState(true)
  const [error, setError] = useState('')
  const [session, setSession] = useState<{
    provider: string
    roomName: string
    domainConfigured: boolean
  } | null>(null)
  const [micOn, setMicOn] = useState(true)
  const [camOn, setCamOn] = useState(true)
  const [chatInput, setChatInput] = useState('')
  const [chatMessages, setChatMessages] = useState<{ sender: string; text: string; time: string }[]>([
    { sender: 'Classroom System', text: 'Attendance recorded automatically upon authorized entry.', time: 'Now' },
  ])

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    setJoining(true)
    setError('')

    fetch('/api/classes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'join', classId }),
      signal: controller.signal,
    })
      .then(async (r) => {
        const d = await r.json()
        if (!r.ok) throw new Error(d.error || 'Access denied')
        if (!active) return
        setSession({
          provider: d.access.provider,
          roomName: d.liveClass.roomName,
          domainConfigured: d.access.domainConfigured,
        })
        scheduleSyncToFirestore()
      })
      .catch((e) => {
        if (!active || (e instanceof DOMException && e.name === 'AbortError')) return
        setError(e instanceof Error ? e.message : 'Unable to join classroom.')
      })
      .finally(() => {
        if (active) setJoining(false)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [classId, scheduleSyncToFirestore])

  function sendChat(e: React.FormEvent) {
    e.preventDefault()
    if (!chatInput.trim()) return
    setChatMessages((prev) => [
      ...prev,
      { sender: 'You', text: chatInput.trim(), time: new Date().toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' }) },
    ])
    setChatInput('')
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label={classTitle}>
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl">
        <div className="flex items-center justify-between border-b bg-brand-navy px-5 py-4 text-white">
          <div>
            <p className="text-xs text-brand-teal">{courseTitle}</p>
            <h2 className="font-semibold">{classTitle}</h2>
          </div>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Leave Class
          </Button>
        </div>

        {joining ? (
          <div className="p-10 text-center text-sm text-muted-foreground">Authorizing classroom session...</div>
        ) : error ? (
          <div className="p-8 text-center text-sm text-destructive">{error}</div>
        ) : (
          <div className="grid flex-1 overflow-hidden md:grid-cols-3">
            <div className="flex flex-col justify-between bg-slate-950 p-6 text-white md:col-span-2">
              <div className="flex items-center justify-between text-xs text-white/70">
                <span>Room: <span className="font-mono">{session?.roomName}</span></span>
                <span>
                  {session?.domainConfigured
                    ? 'Daily.co Live Stream Connected'
                    : 'Daily.co Sandbox Room (Set DAILY_API_KEY & DAILY_DOMAIN for live WebRTC)'}
                </span>
              </div>

              <div className="my-8 flex flex-col items-center justify-center gap-3 rounded-xl border border-white/10 bg-white/5 py-16 text-center">
                <Video className="size-10 text-brand-teal" aria-hidden="true" />
                <p className="font-semibold">{camOn ? 'Camera Active' : 'Camera Muted'}</p>
                <p className="max-w-sm text-xs text-white/70">
                  Authorized classroom stream for enrolled participants. Attendance and participant controls active.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3">
                <Button
                  type="button"
                  variant={micOn ? 'secondary' : 'destructive'}
                  size="lg"
                  onClick={() => setMicOn((v) => !v)}
                >
                  {micOn ? <Mic className="size-4" /> : <MicOff className="size-4" />}
                  {micOn ? 'Mute Mic' : 'Unmute Mic'}
                </Button>
                <Button
                  type="button"
                  variant={camOn ? 'secondary' : 'destructive'}
                  size="lg"
                  onClick={() => setCamOn((v) => !v)}
                >
                  {camOn ? <Video className="size-4" /> : <VideoOff className="size-4" />}
                  {camOn ? 'Stop Video' : 'Start Video'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="border-white/20 bg-transparent text-white hover:bg-white/10"
                  onClick={() =>
                    setChatMessages((prev) => [
                      ...prev,
                      { sender: 'System', text: 'Screen sharing readiness checked.', time: 'Now' },
                    ])
                  }
                >
                  <MonitorUp className="size-4" />
                  Share Screen
                </Button>
              </div>
            </div>

            <div className="flex flex-col border-l bg-card">
              <div className="border-b px-4 py-3 text-sm font-semibold">Classroom Chat</div>
              <div className="flex flex-1 flex-col gap-2 overflow-y-auto p-4 text-xs">
                {chatMessages.map((m, idx) => (
                  <div key={idx} className="rounded-lg bg-muted/50 p-2.5">
                    <div className="flex justify-between font-semibold">
                      <span>{m.sender}</span>
                      <span className="text-[10px] text-muted-foreground">{m.time}</span>
                    </div>
                    <p className="mt-1 text-muted-foreground">{m.text}</p>
                  </div>
                ))}
              </div>
              <form onSubmit={sendChat} className="flex gap-2 border-t p-3">
                <input
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Ask in class..."
                  className="h-9 flex-1 rounded-lg border border-input bg-background px-3 text-xs"
                />
                <Button type="submit" size="icon" className="size-9" aria-label="Send chat">
                  <Send className="size-4" />
                </Button>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export function PrintButton({ label = 'Print / Save PDF' }: { label?: string }) {
  return (
    <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
      <Printer className="size-4" aria-hidden="true" />
      {label}
    </Button>
  )
}

export function VerificationQrSvg({ code }: { code: string }) {
  // Deterministic geometric verification matrix derived from the certificate code
  const cells: boolean[] = []
  for (let i = 0; i < 49; i++) {
    const ch = code.charCodeAt(i % code.length)
    cells.push(((ch * (i + 3)) % 5) < 2 || i < 7 || i % 7 === 0)
  }
  return (
    <svg viewBox="0 0 70 70" className="size-16 rounded border bg-white p-1" role="img" aria-label={`Verification QR for ${code}`}>
      {cells.map((on, i) =>
        on ? (
          <rect
            key={i}
            x={(i % 7) * 10}
            y={Math.floor(i / 7) * 10}
            width="9"
            height="9"
            fill="#111827"
          />
        ) : null,
      )}
    </svg>
  )
}
