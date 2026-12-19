'use client'

import type { PrivateObjectiveProgress as Progress } from '@/lib/private-objective-progress'

const labels = { SURE: 'Sicher', SOMEWHAT_SURE: 'Eher sicher', UNSURE: 'Unsicher', GUESSED: 'Geraten', MISSING: 'Sicherheit nicht angegeben' }
function dateLabel(value: string) {
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date.toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : 'Zeitpunkt unbekannt'
}

/** Self-only, fresh GET evidence. No client persistence or inferred mastery. */
export function PrivateObjectiveProgress({ progress }: { progress: Progress }) {
  return <section className="mx-auto mt-6 w-full max-w-3xl rounded-xl border border-slate-200 bg-white p-5 text-slate-900" aria-label="Deine letzte Übungsrunde">
    <h2 className="text-lg font-semibold">Deine letzte Übungsrunde</h2>
    {progress.unavailable ? <p className="mt-2 text-sm">Die Lernzielbeobachtungen sind derzeit nicht verlässlich verfügbar. Daraus lässt sich kein Lernstand ableiten.</p> : <>
      <p className="mt-2 text-sm">Nur deine jüngste gespeicherte Runde zur aktuellen Übungsversion{progress.sessionStartedAt ? `, begonnen am ${dateLabel(progress.sessionStartedAt)}` : ': noch keine Runde gespeichert'}. Frühere Runden und andere Versionen sind nicht enthalten.</p>
      <p className="mt-2 text-sm">Diese Beobachtungen sind kein Nachweis der Beherrschung. Verschiedene Fragen sind nicht automatisch unabhängige Nachweise; eine spätere Wiederholung kann dieselbe Frage sein.</p>
      <details className="mt-4">
        <summary className="cursor-pointer py-2 font-medium">Lernzielbeobachtungen anzeigen ({progress.objectives.length})</summary>
        <ul className="space-y-4">
          {progress.objectives.map(objective => <li key={`${progress.snapshotId}:${objective.objectiveId}:${objective.objectiveRevision}`} className="rounded-lg border border-slate-200 p-4">
            <h3 className="font-semibold">{objective.title || 'Lernziel ohne Titel'} <span className="text-sm font-normal">(Revision {objective.objectiveRevision})</span></h3>
            <p className="mt-1 text-sm font-medium">{objective.attempts === 0 ? 'In dieser Runde noch nicht geprüft' : 'Noch nicht ausreichend geprüft'}</p>
            <p className="mt-2 text-sm">{objective.observedItems} verschiedene Fragen geöffnet · {objective.attempts} Antworten abgegeben · {objective.publishedItems} Fragen veröffentlicht</p>
            {objective.observedItems > objective.attempts && <p className="mt-1 text-sm">{objective.observedItems - objective.attempts} geöffnet, aber nicht beantwortet. Das zählt weder als richtig noch als falsch.</p>}
            {objective.attempts > 0 && <ul className="mt-2 space-y-1 text-sm" aria-label="Antwortmuster nach angegebener Sicherheit">
              {objective.patterns.filter(pattern => pattern.correct + pattern.incorrect > 0).map(pattern => <li key={pattern.confidence}>
                {labels[pattern.confidence]}: {pattern.correct} richtig, {pattern.incorrect} falsch
              </li>)}
            </ul>}
            <p className="mt-2 text-sm">Nächste Übungsmöglichkeit in einer neuen Sitzung: {objective.availableForNewSession ? 'voraussichtlich jetzt.' : objective.nextAvailableAt ? `voraussichtlich ab ${dateLabel(objective.nextAvailableAt)}.` : 'derzeit kein verlässlicher Zeitpunkt.'}</p>
            {objective.publishedItems < 2 && <p className="mt-1 text-sm">Für dieses Lernziel ist keine andere Frage veröffentlicht.</p>}
          </li>)}
        </ul>
        {progress.unknownObjectiveItems > 0 && <p className="mt-3 text-sm">{progress.unknownObjectiveItems} veröffentlichte Fragen haben keine verlässlich zuordenbare Lernzielversion. Sie werden nicht mit anderen Lernzielen zusammengezählt.</p>}
      </details>
      <p className="mt-3 text-sm">Die Zeitangaben berücksichtigen Wiederholungssperren, versprechen aber keine bestimmte nächste Frage. Schließe eine laufende Sitzung zuerst ab und prüfe den Stand erneut. Es werden keine Noten, XP oder Zertifikate daraus vergeben.</p>
    </>}
  </section>
}
