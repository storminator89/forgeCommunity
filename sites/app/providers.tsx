// app/providers.tsx
'use client'

import { InstallationProvider } from '@/components/install-app'
import { SessionProvider } from "@/lib/sites-auth/react"
import { ThemeProvider } from "@/components/theme-provider"
import { ChatProvider } from "@/contexts/ChatContext"
import { NotificationProvider } from "@/contexts/NotificationContext"
import { Toaster } from "@/components/ui/sonner"

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
        <NotificationProvider>
          <ChatProvider>
            <InstallationProvider>{children}</InstallationProvider>
            <Toaster position="top-right" visibleToasts={2} duration={3500} />
          </ChatProvider>
        </NotificationProvider>
      </ThemeProvider>
    </SessionProvider>
  )
}
