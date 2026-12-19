import 'server-only';

import { NextResponse } from 'next/server';
import { d1SpaceDatabase, d1DateMs } from './d1-space-reads';
import { spaceErrorResponse, SpaceApiError } from './space-api';
import { MISSION_PARTICIPANT_LIMIT } from './space-missions';

type SpaceTarget = 'SPACE_DISCUSSION' | 'SPACE_REPLY' | 'SPACE_MISSION_CONTRIBUTION';

// Include exactly the content visible to the reporting account. Mission consent
// is per participation epoch and must cover both halves of a build-on.
const targetCtes = `WITH
  actor AS (SELECT id, role FROM User WHERE id=?1),
  readable AS (
    SELECT s.id, s.visibility, a.role='ADMIN' AS admin FROM Space s JOIN actor a
    WHERE a.role='ADMIN' OR s.visibility='PUBLIC' OR EXISTS (
      SELECT 1 FROM SpaceMember sm WHERE sm.spaceId=s.id AND sm.userId=a.id)
  ),
  mission AS (
    SELECT m.id, m.spaceId, s.admin FROM SpaceMissionContribution c
    JOIN SpaceMission m ON m.id=c.missionId JOIN readable s ON s.id=m.spaceId
    WHERE ?2='SPACE_MISSION_CONTRIBUTION' AND c.id=?3 AND s.visibility='PRIVATE'
  ),
  consent AS (
    SELECT mp.userId, mp.epoch FROM SpaceMissionParticipation mp
    JOIN mission m ON m.id=mp.missionId JOIN User u ON u.id=mp.userId AND u.role='USER'
    JOIN SpaceMember sm ON sm.spaceId=m.spaceId AND sm.userId=u.id
    WHERE mp.optedOutAt IS NULL ORDER BY mp.joinedAt, mp.userId LIMIT ${MISSION_PARTICIPANT_LIMIT}
  ),
  live AS (
    SELECT c.id,c.kind,c.authorId,c.targetContributionId FROM SpaceMissionContribution c
    JOIN mission m ON m.id=c.missionId JOIN consent a ON a.userId=c.authorId AND a.epoch=c.epoch
    WHERE c.hiddenAt IS NULL AND c.withdrawnAt IS NULL
    ORDER BY c.createdAt,c.id LIMIT ${2*MISSION_PARTICIPANT_LIMIT}
  ),
  target AS (
    SELECT d.spaceId, d.authorId FROM SpaceDiscussion d JOIN readable s ON s.id=d.spaceId
      WHERE ?2='SPACE_DISCUSSION' AND d.id=?3 AND (s.admin OR d.hiddenAt IS NULL)
    UNION ALL
    SELECT d.spaceId, r.authorId FROM SpaceReply r JOIN SpaceDiscussion d ON d.id=r.discussionId
      JOIN readable s ON s.id=d.spaceId WHERE ?2='SPACE_REPLY' AND r.id=?3
      AND (s.admin OR (d.hiddenAt IS NULL AND r.hiddenAt IS NULL))
    UNION ALL
    SELECT m.spaceId, c.authorId FROM mission m JOIN SpaceMissionContribution c ON c.missionId=m.id
      WHERE c.id=?3 AND (m.admin OR EXISTS (SELECT 1 FROM live p WHERE p.id=c.id AND
        (p.kind='INSIGHT' OR EXISTS(SELECT 1 FROM live i WHERE i.id=p.targetContributionId
          AND i.kind='INSIGHT' AND i.authorId<>p.authorId))))
  )`;

export async function createSpaceContentReport(input: {
  userId: string; targetType: SpaceTarget; targetId: string;
  reason: string; details: string | null; since: Date; softLimit: number;
}) {
  const { userId, targetType, targetId, reason, details, since, softLimit } = input;
  try {
    const db = d1SpaceDatabase();
    const id = crypto.randomUUID();
    const [write, read] = await db.batch<{ authorId: string; id: string | null }>([
      db.prepare(`${targetCtes} INSERT INTO ContentReport
        (id,reporterId,targetType,targetId,scopeSpaceId,reason,details,createdAt)
        SELECT ?4,?1,?2,?3,t.spaceId,?5,?6,?7 FROM target t WHERE t.authorId<>?1 AND
          (SELECT COUNT(*) FROM ContentReport WHERE reporterId=?1 AND ${d1DateMs('createdAt')}>=?8) < ?9
        ON CONFLICT(reporterId,targetType,targetId) DO NOTHING`)
        .bind(userId,targetType,targetId,id,reason,details,new Date().toISOString(),since.getTime(),softLimit),
      db.prepare(`${targetCtes} SELECT t.authorId,r.id FROM target t LEFT JOIN ContentReport r
        ON r.reporterId=?1 AND r.targetType=?2 AND r.targetId=?3 AND r.scopeSpaceId=t.spaceId`)
        .bind(userId,targetType,targetId),
    ]);
    const result = read.results[0];
    if (!result) throw new SpaceApiError('Inhalt nicht gefunden',404);
    if (result.authorId === userId) throw new SpaceApiError('Eigene Inhalte können nicht gemeldet werden',400);
    if (!result.id) throw new SpaceApiError('Zu viele Meldungen. Bitte später erneut versuchen.',429);
    const alreadyReported = write.meta.changes === 0;
    return NextResponse.json({ id:result.id, alreadyReported }, { status:alreadyReported ? 200 : 201,
      headers: { 'Cache-Control':'private, no-store' } });
  } catch (error) {
    return spaceErrorResponse(error,'Meldung konnte nicht gespeichert werden');
  }
}
