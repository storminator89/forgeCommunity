'use client'

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { Download, Smartphone } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface InstallEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const Installation = createContext<{ installed: boolean; prompt: InstallEvent | null; clear: () => void }>({
  installed: false, prompt: null, clear: () => {},
})

export function InstallationProvider({ children }: { children: ReactNode }) {
  const [prompt, setPrompt] = useState<InstallEvent | null>(null)
  const [installed, setInstalled] = useState(false)
  useEffect(() => {
    const capture = (e: Event) => { e.preventDefault(); setPrompt(e as InstallEvent) }
    const done = () => { setPrompt(null); setInstalled(true) }
    if (window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone) done()
    window.addEventListener('beforeinstallprompt', capture)
    window.addEventListener('appinstalled', done)
    if (window.isSecureContext && 'serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {
        // Embedded browsers and some privacy settings disallow workers.
      })
    }
    return () => {
      window.removeEventListener('beforeinstallprompt', capture)
      window.removeEventListener('appinstalled', done)
    }
  }, [])
  return <Installation.Provider value={{ installed, prompt, clear: () => setPrompt(null) }}>{children}</Installation.Provider>
}

export function InstallApp() {
  const { installed, prompt, clear } = useContext(Installation)
  const [failed, setFailed] = useState(false)
  async function install() {
    if (!prompt) return
    try {
      await prompt.prompt()
      await prompt.userChoice
    } catch { setFailed(true) }
    finally { clear() }
  }
  if (installed) return null
  return <div className="fc-surface flex flex-wrap items-center justify-between gap-4 p-5">
    <h2 className="flex items-center gap-2 font-semibold"><Smartphone size={19} aria-hidden />ForgeCommunity als App</h2>
    {prompt ? <Button type="button" variant="outline" onClick={install}><Download size={18} aria-hidden />App installieren</Button> :
      <details className="max-w-xl text-sm"><summary className="cursor-pointer py-3 font-medium text-primary">Zum Startbildschirm hinzufügen</summary>
        <p>Öffne die Seite im Browser. Wähle im Menü „App installieren“ oder auf dem iPhone unter „Teilen“ die Aktion „Zum Home-Bildschirm“.</p>
      </details>}
    {failed && <p role="alert" className="text-sm">Installation hier nicht verfügbar. Öffne das Menü deines Browsers.</p>}
  </div>
}
