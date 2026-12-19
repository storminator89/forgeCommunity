import './globals.css'
import './studio.css'
import './experience.css'
import '@/assets/fonts/inter/inter.css'
import type { Metadata } from 'next'
import { Providers } from './providers'

export const metadata: Metadata = {
  title: 'ForgeCommunity',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/images/app/forge-192.png', apple: '/images/app/forge-180.png' },
  appleWebApp: { capable: true, title: 'ForgeCommunity', statusBarStyle: 'default' },
  description: 'Eine Plattform für Wachstum, Austausch und Zusammenarbeit',
}

// Force all pages to be dynamically rendered (no static prerendering)
// This fixes "Element type is invalid: undefined" errors in Docker builds
export const dynamic = 'force-dynamic'

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="de" suppressHydrationWarning>
      <body className="font-inter">
        <Providers>
          {children}
        </Providers>
      </body>
    </html>
  )
}
