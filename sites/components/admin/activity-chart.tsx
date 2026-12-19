'use client'

import { useState } from 'react'

export interface DailyCounts {
  day: string
  members: number
  posts: number
  replies: number
}
const series = [
  { key: 'members', label: 'Registrierungen' },
  { key: 'posts', label: 'Beiträge' },
  { key: 'replies', label: 'Kommentare' },
] as const
const formatDay = (day: string) => new Date(day).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export function ActivityChart({ data }: { data: DailyCounts[] }) {
  const [period, setPeriod] = useState<7|30>(7)
  const [highlight, setHighlight] = useState<string>()
  const rows = data.slice(-period)
  const selected = rows.find(row => row.day === highlight)
  const total = (day: DailyCounts) => day.members + day.posts + day.replies
  const peak = Math.max(1,...rows.map(total))
  if (!rows.length) return null
  return <section aria-label="Aktivität im Zeitverlauf" className="fc-section-card fc-activity-chart">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-semibold">Aktivität im Zeitverlauf</h2>
      <div role="group" aria-label="Zeitraum" className="fc-inline-tabs">
        {([7,30] as const).map(days => <button key={days} type="button" aria-pressed={days===period}
          onClick={() => { setPeriod(days); setHighlight(undefined) }}>{days} Tage</button>)}
      </div>
    </div>
    <div className="fc-chart-key" aria-live="polite">
      {series.map(item => <span key={item.key} data-series={item.key}>
        <b>{selected ? selected[item.key] : rows.reduce((n,r)=>n+r[item.key],0)}</b> {item.label}
      </span>)}
      <strong>{selected ? formatDay(selected.day) : 'Gesamt'} (UTC)</strong>
    </div>
    <div className="fc-chart-bars" onMouseLeave={() => setHighlight(undefined)} role="group" aria-label="Aktivität pro Tag">
      {rows.map(row => <button key={row.day} type="button" aria-pressed={row.day === selected?.day}
        onMouseEnter={() => setHighlight(row.day)} onFocus={() => setHighlight(row.day)} onBlur={() => setHighlight(undefined)}
        onClick={() => setHighlight(row.day)}
        aria-label={formatDay(row.day) + ', ' + series.map(item => item.label+' '+row[item.key]).join(', ')}
        onKeyDown={e => {
          if (e.key === 'Escape') setHighlight(undefined)
          if (e.key === 'ArrowLeft') (e.currentTarget.previousElementSibling as HTMLElement | null)?.focus()
          if (e.key === 'ArrowRight') (e.currentTarget.nextElementSibling as HTMLElement | null)?.focus()
        }}>
        <span className="fc-chart-stack" aria-hidden>
          {series.map(item => <span data-series={item.key} key={item.key} style={{ height: `${row[item.key]*100/peak}%` }} />)}
        </span>
        {total(row)>0 && (period===7 || row.day===selected?.day) && <b aria-hidden>{total(row)}</b>}
      </button>)}
    </div>
    <div className="fc-chart-axis" aria-hidden>
      {rows.filter((_,i) => i===0 || i===rows.length-1 || i===Math.floor(rows.length/2)).map(row => <time dateTime={row.day} key={row.day}>{formatDay(row.day)}</time>)}
    </div>
    {rows.every(row => total(row)===0) && <p className="mt-2 text-sm text-muted-foreground">Keine Aktivität im gewählten Zeitraum.</p>}
    <details className="mt-3">
      <summary className="cursor-pointer py-3 text-sm font-medium text-primary">Tageswerte anzeigen</summary>
      <div className="overflow-auto"><table className="w-full text-right text-sm tabular-nums"><thead><tr>
        <th scope="col" className="text-left">Datum (UTC)</th>{series.map(s=><th key={s.key} scope="col">{s.label}</th>)}
      </tr></thead><tbody>
        {rows.map(row=><tr key={row.day}><th scope="row" className="text-left">{formatDay(row.day)}</th>
          {series.map(s=><td key={s.key}>{row[s.key]}</td>)}</tr>)}
      </tbody></table></div>
    </details>
  </section>
}
