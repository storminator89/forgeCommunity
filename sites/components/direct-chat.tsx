'use client'

import Link from 'next/link'
import { useState, useEffect } from 'react'
import { MessagesSquare, Users } from 'lucide-react'
import { useSession } from '@/lib/sites-auth/react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { fetchCommunityJson } from '@/lib/community-feed'
import { startForegroundPolling } from '@/lib/foreground-poll'

export function DirectChat({ userId, name }: { userId: string; name?: string | null }) {
  const { data: session } = useSession()
  const [busy, setBusy] = useState(false)
  const [error,setError] = useState('')
  if (!session?.user?.id || session.user.id === userId) return null

  async function start() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const room = await fetchCommunityJson<{channelId:string}>('/api/chat/direct', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId }),
      })
      // Restart the chat provider with the new room in its initial channel
      // list. No draft or previously selected room crosses this boundary.
      window.location.assign('/chat?channelId=' + encodeURIComponent(room.channelId))
    } catch (e) {
      setBusy(false)
      setError(e instanceof Error ? e.message : 'Chat nicht verfügbar.')
    }
  }

  return <div>
    <Button variant="outline" type="button" aria-label={name ? `Privater Chat mit ${name}` : 'Privaten Chat öffnen'} onClick={start} disabled={busy}>
      <MessagesSquare size={18} aria-hidden />{busy ? 'Chat wird geöffnet …' : 'Privater Chat'}
    </Button>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>
}

export function ChatPresence() {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [error,setError] = useState(false)
  const [revision,retry] = useState(0)
  const [saving,setSaving] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    setError(false)
    fetchCommunityJson<{enabled:boolean}>('/api/chat/presence', { signal: controller.signal, cache:'no-store' }).then(
      data => { if (!controller.signal.aborted) setEnabled(data.enabled) },
      () => { if (!controller.signal.aborted) setError(true) }
    )
    return () => controller.abort()
  }, [revision])
  useEffect(() => {
    if (!enabled) return
    return startForegroundPolling({ intervalMs: 30000, maxRetryMs: 90000, poll: async signal => {
      const result = await fetchCommunityJson<{ enabled: boolean }>('/api/chat/presence', {method:'POST', signal})
      if (!signal.aborted && !result.enabled) setEnabled(false)
    } })
  }, [enabled])

  async function change(checked: boolean) {
    setSaving(true)
    setError(false)
    try {
      const response = await fetchCommunityJson<{ enabled:boolean }>('/api/chat/presence', {
        method:'PUT', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify({ enabled: checked }),
      })
      setEnabled(response.enabled)
    } catch { setError(true) }
    finally { setSaving(false) }
  }
  return <div className="border-t px-4 py-3">
    <Link href="/members" className="mb-2 flex min-h-11 items-center gap-2 text-sm font-medium text-primary hover:underline">
      <Users size={17} aria-hidden />Privaten Chat starten
    </Link>
    <div className="flex items-center justify-between gap-2">
      <label htmlFor="chat-presence" className="text-sm font-medium">Online-Status zeigen</label>
      <Switch id="chat-presence" disabled={enabled === null || saving} aria-describedby="presence-description" checked={!!enabled} onCheckedChange={change} />
    </div>
    <p id="presence-description" className="mt-1.5 text-xs text-muted-foreground">Für deine Chatpartner, wenn du im Chat aktiv bist.</p>
    {error && <button className="mt-2 text-sm text-destructive" type="button" onClick={()=>retry(i=>i+1)}>Status erneut laden</button>}
  </div>
}
