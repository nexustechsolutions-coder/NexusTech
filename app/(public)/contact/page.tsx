'use client'

import { useState } from 'react'
import { CheckCircle2, Mail, MapPin, Phone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/site/page-header'

export default function ContactPage() {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [topic, setTopic] = useState('General Inquiry')
  const [message, setMessage] = useState('')
  const [sent, setSent] = useState(false)

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSent(true)
  }

  return (
    <>
      <PageHeader
        title="Contact Nexus E-Learning"
        description="Reach our support, safeguarding, or tutor onboarding teams in Nairobi."
      />
      <div className="mx-auto grid max-w-5xl gap-10 px-4 py-14 sm:px-6 lg:grid-cols-3 lg:px-8">
        <div className="flex flex-col gap-6">
          <div className="flex items-start gap-3 rounded-xl border bg-card p-5">
            <Mail className="mt-0.5 size-5 text-brand-teal" aria-hidden="true" />
            <div>
              <h2 className="font-semibold">Support Email</h2>
              <p className="text-sm text-muted-foreground">support@nexus-elearning.example</p>
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-xl border bg-card p-5">
            <Phone className="mt-0.5 size-5 text-brand-teal" aria-hidden="true" />
            <div>
              <h2 className="font-semibold">Safeguarding & Billing Desk</h2>
              <p className="text-sm text-muted-foreground">+254 700 000 001 (Mon–Fri, 8am–5pm EAT)</p>
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-xl border bg-card p-5">
            <MapPin className="mt-0.5 size-5 text-brand-teal" aria-hidden="true" />
            <div>
              <h2 className="font-semibold">Location</h2>
              <p className="text-sm text-muted-foreground">Nairobi, Kenya</p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-2">
          <div className="rounded-xl border bg-card p-6 sm:p-8">
            <h2 className="mb-4 text-xl font-semibold">Send us a message</h2>
            {sent ? (
              <div className="flex items-start gap-3 rounded-lg bg-success/10 p-4 text-sm text-success">
                <CheckCircle2 className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Message received</p>
                  <p className="mt-1 text-muted-foreground">
                    Thank you, {name}. Our support desk will respond to {email} regarding {topic}.
                  </p>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="c-name" className="text-sm font-medium">Your name</label>
                    <input
                      id="c-name"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="c-email" className="text-sm font-medium">Email</label>
                    <input
                      id="c-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="c-topic" className="text-sm font-medium">Topic</label>
                  <select
                    id="c-topic"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option>General Inquiry</option>
                    <option>Student Enrollment & Billing</option>
                    <option>Tutor Onboarding & Verification</option>
                    <option>Safeguarding & Privacy</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="c-msg" className="text-sm font-medium">Message</label>
                  <textarea
                    id="c-msg"
                    rows={4}
                    required
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    className="rounded-lg border border-input bg-background p-3 text-sm"
                  />
                </div>
                <Button type="submit" size="lg" className="h-10 self-start px-6">
                  Send message
                </Button>
              </form>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
