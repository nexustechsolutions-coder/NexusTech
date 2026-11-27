import type { Metadata } from 'next'
import { RegisterForm } from '@/components/auth/auth-forms'

export const metadata: Metadata = { title: 'Create Account' }

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string }>
}) {
  const { role } = await searchParams
  const defaultRole = role === 'tutor' ? 'tutor' : 'student'
  return <RegisterForm defaultRole={defaultRole} />
}
