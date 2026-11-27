import { Logo } from '@/components/site/logo'

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-8 bg-background px-4 py-12">
      <Logo />
      <main className="w-full max-w-md">{children}</main>
    </div>
  )
}
