import 'server-only'
import { d1SpaceDatabase } from './d1-space-reads'

// The issued id gates the increment. A duplicate request must never increase
// a legacy total, even if both devices checked the previous value at once.
export async function endorse(actor: string, owner: string, skill?: string) {
  const db = d1SpaceDatabase()
  const id = crypto.randomUUID()
  const now = new Date().toISOString().replace('Z','+00:00')
  const target = skill ? 'UserSkill' : 'User'
  const table = skill ? 'SkillEndorsement' : 'Endorsement'
  const column = skill ? 'userSkillId' : 'endorsedId'
  const valid = skill ? 't.userId=?5 AND t.userId<>?2' : 't.id<>?2'
  const [inserted, updated] = await db.batch([
    db.prepare(`INSERT INTO ${table} (id,endorserId,${column},createdAt)
      SELECT ?1,u.id,t.id,?4 FROM ${target} t JOIN User u ON u.id=?2
      WHERE t.id=?3 AND ${valid} ON CONFLICT(endorserId,${column}) DO NOTHING`)
      .bind(id,actor,skill ?? owner,now,...(skill ? [owner] : [])),
    db.prepare(`UPDATE ${target} SET endorsements=endorsements+1
      WHERE id=?1 AND EXISTS (SELECT 1 FROM ${table} WHERE id=?2 AND ${column}=?1)`).bind(skill ?? owner,id),
  ])
  return inserted.meta.changes === 1 && updated.meta.changes === 1
}
