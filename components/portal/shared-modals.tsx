'use client'

import { useEffect, useRef, useState } from 'react'
import DailyIframe, { type DailyCall, type DailyParticipant } from '@daily-co/daily-js'
import { getBlob, ref } from 'firebase/storage'
import {
  AlertCircle,
  FileText,
  Loader2,
  Lock,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  Printer,
  Send,
  ShieldCheck,
  Users,
  Video,
  VideoOff,
  X,
} from 'lucide-react'
import { useFirebase } from '@/components/firebase/firebase-provider'
import { Button } from '@/components/ui/button'
import { auth, storage } from '@/lib/firebase/client'
import type { LiveClass } from '@/lib/types'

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
  action = 'join',
  onClose,
  onStatusUpdated,
}: {
  classId: string
  classTitle: string
  courseTitle: string
  action?: 'start' | 'join'
  onClose: () => void
  onStatusUpdated?: (updatedClass: LiveClass) => void
}) {
  const { scheduleSyncToFirestore } = useFirebase()
  const videoContainerRef = useRef<HTMLDivElement | null>(null)
  const callFrameRef = useRef<DailyCall | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const onStatusUpdatedRef = useRef(onStatusUpdated)
  onStatusUpdatedRef.current = onStatusUpdated

  const [joining, setJoining] = useState(true)
  const [error, setError] = useState('')
  const [callError, setCallError] = useState('')
  const [connected, setConnected] = useState(false)
  const [endingClass, setEndingClass] = useState(false)
  const [session, setSession] = useState<{
    provider: string
    roomName: string
    roomUrl: string
    token: string
    isOwner: boolean
    userName: string
  } | null>(null)
  const [micOn, setMicOn] = useState(true)
  const [camOn, setCamOn] = useState(true)
  const [screenSharing, setScreenSharing] = useState(false)
  const [participants, setParticipants] = useState<
    { id: string; name: string; isOwner: boolean; isLocal: boolean; audio: boolean; video: boolean }[]
  >([])
  const [chatInput, setChatInput] = useState('')
  const [chatMessages, setChatMessages] = useState<{ sender: string; text: string; time: string }[]>([
    { sender: 'Classroom System', text: 'Attendance recorded automatically upon authorized Daily.co entry.', time: 'Now' },
  ])

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    setJoining(true)
    setError('')
    setCallError('')

    async function authorizeEntry() {
      try {
        const idToken = await auth.currentUser?.getIdToken().catch(() => null)
        const headers: Record<string, string> = { 'Content-Type': 'application/json' }
        if (idToken) headers.Authorization = `Bearer ${idToken}`

        const r = await fetch('/api/classes', {
          method: 'POST',
          headers,
          body: JSON.stringify({ action, classId }),
          signal: controller.signal,
        })
        const d = (await r.json()) as {
          error?: string
          liveClass?: LiveClass
          access?: {
            provider: string
            token: string
            roomName: string
            roomUrl: string
            isOwner: boolean
            domainConfigured: boolean
          }
        }
        if (!r.ok || !d.access?.token || !d.access?.roomUrl) {
          throw new Error(d.error || 'Daily.co classroom authorization failed.')
        }
        if (!active) return

        if (d.liveClass) {
          onStatusUpdatedRef.current?.(d.liveClass)
        }
        setSession({
          provider: d.access.provider,
          roomName: d.access.roomName || d.liveClass?.roomName || classId,
          roomUrl: d.access.roomUrl,
          token: d.access.token,
          isOwner: Boolean(d.access.isOwner),
          userName: auth.currentUser?.displayName || 'Participant',
        })
        scheduleSyncToFirestore()
      } catch (e) {
        if (!active || (e instanceof DOMException && e.name === 'AbortError')) return
        setError(e instanceof Error ? e.message : 'Unable to join classroom.')
      } finally {
        if (active) setJoining(false)
      }
    }

    void authorizeEntry()

    return () => {
      active = false
      controller.abort()
    }
  }, [action, classId, scheduleSyncToFirestore])

  useEffect(() => {
    const container = videoContainerRef.current
    if (!container || !session) return

    let disposed = false
    const callFrame = DailyIframe.createFrame(container, {
      showLeaveButton: false,
      showFullscreenButton: true,
      iframeStyle: {
        width: '100%',
        height: '100%',
        minHeight: '420px',
        border: '0',
        borderRadius: '0.75rem',
      },
    })
    callFrameRef.current = callFrame

    const syncParticipants = () => {
      if (disposed) return
      const map = callFrame.participants() as Record<string, DailyParticipant>
      const list = Object.values(map).map((p) => ({
        id: p.session_id,
        name: p.user_name || (p.owner ? 'Tutor Host' : 'Student'),
        isOwner: Boolean(p.owner),
        isLocal: Boolean(p.local),
        audio: Boolean(p.audio),
        video: Boolean(p.video),
      }))
      setParticipants(list)
      const local = map.local
      if (local) {
        setMicOn(Boolean(local.audio))
        setCamOn(Boolean(local.video))
        setScreenSharing(Boolean(local.screen))
      }
    }

    callFrame.on('joined-meeting', () => {
      if (disposed) return
      setConnected(true)
      setCallError('')
      syncParticipants()
    })
    callFrame.on('participant-joined', syncParticipants)
    callFrame.on('participant-updated', syncParticipants)
    callFrame.on('participant-left', syncParticipants)
    callFrame.on('left-meeting', () => {
      if (disposed) return
      setConnected(false)
      onCloseRef.current()
    })
    callFrame.on('app-message', (ev) => {
      if (disposed || !ev?.data || typeof ev.data !== 'object') return
      const msg = ev.data as { kind?: string; sender?: string; text?: string; time?: string }
      if (msg.kind === 'chat' && msg.text) {
        setChatMessages((prev) => [
          ...prev,
          {
            sender: msg.sender || 'Participant',
            text: msg.text!,
            time: msg.time || new Date().toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' }),
          },
        ])
      }
    })
    callFrame.on('error', (ev) => {
      if (disposed) return
      setCallError(ev?.errorMsg || 'Live video connection encountered an error.')
    })

    void callFrame
      .join({
        url: session.roomUrl,
        token: session.token,
      })
      .catch((err) => {
        if (disposed) return
        setCallError(
          err instanceof Error
            ? `Failed to connect to Daily.co room: ${err.message}`
            : 'Failed to connect to Daily.co video room.',
        )
      })

    return () => {
      disposed = true
      callFrameRef.current = null
      void callFrame
        .leave()
        .catch(() => {})
        .finally(() => {
          void callFrame.destroy().catch(() => {})
        })
    }
  }, [session])

  function toggleMic() {
    const cf = callFrameRef.current
    if (!cf) return
    const next = !micOn
    cf.setLocalAudio(next)
    setMicOn(next)
  }

  function toggleCamera() {
    const cf = callFrameRef.current
    if (!cf) return
    const next = !camOn
    cf.setLocalVideo(next)
    setCamOn(next)
  }

  async function toggleScreenShare() {
    const cf = callFrameRef.current
    if (!cf) return
    try {
      if (screenSharing) {
        cf.stopScreenShare()
        setScreenSharing(false)
      } else {
        await cf.startScreenShare()
        setScreenSharing(true)
      }
    } catch {
      setScreenSharing(false)
    }
  }

  async function handleLeave() {
    const cf = callFrameRef.current
    if (cf) {
      await cf.leave().catch(() => {})
    }
    onClose()
  }

  async function handleEndClassForAll() {
    if (!session?.isOwner || endingClass) return
    setEndingClass(true)
    try {
      const idToken = await auth.currentUser?.getIdToken().catch(() => null)
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (idToken) headers.Authorization = `Bearer ${idToken}`
      const res = await fetch('/api/classes', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'status',
          classId,
          status: 'completed',
          recordingPath: `recordings/${classId}.mp4`,
        }),
      })
      const data = (await res.json()) as { liveClass?: LiveClass }
      if (res.ok && data.liveClass) {
        onStatusUpdatedRef.current?.(data.liveClass)
        scheduleSyncToFirestore()
      }
    } finally {
      setEndingClass(false)
      await handleLeave()
    }
  }

  function sendChat(e: React.FormEvent) {
    e.preventDefault()
    if (!chatInput.trim()) return
    const text = chatInput.trim()
    const time = new Date().toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' })
    const sender = session?.userName || 'You'
    setChatMessages((prev) => [...prev, { sender: 'You', text, time }])
    callFrameRef.current?.sendAppMessage({ kind: 'chat', sender, text, time }, '*')
    setChatInput('')
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label={classTitle}>
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-brand-navy px-5 py-3.5 text-white">
          <div>
            <p className="text-xs text-brand-teal">{courseTitle}</p>
            <h2 className="font-semibold">{classTitle}</h2>
          </div>
          <div className="flex items-center gap-2">
            {session?.isOwner && (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={endingClass}
                onClick={handleEndClassForAll}
              >
                {endingClass ? 'Completing...' : 'End & Complete Class'}
              </Button>
            )}
            <Button type="button" variant="secondary" size="sm" onClick={handleLeave}>
              Leave Class
            </Button>
          </div>
        </div>

        {joining ? (
          <div className="flex flex-col items-center justify-center gap-3 p-12 text-center text-sm text-muted-foreground">
            <Loader2 className="size-6 animate-spin text-brand-royal" aria-hidden="true" />
            <p>Authorizing Daily.co classroom session and generating meeting token...</p>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-3 p-10 text-center">
            <AlertCircle className="size-8 text-destructive" aria-hidden="true" />
            <p className="max-w-lg text-sm font-medium text-destructive">{error}</p>
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        ) : (
          <div className="grid flex-1 overflow-hidden lg:grid-cols-4">
            <div className="flex flex-col justify-between bg-slate-950 p-4 text-white lg:col-span-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-white/80">
                <span>
                  Room: <span className="font-mono">{session?.roomName}</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span
                    className={`inline-block size-2 rounded-full ${connected ? 'bg-emerald-400' : 'bg-amber-400'}`}
                  />
                  {connected ? 'Daily.co Live Stream Connected' : 'Connecting to Daily.co room...'}
                </span>
              </div>

              {callError && (
                <div className="mb-2 rounded-lg border border-destructive/50 bg-destructive/20 px-3 py-2 text-xs text-red-200">
                  {callError}
                </div>
              )}

              <div
                ref={videoContainerRef}
                className="relative flex-1 min-h-[420px] w-full overflow-hidden rounded-xl border border-white/10 bg-black"
              />

              <div className="mt-3 flex flex-wrap items-center justify-center gap-3">
                <Button
                  type="button"
                  variant={micOn ? 'secondary' : 'destructive'}
                  size="default"
                  onClick={toggleMic}
                >
                  {micOn ? <Mic className="size-4" /> : <MicOff className="size-4" />}
                  {micOn ? 'Mute Mic' : 'Unmute Mic'}
                </Button>
                <Button
                  type="button"
                  variant={camOn ? 'secondary' : 'destructive'}
                  size="default"
                  onClick={toggleCamera}
                >
                  {camOn ? <Video className="size-4" /> : <VideoOff className="size-4" />}
                  {camOn ? 'Camera Off' : 'Camera On'}
                </Button>
                <Button
                  type="button"
                  variant={screenSharing ? 'secondary' : 'outline'}
                  size="default"
                  className={screenSharing ? '' : 'border-white/20 bg-transparent text-white hover:bg-white/10'}
                  onClick={toggleScreenShare}
                >
                  {screenSharing ? <MonitorOff className="size-4" /> : <MonitorUp className="size-4" />}
                  {screenSharing ? 'Stop Share' : 'Share Screen'}
                </Button>
              </div>
            </div>

            <div className="flex flex-col border-l bg-card lg:col-span-1">
              <div className="border-b px-4 py-3">
                <div className="flex items-center justify-between text-sm font-semibold">
                  <span className="flex items-center gap-1.5">
                    <Users className="size-4 text-brand-royal" aria-hidden="true" />
                    Participants ({participants.length})
                  </span>
                </div>
                {participants.length > 0 && (
                  <ul className="mt-2 flex max-h-28 flex-col gap-1 overflow-y-auto text-xs">
                    {participants.map((p) => (
                      <li key={p.id} className="flex items-center justify-between rounded bg-muted/40 px-2 py-1">
                        <span className="truncate font-medium">
                          {p.name}
                          {p.isLocal ? ' (You)' : ''}
                          {p.isOwner ? ' · Host' : ''}
                        </span>
                        <span className="flex items-center gap-1 text-muted-foreground">
                          {p.audio ? <Mic className="size-3 text-success" /> : <MicOff className="size-3" />}
                          {p.video ? <Video className="size-3 text-success" /> : <VideoOff className="size-3" />}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="border-b px-4 py-2.5 text-sm font-semibold">Classroom Chat</div>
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
                  placeholder="Message classroom..."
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
