import Link from 'next/link'
import { Info } from 'lucide-react'
import { Button } from '@/components/ui/button'

type Field = { name: string; label: string; type: string; autoComplete: string }

export function AuthCard({
  title,
  description,
  fields,
  submitLabel,
  footer,
  extra,
}: {
  title: string
  description: string
  fields: Field[]
  submitLabel: string
  footer: React.ReactNode
  extra?: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-6 rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
      <div className="flex flex-col gap-1.5 text-center">
        <h1 className="text-2xl font-bold">{title}</h1>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>

      <p role="status" className="flex gap-2 rounded-lg bg-warning/15 p-3 text-xs leading-relaxed">
        <Info className="size-4 shrink-0" aria-hidden="true" />
        Accounts are not available yet. Supabase Authentication must be connected before sign-up and sign-in
        can work.
      </p>

      <form className="flex flex-col gap-4" aria-disabled="true">
        {fields.map((f) => (
          <div key={f.name} className="flex flex-col gap-1.5">
            <label htmlFor={f.name} className="text-sm font-medium">
              {f.label}
            </label>
            <input
              id={f.name}
              name={f.name}
              type={f.type}
              autoComplete={f.autoComplete}
              disabled
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60"
            />
          </div>
        ))}
        {extra}
        <Button type="submit" size="lg" className="h-10" disabled>
          {submitLabel}
        </Button>
      </form>

      <div className="text-center text-sm text-muted-foreground">{footer}</div>
      <Link href="/" className="text-center text-sm font-medium text-brand-royal hover:underline">
        Back to home
      </Link>
    </div>
  )
}
