import { NextResponse } from 'next/server'
import { getServerSession } from '@/lib/sites-auth/server'
import { isSameOriginRequest } from '@/lib/server/auth-security'
import { readJsonObject, requestErrorResponse } from '@/lib/server/api-input'
import { d1SpaceDatabase } from '@/lib/server/d1-space-reads'

const headers = { 'Cache-Control': 'private, no-store' }
const error = (error: string, status: number) => NextResponse.json({ error }, { status, headers })

// A pair gets one immutable private room, even on simultaneous clicks. Its
// identity is not a permission: reads and writes still require membership.
async function roomId(me: string, peer: string) {
  const pair = new TextEncoder().encode(JSON.stringify([me, peer].sort()))
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', pair))
  return 'dm-' + Array.from(bytes, v => v.toString(16).padStart(2,'0')).join('')
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return error('Anfrage abgelehnt.', 403)
  const me = (await getServerSession())?.user?.id
  if (!me) return error('Anmeldung erforderlich.', 401)
  try {
    const { userId: peer } = await readJsonObject(request, 1024)
    if (!peer || typeof peer !== 'string' || peer.length > 100 || peer === me || peer.trim() !== peer)
      return error('Wähle ein anderes Mitglied.', 400)
    const id = await roomId(me, peer)
    const now = new Date().toISOString().replace('Z','+00:00')
    const db = d1SpaceDatabase()
    const result = await db.batch([
      db.prepare(`INSERT INTO ChatChannel(id, name, isPrivate, createdAt, updatedAt)
        SELECT ?1,'Direktnachricht',1,?4,?4 WHERE (SELECT COUNT(*) FROM User WHERE id IN (?2,?3))=2
        ON CONFLICT(id) DO NOTHING`).bind(id, me, peer, now),
      db.prepare(`INSERT INTO ChatMember(id, userId, channelId, joinedAt)
        SELECT lower(hex(randomblob(16))),u.id,c.id,?4 FROM ChatChannel c JOIN User u ON u.id IN (?2,?3)
        WHERE c.id=?1 AND c.isPrivate=1 AND (SELECT COUNT(*) FROM User WHERE id IN (?2,?3))=2
        AND NOT EXISTS(SELECT 1 FROM ChatMember m WHERE m.channelId=c.id AND m.userId NOT IN (?2,?3))
        ON CONFLICT(userId,channelId) DO NOTHING`).bind(id, me, peer, now),
      db.prepare(`INSERT INTO ChatReadCursor(userId,channelId)
        SELECT userId,channelId FROM ChatMember WHERE channelId=?1 AND userId IN (?2,?3)
        ON CONFLICT(userId,channelId) DO NOTHING`).bind(id, me, peer),
      db.prepare(`SELECT c.id FROM ChatChannel c WHERE c.isPrivate=1 AND c.id=?1
        AND (SELECT COUNT(*) FROM ChatMember WHERE channelId=c.id AND userId IN (?2,?3))=2
        AND (SELECT COUNT(*) FROM ChatMember WHERE channelId=c.id)=2`).bind(id, me, peer),
    ])
    if (!result[3].results.length) return error('Mitglied nicht gefunden.', 404)
    return NextResponse.json({ channelId: id }, { headers })
  } catch (e) {
    return requestErrorResponse(e) ?? error('Unterhaltung konnte nicht geöffnet werden.', 500)
  }
}
