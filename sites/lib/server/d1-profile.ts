import 'server-only'
import { d1SpaceDatabase } from './d1-space-reads'
import type { z } from 'zod'
import type { publicProfileInput, ownProfileInput } from './profile-input'

type Field = string | number | null
const instant = () => new Date().toISOString().replace('Z','+00:00')

// D1 has no interactive Prisma transaction. Use one atomic batch for each
// profile write. SQL identifiers come exclusively from the lists below.
export async function saveAccount(id: string, values: z.infer<typeof ownProfileInput>) {
  const db = d1SpaceDatabase()
  const assignments = ['updatedAt=?']
  const params: Field[] = [instant()]
  for (const key of ['name','image'] as const) {
    if (values[key] !== undefined) { assignments.push(key+'=?'); params.push(values[key]) }
  }
  if (values.email !== undefined) {
    for (const key of ['emailVerified','verificationToken','resetPasswordToken']) {
      assignments.push(`${key}=CASE WHEN lower(trim(email))=? THEN ${key} ELSE NULL END`)
      params.push(values.email)
    }
    assignments.push('email=?')
    params.push(values.email)
  }
  const ops = [db.prepare(`UPDATE User SET ${assignments.join(',')} WHERE id=?`).bind(...params,id)]
  const prefs = (['language','emailNotifications','pushNotifications','publicRankingOptIn'] as const)
    .filter(key => values[key] !== undefined)
  if (prefs.length) {
    ops.push(db.prepare(`INSERT INTO UserSettings (id,userId,${prefs.join(',')})
      VALUES (?, ?, ${prefs.map(()=>'?').join(',')})
      ON CONFLICT(userId) DO UPDATE SET ${prefs.map(k=>k+'=excluded.'+k).join(',')}`)
      .bind(crypto.randomUUID(),id,...prefs.map(k=>typeof values[k] === 'boolean' ? Number(values[k]) : values[k])))
  }
  await db.batch(ops)
}

export async function savePublicProfile(actor: string, id: string, values: z.infer<typeof publicProfileInput>,
  skills?: { skillId:string; level:number }[]) {
  const db = d1SpaceDatabase()
  const assignments = ['updatedAt=?']
  const params: Field[] = [instant()]
  for (const key of ['name','image','bio','title','contact','socialLinks'] as const) {
    const value = values[key]
    if (value !== undefined) {
      assignments.push(key+'=?')
      params.push(typeof value === 'object' && value !== null ? JSON.stringify(value) : value)
    }
  }
  const allowed = 'EXISTS (SELECT 1 FROM User a WHERE a.id=? AND (a.id=? OR a.role=\'ADMIN\'))'
  const ops = [db.prepare(`UPDATE User SET ${assignments.join(',')} WHERE id=? AND ${allowed}`)
    .bind(...params,id,actor,id)]
  if (skills) {
    const payload = JSON.stringify(skills)
    ops.push(db.prepare(`DELETE FROM UserSkill WHERE userId=? AND ${allowed} AND skillId NOT IN (
      SELECT json_extract(value,'$.skillId') FROM json_each(?))`).bind(id,actor,id,payload))
    ops.push(db.prepare(`INSERT INTO UserSkill (id,userId,skillId,level)
      SELECT lower(hex(randomblob(16))), ?, json_extract(value,'$.skillId'), json_extract(value,'$.level')
      FROM json_each(?) WHERE ${allowed} ON CONFLICT(userId,skillId) DO UPDATE SET level=excluded.level`)
      .bind(id,payload,actor,id))
  }
  const results = await db.batch(ops)
  return results[0].meta.changes === 1
}
