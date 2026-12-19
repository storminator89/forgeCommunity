import { NextResponse } from 'next/server'
import { getServerSession } from '@/lib/sites-auth/server'
import { isSameOriginRequest } from '@/lib/server/auth-security'
import { readJsonObject, requestErrorResponse } from '@/lib/server/api-input'
import { d1SpaceDatabase } from '@/lib/server/d1-space-reads'

const respond = (enabled: boolean, status = 200) =>
  NextResponse.json({ enabled }, { status, headers: { 'Cache-Control': 'private, no-store' } })

export async function GET() {
  const me = (await getServerSession())?.user?.id
  if (!me) return respond(false, 401)
  const record = await d1SpaceDatabase().prepare('SELECT 1 FROM ChatPresence WHERE userId=?1').bind(me).first()
  return respond(Boolean(record))
}

export async function PUT(request: Request) {
  if (!isSameOriginRequest(request)) return respond(false, 403)
  const me = (await getServerSession())?.user?.id
  if (!me) return respond(false, 401)
  try {
    const { enabled } = await readJsonObject(request, 1024)
    if (typeof enabled !== 'boolean') return respond(false, 400)
    const db = d1SpaceDatabase()
    if (enabled) await db.prepare(`INSERT INTO ChatPresence(userId,seenAt) VALUES (?1,?2)
      ON CONFLICT(userId) DO UPDATE SET seenAt=excluded.seenAt`).bind(me,Date.now()).run()
    else await db.prepare('DELETE FROM ChatPresence WHERE userId=?1').bind(me).run()
    return respond(enabled)
  } catch (e) { return requestErrorResponse(e) ?? respond(false, 500) }
}

// A stale heartbeat from another tab can never re-enable a withdrawn opt-in.
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return respond(false, 403)
  const me = (await getServerSession())?.user?.id
  if (!me) return respond(false, 401)
  const result = await d1SpaceDatabase().prepare('UPDATE ChatPresence SET seenAt=?1 WHERE userId=?2').bind(Date.now(),me).run()
  return respond(result.meta.changes === 1)
}
