const Analytics = () => null
import type { Metadata, Viewport } from 'next'
import { Geist_Mono, Inter, Plus_Jakarta_Sans } from 'next/font/google'
import { FirebaseErrorBoundary, FirebaseProvider } from '@/components/firebase/firebase-provider'
import { ThemeProvider } from '@/components/site/theme-provider'
import './globals.css'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono' })
const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-jakarta',
})

export const metadata: Metadata = {
  title: {
    default: 'Nexus E-Learning — Learn Without Limits',
    template: '%s | Nexus E-Learning',
  },
  description:
    'Nexus E-Learning is a premium online education marketplace connecting students with verified tutors for courses, live classes, examinations and certificates.',
  generator: 'v0.app',
  icons: {
    icon: [
      {
        url: '/icon-light-32x32.png',
        media: '(prefers-color-scheme: light)',
      },
      {
        url: '/icon-dark-32x32.png',
        media: '(prefers-color-scheme: dark)',
      },
      {
        url: '/icon.svg',
        type: 'image/svg+xml',
      },
    ],
    apple: '/apple-icon.png',
  },
}

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f7f8fb' },
    { media: '(prefers-color-scheme: dark)', color: '#0a0b10' },
  ],
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${jakarta.variable} ${geistMono.variable}`}
      suppressHydrationWarning
    >
      <body className="antialiased">
        <ThemeProvider>
          <FirebaseErrorBoundary>
            <FirebaseProvider>{children}</FirebaseProvider>
          </FirebaseErrorBoundary>
        </ThemeProvider>
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
