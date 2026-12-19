import 'server-only';
import { d1SpaceDatabase } from './d1-space-reads';
import { reportScope } from './d1-report-queue';

export class ReportReviewError extends Error {
  constructor(message: string, public readonly status: number) { super(message); }
}

export async function reviewContentReport(actorId: string, reportId: string,
  status: 'DISMISSED' | 'RESOLVED', resolutionNote: string) {
  const db = d1SpaceDatabase();
  const reviewedAt = new Date();
  const [scope, decision] = await db.batch<{ role: string; visible: number }>([
    db.prepare(`SELECT a.role, EXISTS (
      SELECT 1 FROM ContentReport r WHERE r.id=?2 AND ${reportScope}
    ) visible FROM User a WHERE a.id=?1`).bind(actorId,reportId),
    db.prepare(`UPDATE ContentReport AS r SET status=?3, resolutionNote=?4, reviewedAt=?5, reviewedById=?1
      WHERE r.id=?2 AND r.status='OPEN' AND EXISTS (
        SELECT 1 FROM User a WHERE a.id=?1 AND ${reportScope}
      )`).bind(actorId,reportId,status,resolutionNote,reviewedAt.toISOString()),
  ]);
  const actor = scope.results[0];
  if (!actor || !['ADMIN','MODERATOR'].includes(actor.role)) throw new ReportReviewError('Nicht autorisiert', 403);
  if (!actor.visible) throw new ReportReviewError('Meldung nicht gefunden', 404);
  if (!decision.meta.changes) throw new ReportReviewError('Meldung wurde bereits bearbeitet',409);
  return { id: reportId, status, reviewedAt, reviewedById: actorId };
}
