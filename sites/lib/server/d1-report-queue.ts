import 'server-only';
import { d1Date, d1DateMs, d1SpaceDatabase, type D1StoredDate } from './d1-space-reads';
import { SpaceApiError } from './space-api';
import { sanitizeHtmlPreviewServer, sanitizeTextServer } from './sanitize-html';

// The same scope is evaluated by the list, total and conditional decision.
// a = current account, r = report, both from the same primary snapshot.
export const reportScope = `(a.role = 'ADMIN' OR
  (a.role = 'MODERATOR' AND r.scopeSpaceId IS NULL AND r.targetType IN ('POST','COMMENT')))`;

type Row = {
  role: string; total: number; id: string | null; createdAt: D1StoredDate; reviewedAt: D1StoredDate | null;
  hidden: number; withdrawn: number; title: string | null; content: string | null;
  targetType: string; targetId: string; scopeSpaceId: string | null; reason: string; details: string | null;
  status: string; reviewedById: string | null; resolutionNote: string | null;
  targetDiscussionId: string | null; targetMissionId: string | null;
};

export async function listReports(userId: string, status: string, page: { take: number; skip: number }) {
  // The left join supplies a count even on empty pages. The scope predicate
  // runs before both COUNT and LIMIT to avoid disclosing private totals.
  const { results } = await d1SpaceDatabase().prepare(`
    WITH actor AS (SELECT role FROM User WHERE id = ?1),
    visible AS (
      SELECT r.* FROM ContentReport r JOIN actor a
      WHERE r.status = ?2 AND ${reportScope}
    ), queue AS (
      SELECT * FROM visible ORDER BY ${d1DateMs('createdAt')} DESC, id DESC LIMIT ?3 OFFSET ?4
    )
    SELECT a.role, (SELECT count(*) FROM visible) AS total, q.id, q.targetType, q.targetId,
      q.scopeSpaceId, q.reason, q.details, q.status, q.createdAt, q.reviewedAt, q.reviewedById, q.resolutionNote,
      rd.id AS targetDiscussionId, m.id AS targetMissionId,
      (m.id IS NOT NULL AND mc.withdrawnAt IS NOT NULL) AS withdrawn,
      (d.hiddenAt IS NOT NULL OR rd.hiddenAt IS NOT NULL OR
        (rd.id IS NOT NULL AND sr.hiddenAt IS NOT NULL) OR
        (m.id IS NOT NULL AND mc.hiddenAt IS NOT NULL)) AS hidden,
      COALESCE(p.title,d.title,rd.title,m.title) AS title,
      COALESCE(p.content, CASE WHEN cp.id IS NOT NULL THEN c.content END, d.content,
        CASE WHEN rd.id IS NOT NULL THEN sr.content END,
        CASE WHEN m.id IS NOT NULL THEN mc.content END) AS content
    FROM actor a LEFT JOIN queue q ON 1
    LEFT JOIN Post p ON q.targetType='POST' AND p.id=q.targetId AND p.published=1
    LEFT JOIN Comment c ON q.targetType='COMMENT' AND c.id=q.targetId
    LEFT JOIN Post cp ON cp.id=c.postId AND cp.published=1
    LEFT JOIN SpaceDiscussion d ON q.targetType='SPACE_DISCUSSION' AND a.role='ADMIN'
      AND d.id=q.targetId AND d.spaceId=q.scopeSpaceId
    LEFT JOIN SpaceReply sr ON q.targetType='SPACE_REPLY' AND a.role='ADMIN' AND sr.id=q.targetId
    LEFT JOIN SpaceDiscussion rd ON rd.id=sr.discussionId AND rd.spaceId=q.scopeSpaceId
    LEFT JOIN SpaceMissionContribution mc ON q.targetType='SPACE_MISSION_CONTRIBUTION'
      AND a.role='ADMIN' AND mc.id=q.targetId
    LEFT JOIN SpaceMission m ON m.id=mc.missionId AND m.spaceId=q.scopeSpaceId
      AND EXISTS(SELECT 1 FROM Space s WHERE s.id=m.spaceId AND s.visibility='PRIVATE')
    ORDER BY ${d1DateMs('q.createdAt')} DESC, q.id DESC
  `).bind(userId, status, page.take, page.skip).all<Row>();
  if (!['ADMIN','MODERATOR'].includes(results[0]?.role)) throw new SpaceApiError('Nicht autorisiert', 403);
  const items = results.filter(row => row.id !== null).map(row => ({
    id: row.id, targetType: row.targetType, targetId: row.targetId, scopeSpaceId: row.scopeSpaceId,
    reason: row.reason, details: row.details, status: row.status, createdAt: d1Date(row.createdAt),
    reviewedAt: row.reviewedAt === null ? null : d1Date(row.reviewedAt),
    reviewedById: row.reviewedById, resolutionNote: row.resolutionNote,
    targetDiscussionId: row.targetDiscussionId, targetMissionId: row.targetMissionId,
    targetAvailable: row.content !== null, targetHidden: Boolean(row.hidden), targetWithdrawn: Boolean(row.withdrawn),
    targetTitle: row.title === null ? null : sanitizeTextServer(row.title).slice(0, 120),
    targetPreview: row.content === null ? null : sanitizeHtmlPreviewServer(row.content, 240),
  }));
  return { items, total: results[0].total, page: page.skip / page.take + 1, pageSize: page.take };
}
