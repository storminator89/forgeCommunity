import 'server-only';

import { randomUUID } from 'node:crypto';
import { d1DateMs } from './d1-space-reads';
import { assertD1ContentAccess, assertD1LearnerSnapshot, courseLearningDatabase, d1CourseSnapshotGuard,
  isD1CourseSnapshotConflict, readD1CourseSnapshot } from './d1-course-learning';
import { sanitizeTextServer } from '@/lib/server/sanitize-html';
import type { CourseQaLessonContextPair } from '@/lib/course-qa-context-contract';
import { CoursePathError } from '@/lib/server/course-path';
import { listD1CourseQuestions, readD1CourseQuestion, revalidateD1CourseQuestionIds } from '@/lib/server/d1-course-qa-read';

export class CourseQAError extends Error {
  constructor(message: string, public readonly status: number) { super(message); }
}

type Actor = { id: string; role?: string | null };
const MAX_ANSWERS = 100;
const MAX_DAILY_QUESTIONS = 10;
const MAX_DAILY_ANSWERS = 10;
const VISIBILITY_BATCH_SIZE = 200;
const idPattern = /^[A-Za-z0-9_-]{1,100}$/;
const requestPattern = /^[A-Za-z0-9_-]{8,100}$/;
function validatedId(id: string, kind: string) {
  if (!idPattern.test(id)) throw new CourseQAError(`${kind} nicht gefunden.`, 404);
}

function validatedRequestId(value: unknown) {
  if (typeof value !== 'string' || !requestPattern.test(value)) throw new CourseQAError('Ungültige Anfragekennung.', 400);
  return value;
}

function validatedText(value: unknown, min: number, max: number, label: string) {
  if (typeof value !== 'string' || value.length > max * 2) throw new CourseQAError(`${label} ist ungültig.`, 400);
  const result = sanitizeTextServer(value);
  if (result.length < min || result.length > max) throw new CourseQAError(`${label} muss ${min}–${max} Zeichen haben.`, 400);
  return result;
}

function validatedLessonContext(value: unknown): CourseQaLessonContextPair | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 2 ||
      !Object.hasOwn(value, 'publicationId') || !Object.hasOwn(value, 'contentId')) {
    throw new CourseQAError('Ungültiger Lektionskontext.', 400);
  }
  const { publicationId, contentId } = value as Record<string, unknown>;
  if (typeof publicationId !== 'string' || !idPattern.test(publicationId) ||
      typeof contentId !== 'string' || !idPattern.test(contentId)) throw new CourseQAError('Ungültiger Lektionskontext.', 400);
  return { publicationId, contentId };
}
function samePair(a: CourseQaLessonContextPair | null, b: CourseQaLessonContextPair | null) {
  return a?.publicationId === b?.publicationId && a?.contentId === b?.contentId;
}
function storedPair(row: { contextPublicationId: string | null; contextContentId: string | null }): CourseQaLessonContextPair | null {
  // A damaged half-pair must not gain a label. The DB CHECK prevents new half-pairs.
  return row.contextPublicationId === null && row.contextContentId === null ? null :
    { publicationId: row.contextPublicationId ?? '', contentId: row.contextContentId ?? '' };
}
function validatedSearch(value: unknown) {
  if (value !== undefined && typeof value !== 'string') throw new CourseQAError('Ungültige Suche.', 400);
  const q = (value as string | undefined ?? '').trim();
  if (q.length > 64 || /[\u0000-\u001f\u007f]/.test(q)) throw new CourseQAError('Ungültige Suche.', 400);
  return q;
}
type Cursor = { createdAt: Date; id: string };
function decodeCursor(raw: string | null, courseId: string, filter: string, q: string, pair: CourseQaLessonContextPair | null): Cursor | null {
  if (raw === null) return null;
  if (!raw || raw.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(raw)) throw new CourseQAError('Ungültiger Seitenzeiger.', 400);
  try {
    const data = Buffer.from(raw, 'base64url');
    if (data.toString('base64url') !== raw) throw new Error('noncanonical');
    const item = JSON.parse(data.toString('utf8'));
    const keys = ['v', 'courseId', 'filter', 'q', 'id', 'createdAt', ...(item.v === 2 ? ['lessonContext'] : [])];
    if (!item || Object.keys(item).length !== keys.length || Object.keys(item).some(key => !keys.includes(key)) ||
        !(item.v === 2 || (item.v === 1 && pair === null)) || item.courseId !== courseId || item.filter !== filter ||
        item.q !== q || typeof item.id !== 'string' || !idPattern.test(item.id) ||
        (item.v === 2 && !samePair(validatedLessonContext(item.lessonContext), pair))) throw new Error('scope');
    const createdAt = new Date(item.createdAt);
    if (!Number.isFinite(createdAt.getTime()) || createdAt.toISOString() !== item.createdAt) throw new Error('date');
    return { createdAt, id: item.id };
  } catch { throw new CourseQAError('Ungültiger Seitenzeiger.', 400); }
}
export async function listCourseQuestions(courseId: string, actor: Actor, params: URLSearchParams) {
  const allowed = new Set(['filter', 'q', 'cursor', 'publicationId', 'contentId']);
  if ([...params.keys()].some(key => !allowed.has(key) || params.getAll(key).length !== 1)) throw new CourseQAError('Ungültiger Filter.', 400);
  const filter = params.get('filter') ?? 'all';
  if (!['all', 'open', 'answered', 'hidden'].includes(filter)) throw new CourseQAError('Ungültiger Filter.', 400);
  const q = validatedSearch(params.get('q') ?? undefined);
  const pair = params.has('publicationId') || params.has('contentId') ? validatedLessonContext({ publicationId: params.get('publicationId'), contentId: params.get('contentId') }) : null;
  const cursor = decodeCursor(params.get('cursor'), courseId, filter, q, pair);
  return listD1CourseQuestions(courseId, actor, { filter, q, pair, cursor });
}

/** Recheck every retained list row without replacing the reader's pagination window. */
export async function revalidateCourseQuestionIds(courseId: string, actor: Actor, input: Record<string, unknown>) {
  const { ids, filter } = input;
  if (Object.keys(input).some(key => !['ids', 'filter', 'q', 'lessonContext'].includes(key))) throw new CourseQAError('Ungültige Fragenliste.', 400);
  if (!Array.isArray(ids) || ids.length > VISIBILITY_BATCH_SIZE || ids.some(id => typeof id !== 'string' || !idPattern.test(id)) ||
      new Set(ids).size !== ids.length) throw new CourseQAError('Ungültige Fragenliste.', 400);
  if (!['all', 'open', 'answered', 'hidden'].includes(filter as string)) throw new CourseQAError('Ungültiger Filter.', 400);
  const q = validatedSearch(input.q);
  const pair = validatedLessonContext(input.lessonContext);
  return revalidateD1CourseQuestionIds(courseId, actor, { ids: ids as string[], filter: filter as string, q, pair });
}

export async function readCourseQuestion(courseId: string, questionId: string, actor: Actor) {
  validatedId(questionId, 'Frage');
  return readD1CourseQuestion(courseId, questionId, actor);
}

// All write statements repeat the live access check. Earlier reads only give
// better errors and cannot authorize a later write after a change of role.
type Database = ReturnType<typeof courseLearningDatabase>;
const staff = "(c.instructorId=u.id OR (?3='ADMIN' AND u.role='ADMIN'))";
const enrolled = 'EXISTS (SELECT 1 FROM Enrollment e WHERE e.courseId=c.id AND e.userId=u.id)';
const scope = 'FROM Course c JOIN User u ON u.id=?1 WHERE c.id=?2 AND c.activePublicationId IS NOT NULL';
const moderator = `EXISTS (SELECT 1 ${scope} AND ${staff})`;
const reader = `EXISTS (SELECT 1 ${scope} AND (${staff} OR ${enrolled}))`;
const learner = `EXISTS (SELECT 1 ${scope} AND NOT ${staff} AND ${enrolled})`;
const conflict = () => new CourseQAError('Der Stand hat sich geändert. Bitte neu laden.', 409);
const questionMissing = () => new CourseQAError('Frage nicht gefunden.', 404);
const answerMissing = () => new CourseQAError('Antwort nicht gefunden.', 404);
const duplicate = () => new CourseQAError('Anfragekennung wurde schon anders verwendet.', 409);

async function authorize(db: Database, courseId: string, actor: Actor, action: 'ask' | 'reply' | 'moderate') {
  validatedId(courseId, 'Kurs');
  const args = [actor.id, courseId, actor.role ?? ''];
  const access = await db.prepare(`SELECT ${staff} AS staff, ${enrolled} AS learner ${scope}`)
    .bind(...args).first<{staff: number; learner: number}>();
  if (!access) throw new CourseQAError('Kurs nicht gefunden.', 404);
  if (action === 'ask' && (access.staff || !access.learner))
    throw new CourseQAError('Nur eingeschriebene Lernende können Fragen stellen.', 403);
  if (action === 'moderate' && !access.staff) throw new CourseQAError('Kein Zugriff auf die Kursmoderation.', 403);
  if (!access.staff && !access.learner) throw new CourseQAError('Kein Zugriff auf diesen Kurs.', 403);
  return args;
}

async function lessonGuard(db: Database, courseId: string, actor: Actor, pair: CourseQaLessonContextPair) {
  try {
    const snapshot = await readD1CourseSnapshot(db, actor, courseId);
    assertD1LearnerSnapshot(snapshot, {requireEnrollment:true, requirePublication:true});
    if (snapshot.course?.activePublicationId !== pair.publicationId) throw new CoursePathError('Publication changed', 412);
    if (snapshot.contents.some(row => row.parentId === pair.contentId)) throw new CoursePathError('Lesson not found', 404);
    assertD1ContentAccess(snapshot, pair.contentId);
    return d1CourseSnapshotGuard(db, snapshot);
  } catch (error) {
    if (error instanceof CoursePathError) throw new CourseQAError('Lektionskontext ist nicht verfügbar. Bitte neu laden.', error.status);
    throw error;
  }
}

export async function createCourseQuestion(courseId: string, actor: Actor, input: Record<string, unknown>) {
  if (Object.keys(input).some(key => !['title', 'body', 'requestId', 'lessonContext'].includes(key))) throw new CourseQAError('Ungültige Frage.', 400);
  const pair = validatedLessonContext(input.lessonContext);
  const title = validatedText(input.title, 5, 140, 'Titel');
  const body = validatedText(input.body, 10, 4000, 'Frage');
  const requestId = validatedRequestId(input.requestId);
  const db = courseLearningDatabase();
  const args = await authorize(db, courseId, actor, 'ask');
  const id = randomUUID();
  const lookup = db.prepare(`SELECT id,title,body,hiddenAt,contextPublicationId,contextContentId FROM CourseQuestion
    WHERE authorId=?1 AND courseId=?2 AND requestId=?4 AND ${learner}`).bind(...args,requestId);
  type Saved = {id:string; title:string; body:string; hiddenAt:string|null; contextPublicationId:string|null; contextContentId:string|null};
  let saved = await lookup.first<Saved>();
  if (!saved) {
    const guards = pair ? [await lessonGuard(db, courseId, actor, pair)] : [];
    const timestamp = new Date().toISOString().replace('Z','+00:00');
    const insert = db.prepare(`INSERT INTO CourseQuestion
      (id,courseId,authorId,requestId,title,body,contextPublicationId,contextContentId,createdAt,updatedAt)
      SELECT ?4,?2,?1,?5,?6,?7,?8,?9,?10,?10 WHERE ${learner}
        AND (SELECT COUNT(*) FROM CourseQuestion q WHERE q.courseId=?2 AND q.authorId=?1
          AND ${d1DateMs('q.createdAt')}>=?11)<${MAX_DAILY_QUESTIONS}
      ON CONFLICT(courseId,authorId,requestId) DO NOTHING`)
      .bind(...args,id,requestId,title,body,pair?.publicationId ?? null,pair?.contentId ?? null,timestamp,Date.now()-86400000);
    try { await db.batch([...guards, insert]); }
    catch (error) { if (isD1CourseSnapshotConflict(error)) throw conflict(); throw error; }
    saved = await lookup.first<Saved>();
    if (!saved) {
      await authorize(db,courseId,actor,'ask');
      throw new CourseQAError('Für heute wurden zu viele Fragen gestellt.', 429);
    }
  }
  if (saved.title !== title || saved.body !== body || !samePair(storedPair(saved),pair)) throw duplicate();
  if (saved.hiddenAt != null) throw questionMissing();
  const { question } = await readD1CourseQuestion(courseId,saved.id,actor);
  return { question, created: saved.id === id };
}

export async function createCourseAnswer(courseId: string, questionId: string, actor: Actor, input: Record<string, unknown>) {
  validatedId(questionId, 'Frage');
  const body = validatedText(input.body, 2, 4000, 'Antwort');
  const requestId = validatedRequestId(input.requestId);
  const db = courseLearningDatabase();
  const args = await authorize(db,courseId,actor,'reply');
  const id = randomUUID();
  const insert = db.prepare(`INSERT INTO CourseAnswer(id,questionId,authorId,requestId,body,createdAt)
    SELECT ?5,q.id,?1,?6,?7,?8 FROM CourseQuestion q
    WHERE q.id=?4 AND q.courseId=?2 AND q.hiddenAt IS NULL AND ${reader}
      AND (SELECT COUNT(*) FROM CourseAnswer WHERE questionId=q.id)<${MAX_ANSWERS}
      AND (${moderator} OR (SELECT COUNT(*) FROM CourseAnswer a JOIN CourseQuestion t ON t.id=a.questionId
        WHERE a.authorId=?1 AND t.courseId=?2 AND ${d1DateMs('a.createdAt')}>=?9)<${MAX_DAILY_ANSWERS})
    ON CONFLICT(questionId,authorId,requestId) DO NOTHING`)
    .bind(...args,questionId,id,requestId,body,new Date().toISOString().replace('Z','+00:00'),Date.now()-86400000);
  const lookup = db.prepare(`SELECT a.id,a.body,a.hiddenAt,(SELECT COUNT(*) FROM CourseAnswer WHERE questionId=q.id) AS total
    FROM CourseQuestion q LEFT JOIN CourseAnswer a ON a.questionId=q.id AND a.authorId=?1 AND a.requestId=?5
    WHERE q.id=?4 AND q.courseId=?2 AND q.hiddenAt IS NULL AND ${reader}`).bind(...args,questionId,requestId);
  const [,read] = await db.batch<{id:string|null;body:string|null;hiddenAt:string|null;total:number}>([insert,lookup]);
  const saved = read.results[0];
  if (!saved) throw questionMissing();
  if (!saved.id) {
    if (saved.total >= MAX_ANSWERS) throw new CourseQAError('Diese Frage hat das Limit von 100 Antworten erreicht.', 409);
    throw new CourseQAError('Für heute wurden zu viele Antworten in diesem Kurs geschrieben.', 429);
  }
  if (saved.body !== body) throw duplicate();
  if (saved.hiddenAt != null) throw answerMissing();
  const detail = await readD1CourseQuestion(courseId,questionId,actor);
  const answer = detail.answers.find(row => row.id===saved.id && !row.hidden);
  if (!answer) throw answerMissing();
  return { answer, created: saved.id === id };
}

export async function selectCourseAnswer(courseId: string, questionId: string, actor: Actor, input: Record<string, unknown>) {
  validatedId(questionId, 'Frage');
  const { answerId, expectedRevision } = input;
  if (!(answerId === null || (typeof answerId === 'string' && idPattern.test(answerId))) ||
      !(expectedRevision === null || (typeof expectedRevision === 'string' && idPattern.test(expectedRevision)))) {
    throw new CourseQAError('Antwort und aktueller Lösungsstand sind erforderlich.', 400);
  }
  const db = courseLearningDatabase();
  const args = await authorize(db,courseId,actor,'moderate');
  const { question, answers } = await readD1CourseQuestion(courseId,questionId,actor);
  if (question.hidden) throw questionMissing();
  if (answerId && !answers.some(row=>row.id === answerId && !row.hidden)) throw answerMissing();
  if (question.revision !== expectedRevision) throw conflict();
  if (question.acceptedAnswerId === answerId) return { acceptedAnswerId:answerId, revision:question.revision, changed:false };
  const revision = randomUUID();
  const timestamp = new Date().toISOString().replace('Z','+00:00');
  const [change] = await db.batch([
    db.prepare(`UPDATE CourseQuestion SET solutionRevision=?5,updatedAt=?6
      WHERE courseId=?2 AND id=?4 AND solutionRevision IS ?7 AND hiddenAt IS NULL AND ${moderator}
        AND (?8 IS NULL OR EXISTS (SELECT 1 FROM CourseAnswer WHERE id=?8 AND questionId=?4 AND hiddenAt IS NULL))`)
      .bind(...args,questionId,revision,timestamp,expectedRevision,answerId),
    db.prepare(`DELETE FROM CourseQuestionSolution WHERE questionId=?1
      AND EXISTS (SELECT 1 FROM CourseQuestion WHERE id=?1 AND solutionRevision=?2)`).bind(questionId,revision),
    db.prepare(`INSERT INTO CourseQuestionSolution(questionId,answerId,revision,createdAt)
      SELECT id,?3,?2,?4 FROM CourseQuestion WHERE id=?1 AND solutionRevision=?2 AND ?3 IS NOT NULL`)
      .bind(questionId,revision,answerId,timestamp),
  ]);
  if (change.meta.changes !== 1) throw conflict();
  return { acceptedAnswerId:answerId, revision, changed:true };
}

export async function hideCourseQuestion(courseId: string, questionId: string, actor: Actor, hidden: unknown) {
  validatedId(questionId, 'Frage');
  if (typeof hidden !== 'boolean') throw new CourseQAError('Ungültige Sichtbarkeit.', 400);
  const db = courseLearningDatabase();
  const args = await authorize(db,courseId,actor,'moderate');
  const now = new Date().toISOString().replace('Z','+00:00');
  const change = await db.prepare(`UPDATE CourseQuestion SET hiddenAt=CASE WHEN ?5=1 THEN COALESCE(hiddenAt,?6) ELSE NULL END,
    updatedAt=CASE WHEN (hiddenAt IS NOT NULL)<>?5 THEN ?6 ELSE updatedAt END
    WHERE id=?4 AND courseId=?2 AND ${moderator}`).bind(...args,questionId,Number(hidden),now).run();
  if (change.meta.changes !== 1) throw questionMissing();
  return { hidden };
}

export async function hideCourseAnswer(courseId: string, questionId: string, answerId: string, actor: Actor, hidden: unknown) {
  validatedId(questionId, 'Frage'); validatedId(answerId, 'Antwort');
  if (typeof hidden !== 'boolean') throw new CourseQAError('Ungültige Sichtbarkeit.', 400);
  const db = courseLearningDatabase();
  const args = await authorize(db,courseId,actor,'moderate');
  const now = new Date().toISOString().replace('Z','+00:00');
  const revision = randomUUID();
  const [change] = await db.batch([
    db.prepare(`UPDATE CourseAnswer SET hiddenAt=CASE WHEN ?6=1 THEN COALESCE(hiddenAt,?7) ELSE NULL END
      WHERE id=?5 AND questionId=?4 AND ${moderator}
        AND EXISTS (SELECT 1 FROM CourseQuestion WHERE id=?4 AND courseId=?2)`)
      .bind(...args,questionId,answerId,Number(hidden),now),
    ...(hidden ? [
      db.prepare(`UPDATE CourseQuestion SET solutionRevision=?6,updatedAt=?7
        WHERE id=?4 AND courseId=?2 AND ${moderator} AND EXISTS (
          SELECT 1 FROM CourseQuestionSolution s JOIN CourseAnswer a ON a.id=s.answerId AND a.questionId=s.questionId
          WHERE s.questionId=?4 AND s.answerId=?5 AND a.hiddenAt IS NOT NULL)`)
        .bind(...args,questionId,answerId,revision,now),
      db.prepare(`DELETE FROM CourseQuestionSolution WHERE questionId=?1 AND answerId=?2
        AND EXISTS (SELECT 1 FROM CourseQuestion WHERE id=?1 AND solutionRevision=?3)`)
        .bind(questionId,answerId,revision),
    ] : []),
  ]);
  if (change.meta.changes !== 1) throw answerMissing();
  return { hidden };
}
