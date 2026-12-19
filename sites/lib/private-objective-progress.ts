import { PRACTICE_SESSION_LIMIT, projectPracticeSelection } from '@/lib/formative-practice-availability';

const ID = /^[A-Za-z0-9_-]{8,100}$/;
const confidenceLevels = ['SURE', 'SOMEWHAT_SURE', 'UNSURE', 'GUESSED', 'MISSING'] as const;
export type ObjectiveConfidence = typeof confidenceLevels[number];
export type PrivateObjectiveProgress = {
  scope: 'latestSession'; snapshotId: string; sessionStartedAt: string | null;
  unavailable: boolean; unknownObjectiveItems: number;
  objectives: Array<{
    objectiveId: string; objectiveRevision: number; title: string;
    publishedItems: number; observedItems: number; attempts: number;
    patterns: Array<{ confidence: ObjectiveConfidence; correct: number; incorrect: number }>;
    availableForNewSession: boolean; nextAvailableAt: string | null;
  }>;
};
type Item = { itemId: string; itemRevision: number; objectiveTitle: string; correctIndex: number; options: string[] };
type Input = {
  snapshotId: string; items: Item[];
  states: Array<{ itemId: string; itemRevision: number; dueAt: Date }>;
  recent: Array<{ itemId: string; shownAt: Date }>;
  now: Date; evidence: string | null;
};
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function whole(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}
function clock(value: unknown, now: number): value is number {
  return whole(value, -8640000000000000, Math.min(now, 8640000000000000));
}

/** Pure projection of one bounded, authorized read snapshot. This is not a
 * knowledge score. Different IDs are observations, not independent evidence. */
export function projectPrivateObjectiveProgress(input: Input): PrivateObjectiveProgress {
  const unavailable: PrivateObjectiveProgress = { scope: 'latestSession', snapshotId: input.snapshotId,
    sessionStartedAt: null, unavailable: true, unknownObjectiveItems: 0, objectives: [] };
  let evidence: unknown;
  try { evidence = input.evidence && input.evidence.length <= 16384 ? JSON.parse(input.evidence) : null; }
  catch { return unavailable; }
  if (!record(evidence) || evidence.invalid || !Array.isArray(evidence.rows)
    || evidence.rows.length > PRACTICE_SESSION_LIMIT) return unavailable;
  const now = input.now.getTime();
  if (evidence.sessionCreatedAtMs === null) {
    if (evidence.answeredCount !== null || evidence.status !== null || evidence.hasPending !== null || evidence.rows.length) return unavailable;
  } else if (!clock(evidence.sessionCreatedAtMs, now)
    || !whole(evidence.answeredCount, 0, PRACTICE_SESSION_LIMIT)
    || !['ACTIVE', 'COMPLETE'].includes(String(evidence.status))
    || (evidence.hasPending !== 0 && evidence.hasPending !== 1)
    || (evidence.status === 'COMPLETE' && evidence.hasPending !== 0)) return unavailable;

  const groups = new Map<string, { dto: PrivateObjectiveProgress['objectives'][number]; items: Item[] }>();
  const byItem = new Map<string, string>();
  let unknownObjectiveItems = 0;
  for (const item of input.items) {
    const metadata = item as Item & { objectiveId?: unknown; objectiveRevision?: unknown };
    if (typeof metadata.objectiveId !== 'string' || !ID.test(metadata.objectiveId)
      || !whole(metadata.objectiveRevision, 1, Number.MAX_SAFE_INTEGER)) { unknownObjectiveItems++; continue; }
    const key = JSON.stringify([metadata.objectiveId, metadata.objectiveRevision]);
    let group = groups.get(key);
    if (!group) {
      group = { dto: { objectiveId: metadata.objectiveId, objectiveRevision: metadata.objectiveRevision,
        title: item.objectiveTitle, publishedItems: 0, observedItems: 0, attempts: 0,
        patterns: confidenceLevels.map(confidence => ({ confidence, correct: 0, incorrect: 0 })),
        availableForNewSession: false, nextAvailableAt: null }, items: [] };
      groups.set(key, group);
    }
    group.items.push(item); group.dto.publishedItems++;
    byItem.set(item.itemId, key);
  }
  const seen = new Set<string>();
  let attempts = 0;
  let pending = 0;
  let unanswered = 0;
  for (let index = 0; index < evidence.rows.length; index++) {
    const row: unknown = evidence.rows[index];
    if (!record(row) || row.ordinal !== index + 1 || typeof row.itemId !== 'string'
      || seen.has(row.itemId) || !clock(row.shownAtMs, now)
      || typeof evidence.sessionCreatedAtMs !== 'number' || row.shownAtMs < evidence.sessionCreatedAtMs) return unavailable;
    const item = input.items.find(candidate => candidate.itemId === row.itemId && candidate.itemRevision === row.itemRevision);
    if (!item || (row.answered !== 0 && row.answered !== 1) || (row.isPending !== 0 && row.isPending !== 1)) return unavailable;
    seen.add(row.itemId);
    const group = groups.get(byItem.get(item.itemId) ?? '');
    if (group) group.dto.observedItems++;
    if (row.isPending === 1) pending++;
    if (row.answered === 0) {
      unanswered++;
      if (unanswered > 1 || index !== evidence.rows.length - 1
        || evidence.status !== 'ACTIVE' || row.isPending !== 1) return unavailable;
      if (row.correct !== null || row.optionIndex !== null || row.confidence !== null || row.answeredAtMs !== null) return unavailable;
      continue;
    }
    if (row.isPending === 1 || (row.correct !== 0 && row.correct !== 1) || !whole(row.optionIndex, 0, item.options.length - 1)
      || (row.correct === 1) !== (row.optionIndex === item.correctIndex)
      || !clock(row.answeredAtMs, now) || row.answeredAtMs < row.shownAtMs) return unavailable;
    if (row.confidence !== null && !['SURE', 'SOMEWHAT_SURE', 'UNSURE', 'GUESSED'].includes(String(row.confidence))) return unavailable;
    const confidence = row.confidence === null ? 'MISSING' : row.confidence;
    if (!confidenceLevels.some(level => level === confidence)) return unavailable;
    attempts++;
    if (group) {
      group.dto.attempts++;
      const pattern = group.dto.patterns.find(value => value.confidence === confidence)!;
      if (row.correct === 1) pattern.correct++; else pattern.incorrect++;
    }
  }
  if (attempts !== (evidence.answeredCount ?? 0) || pending !== (evidence.hasPending ?? 0)) return unavailable;
  for (const group of groups.values()) {
    // Explicit NEW-session estimate: current-session exclusions are intentionally
    // absent, but schedules, revision checks and the recent-two gate are retained.
    const available = projectPracticeSelection({ ...input, items: group.items, sessionItemIds: [] });
    group.dto.availableForNewSession = available.candidates.length > 0;
    group.dto.nextAvailableAt = available.nextAvailableAt?.toISOString() ?? null;
  }
  return { scope: 'latestSession', snapshotId: input.snapshotId,
    sessionStartedAt: typeof evidence.sessionCreatedAtMs === 'number' ? new Date(evidence.sessionCreatedAtMs).toISOString() : null,
    unavailable: false, unknownObjectiveItems, objectives: [...groups.values()].map(group => group.dto) };
}
