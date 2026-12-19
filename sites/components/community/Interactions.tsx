'use client'

import { useState } from 'react'
import { Check, HandHeart, HandHelping, Lightbulb, Star, X } from 'lucide-react'
import { fetchCommunityJson } from '@/lib/community-feed'
import { reactionKeys, reactionLabels, type PostInteractions, type ProjectScore } from '@/lib/community-interactions'

function useUpdate<T>(id: string, initial: T) {
  const [last, setLast] = useState<{ source: T; result: T } | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function save(kind: 'vote' | 'reaction' | 'rating', value: number | string | null) {
    if (pending) return
    setPending(true)
    setError('')
    try {
      const result = await fetchCommunityJson<T>('/api/interactions', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, kind, value }),
      })
      setLast({ source: initial, result })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Speichern fehlgeschlagen.')
    } finally { setPending(false) }
  }
  return { data: last && last.source === initial ? last.result : initial, save, error, pending }
}

const reactionIcon = { idea: Lightbulb, thanks: HandHeart, applause: HandHelping }

export function PostActions({ id, initial, signedIn }: { id: string; initial: PostInteractions; signedIn: boolean }) {
  const { data: { poll, mine, reactions }, save, error, pending } = useUpdate(id, initial)
  const total = poll?.counts.reduce((sum, n) => sum + n, 0) ?? 0
  return <div aria-busy={pending}>
    {poll && <div role="group" aria-label="Umfrage" className="fc-poll">
      {poll.options.map((label, index) => {
        const picked = index === poll.choice
        const share = total ? Math.round(poll.counts[index] / total * 100) : 0
        return <button key={index} type="button" aria-pressed={picked} disabled={!signedIn || pending}
          onClick={() => void save('vote', picked ? null : index)}>
          <span aria-hidden="true" className="fc-poll-fill" style={{ transform: `scaleX(${share/100})` }} />
          <span className="fc-poll-option">{picked && <Check size={17} aria-hidden />}{label}</span>
          <span className="tabular-nums">{share} %<span className="sr-only">, {poll.counts[index]} {poll.counts[index] === 1 ? 'Stimme' : 'Stimmen'}</span></span>
        </button>
      })}
      <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground" aria-live="polite">
        <span>{total === 1 ? '1 Stimme' : `${total} Stimmen`}</span>
        {poll.choice !== null && <button type="button" className="min-h-10 text-primary hover:underline" disabled={pending} onClick={() => void save('vote', null)}>Stimme zurücknehmen</button>}
        {!signedIn && <a className="text-primary underline" href="/login?callbackUrl=%2Fcommunity">Zum Abstimmen anmelden</a>}
      </div>
    </div>}
    <div role="group" aria-label="Reaktion" className="fc-reactions">
      {reactionKeys.map(key => {
        const Icon = reactionIcon[key]
        return signedIn || reactions[key] ? <button type="button" key={key} aria-pressed={mine === key}
          onClick={() => void save('reaction', mine === key ? null : key)} disabled={!signedIn || pending}>
          <Icon size={17} aria-hidden />{reactionLabels[key]}{reactions[key] > 0 && <strong>{reactions[key]}</strong>}
        </button> : null
      })}
    </div>
    {error && <p className="mt-2 text-sm text-destructive" role="alert">{error}</p>}
  </div>
}

export function ProjectStars({ id, initial, canRate }: { id: string; initial: ProjectScore; canRate: boolean }) {
  const { data, save, pending, error } = useUpdate(id, initial)
  const [preview, setPreview] = useState(0)
  const average = data.average?.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  const value = preview || data.mine || Math.round(data.average ?? 0)
  return <div>
    <div className="fc-stars" role="group" aria-label="Projektbewertung" aria-busy={pending}>
      {canRate ? <div onMouseLeave={() => setPreview(0)} className="inline-flex">
        {[1,2,3,4,5].map(n => {
          const label = n === 1 ? '1 Stern' : `${n} Sterne`
          return <button type="button" key={n} aria-label={label} title={label} aria-pressed={data.mine === n}
            disabled={pending} onMouseEnter={() => setPreview(n)} onFocus={() => setPreview(n)} onBlur={() => setPreview(0)}
            onClick={() => { setPreview(0); void save('rating', n) }}>
            <Star size={18} fill={value >= n ? 'currentColor' : 'none'} aria-hidden />
          </button>
        })}
      </div> : <Star size={17} fill={data.count ? 'currentColor' : 'none'} aria-hidden />}
      <span className="text-sm text-muted-foreground" aria-live="polite">
        {average ? <><b className="text-foreground">{average}</b> ({data.count})</> : 'Noch unbewertet'}
        {data.mine && <span className="sr-only">, deine Bewertung {data.mine} von 5</span>}
      </span>
      {canRate && data.mine && <button type="button" disabled={pending} onClick={() => void save('rating', null)} title="Bewertung entfernen" aria-label="Bewertung entfernen"><X size={15} /></button>}
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>
}
