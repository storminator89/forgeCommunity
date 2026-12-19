import 'server-only';

import { VERIFIED_COURSE_BADGE } from '@/lib/course-achievement-badge';
import { courseLearningDatabase, d1CourseSnapshotGuard, d1PublicationNodes, readD1CourseSnapshot } from './d1-course-learning';
import { d1CourseRewardStatements, d1RewardNodes } from './d1-course-rewards';
import { INVITATION_MAX_VERSION, INVITATION_NOTICE_TYPE } from './space-mission-invitation-state';

type Database = ReturnType<typeof courseLearningDatabase>;
type Operation = ReturnType<Database['prepare']>;
export const instant = () => new Date().toISOString().replace('Z','+00:00');

// D1 batches abort on a failing statement. A lost permission, stale source
// or new certificate must abort every dependent statement, even the first one.
// Conditions are static SQL from this module or the calling route.
export function guard(db: Database, condition: string, ...values: unknown[]) {
  return db.prepare(`SELECT CASE WHEN (${condition}) THEN 1 ELSE json('D1_COURSE_SNAPSHOT_CONFLICT') END AS ok`).bind(...values);
}

type Affected = 'course' | 'instructor' | 'member';
export function revokeAwards(db: Database, kind: Affected, id: string, now: string) {
  const operation = crypto.randomUUID();
  const predicate = kind === 'member' ? 'r.userId=?1' : kind === 'course' ? 'r.sourceId=?1'
    : 'r.sourceId IN (SELECT id FROM Course WHERE instructorId=?1)';
  const reason = kind === 'member' ? 'ACCOUNT_INELIGIBLE' : 'COURSE_REMOVED';
  const affected = `SELECT r.userId,r.sourceId FROM RewardLedger r JOIN RewardLedgerChange h
    ON h.ledgerId=r.id AND h.id=?1 || ':revoke:' || r.id AND h.version=r.stateVersion`;
  const paths = kind === 'member' ? 'p.userId=?3' : `EXISTS (
    SELECT 1 FROM affected a JOIN LearningPathwayCourse pc ON pc.courseId=a.sourceId
    WHERE a.userId=p.userId AND pc.pathwayId=p.pathwayId)`;
  return [
    db.prepare(`INSERT INTO RewardLedgerChange(id,ledgerId,version,type,reason,pointsDelta,createdAt)
      SELECT ?2 || ':revoke:' || r.id,r.id,r.stateVersion+1,'REVOKED',?3,-50,?4
      FROM RewardLedger r WHERE r.eventType='COURSE_COMPLETED' AND r.revokedAt IS NULL AND ${predicate}`)
      .bind(id,operation,reason,now),
    db.prepare(`UPDATE RewardLedger SET revokedAt=?2,stateVersion=stateVersion+1
      WHERE EXISTS (SELECT 1 FROM RewardLedgerChange h WHERE h.id=?1 || ':revoke:' || RewardLedger.id
        AND h.ledgerId=RewardLedger.id AND h.version=RewardLedger.stateVersion+1)`).bind(operation,now),
    db.prepare(`WITH affected AS (${affected}) DELETE FROM UserBadge
      WHERE badgeId=?2 AND ${kind === 'member' ? 'userId=?3' : 'userId IN (SELECT userId FROM affected)'}
        AND NOT EXISTS (SELECT 1 FROM RewardLedger r WHERE r.userId=UserBadge.userId
          AND r.eventType='COURSE_COMPLETED' AND r.revokedAt IS NULL)`)
      .bind(operation,VERIFIED_COURSE_BADGE.id,...(kind==='member' ? [id] : [])),
    db.prepare(`WITH affected AS (${affected}) INSERT INTO LearningPathwayChange
      (id,userId,pathwayId,version,type,reason,createdAt)
      SELECT ?1 || ':path:' || hex(p.userId) || ':' || hex(p.pathwayId),p.userId,p.pathwayId,
        p.stateVersion+1,'REVOKED','${kind === 'member' ? 'ACCOUNT_INELIGIBLE' : 'REWARD_INVALIDATED'}',?2
      FROM LearningPathwayParticipation p WHERE p.badgeActive=1 AND ${paths}`)
      .bind(operation,now,...(kind==='member' ? [id] : [])),
    db.prepare(`UPDATE LearningPathwayParticipation AS p SET badgeActive=0,stateVersion=stateVersion+1
      WHERE EXISTS (SELECT 1 FROM LearningPathwayChange h
        WHERE h.id=?1 || ':path:' || hex(p.userId) || ':' || hex(p.pathwayId)
          AND h.userId=p.userId AND h.pathwayId=p.pathwayId AND h.version=p.stateVersion+1)`).bind(operation),
  ];
}

// Validate the complete candidate set and each immutable publication before
// changing the role. The reward statements then check current learning evidence
// against the new role. They never issue completions as a side effect.
export async function restoreAwards(db: Database, id: string, role: string, now: string) {
  const sources = `SELECT json_group_array(id) FROM (SELECT c.id FROM Course c JOIN Enrollment e ON e.courseId=c.id
    WHERE e.userId=?1 AND c.activePublicationId IS NOT NULL AND c.rewardEligible=1 AND
      (e.completedAt IS NOT NULL OR EXISTS (SELECT 1 FROM RewardLedger r WHERE r.userId=e.userId
        AND r.sourceId=c.id AND r.eventType='COURSE_COMPLETED')) ORDER BY c.id)`;
  const serialized = await db.prepare(sources).bind(id).first<string>('json_group_array(id)');
  if (!serialized) throw new Error('Missing course list');
  const guards = [guard(db,`(${sources}) IS ?2`,id,serialized)];
  const writes: Operation[] = [];
  for (const courseId of JSON.parse(serialized) as string[]) {
    const snapshot = await readD1CourseSnapshot(db,{id,role},courseId);
    d1PublicationNodes(snapshot);
    guards.push(d1CourseSnapshotGuard(db,snapshot));
    writes.push(...d1CourseRewardStatements(db,{
      courseId,now,operationId:crypto.randomUUID(), nodes:d1RewardNodes(snapshot.contents),
      gate:{sql:"SELECT 1 FROM User WHERE id=? AND role='USER'",values:[id]},
      mode:{kind:'eligibility',userId:id},
    }));
  }
  return { guards, writes };
}

export function revokeInvitations(db: Database, userId: string, deleting: boolean, now: string) {
  const involved = deleting ? 'senderId=?1' : '(senderId=?1 OR recipientId=?1)';
  const pending = `state='PENDING' AND ${involved}`;
  const checks = [guard(db,`NOT EXISTS (SELECT 1 FROM SpaceMissionInvitation WHERE ${pending} AND revision>=?2)`,
    userId,INVITATION_MAX_VERSION)];
  if (!deleting) checks.push(guard(db,`NOT EXISTS (SELECT 1 FROM SpaceMissionInvitationSetting
    WHERE userId=?1 AND (revision>=?2 OR accountEpoch>=?2))`,userId,INVITATION_MAX_VERSION));
  return [
    ...checks,
    db.prepare(`DELETE FROM Notification WHERE type='SYSTEM' AND targetType=?2 AND targetId IN
      (SELECT id FROM SpaceMissionInvitation WHERE (${pending}) ${deleting ? 'OR recipientId=?1' : ''})`)
      .bind(userId,INVITATION_NOTICE_TYPE),
    db.prepare(`UPDATE SpaceMissionInvitation SET state='REVOKED',revision=revision+1,senderId=NULL,
      createdAt=NULL,expiresAt=NULL,senderEpoch=NULL,senderAccessEpoch=NULL,senderAccountEpoch=NULL,
      recipientAccessEpoch=NULL,recipientAccountEpoch=NULL,recipientSettingRevision=NULL,recipientEpoch=NULL
      WHERE ${pending}`).bind(userId),
    ...(deleting ? [] : [
      db.prepare(`INSERT INTO SpaceMissionInvitationSetting(userId,enabled,revision,accountEpoch)
        VALUES (?1,0,1,1) ON CONFLICT(userId) DO UPDATE SET enabled=0,revision=revision+1,accountEpoch=accountEpoch+1`)
        .bind(userId),
      db.prepare('UPDATE SpaceMissionParticipation SET optedOutAt=?2 WHERE userId=?1 AND optedOutAt IS NULL').bind(userId,now),
    ]),
  ];
}

export function removeEndorsements(db: Database, userId: string) {
  const skills = 'SELECT userSkillId FROM SkillEndorsement WHERE endorserId=?1';
  const users = 'SELECT endorsedId FROM Endorsement WHERE endorserId=?1';
  return [
    guard(db,`NOT EXISTS (SELECT 1 FROM UserSkill WHERE id IN (${skills}) AND userId<>?1 AND endorsements<1)
      AND NOT EXISTS (SELECT 1 FROM User WHERE id IN (${users}) AND id<>?1 AND endorsements<1)`,userId),
    db.prepare(`UPDATE UserSkill SET endorsements=endorsements-1 WHERE id IN (${skills}) AND userId<>?1`).bind(userId),
    db.prepare(`UPDATE User SET endorsements=endorsements-1 WHERE id IN (${users}) AND id<>?1`).bind(userId),
    db.prepare('DELETE FROM Endorsement WHERE endorserId=?1 OR endorsedId=?1').bind(userId),
  ];
}
