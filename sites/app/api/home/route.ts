import { NextResponse } from 'next/server'
import { getServerSession } from '@/lib/sites-auth/server'
import { isSameOriginRequest } from '@/lib/server/auth-security'
import { d1SpaceDatabase, d1DateMs, d1Date, type D1StoredDate } from '@/lib/server/d1-space-reads'
import { readJsonObject, requestErrorResponse } from '@/lib/server/api-input'
import { homeChoices, type HomeData, type HomeFocus } from '@/lib/home'

const headers = { 'Cache-Control': 'private, no-store' }
const error = (error: string, status: number) => NextResponse.json({ error }, { status, headers })

export async function GET() {
  const me = (await getServerSession())?.user?.id
  if (!me) return error('Anmeldung erforderlich.', 401)
  const db = d1SpaceDatabase()
  const now = new Date()
  const monday = new Date(now)
  monday.setUTCDate(now.getUTCDate() - ((now.getUTCDay()+6)%7))
  monday.setUTCHours(0,0,0,0)
  try {
    const [prefs, stats, skills, upcoming, recent, featured] = await db.batch([
      db.prepare('SELECT focus, introDone FROM MemberHome WHERE userId=?1').bind(me),
      db.prepare(`SELECT
        EXISTS(SELECT 1 FROM Post p WHERE p.published=1 AND p.authorId=?1 AND ${d1DateMs('p.createdAt')} BETWEEN ?2 AND ?3) AS post,
        EXISTS(SELECT 1 FROM Comment c JOIN Post p ON c.postId=p.id AND p.published=1 AND p.authorId<>?1
            WHERE c.authorId=?1 AND ${d1DateMs('c.createdAt')} BETWEEN ?2 AND ?3) AS reply,
        EXISTS(SELECT 1 FROM Project p WHERE p.authorId=?1 AND ${d1DateMs('p.createdAt')} BETWEEN ?2 AND ?3) AS project`)
        .bind(me, monday.getTime(), now.getTime()),
      db.prepare(`SELECT s.name FROM Skill s JOIN UserSkill u ON s.id=u.skillId WHERE u.userId=?1
        ORDER BY u.level DESC,s.name LIMIT 24`).bind(me),
      db.prepare(`SELECT e.id,e.title,e.date,e.timezone,EXISTS(SELECT 1 FROM EventAttendee a
        WHERE a.eventId=e.id AND a.userId=?1 AND a.status<>'CANCELLED') AS attending
        FROM Event e WHERE ${d1DateMs('e.date')} >= ?2 ORDER BY ${d1DateMs('e.date')},e.id LIMIT 3`).bind(me,now.getTime()),
      db.prepare(`SELECT p.id,p.title,u.name AS author,u.image,
        (SELECT COUNT(*) FROM Comment c WHERE c.postId=p.id) AS comments
        FROM Post p JOIN User u ON p.authorId=u.id WHERE p.published=1
        ORDER BY p.createdAt DESC,p.id DESC LIMIT 3`),
      db.prepare(`SELECT p.id,p.title,p.imageUrl,u.name AS author FROM Project p JOIN User u ON u.id=p.authorId
        WHERE p.authorId<>?1 ORDER BY p.createdAt DESC,p.id DESC LIMIT 1`).bind(me),
    ])
    const choice = prefs.results[0] as { focus: HomeFocus; introDone: number } | undefined
    type EventRow = { id: string; title: string; timezone: string; date: D1StoredDate; attending: number }
    const row = stats.results[0] as Record<keyof HomeData["week"], number>
    const payload: HomeData = {
      focus: choice?.focus ?? 'explore', introDone: Boolean(choice?.introDone),
      week: { post: Boolean(row.post), reply: Boolean(row.reply), project: Boolean(row.project) },
      skills: (skills.results as { name: string }[]).map(s => s.name),
      events: (upcoming.results as EventRow[]).map(event => ({ ...event, date: d1Date(event.date).toISOString(), attending: Boolean(event.attending) })),
      conversations: recent.results as HomeData['conversations'],
      project: (featured.results[0] as HomeData['project']) ?? null,
    }
    return NextResponse.json(payload, { headers })
  } catch (e) {
    console.error('Dashboard load failed', e)
    return error('Übersicht konnte nicht geladen werden.', 500)
  }
}

export async function PUT(request: Request) {
  if (!isSameOriginRequest(request)) return error('Anfrage abgelehnt.', 403)
  const me = (await getServerSession())?.user?.id
  if (!me) return error('Anmeldung erforderlich.', 401)
  try {
    const { focus } = await readJsonObject(request, 1024)
    if (typeof focus !== 'string' || !Object.prototype.hasOwnProperty.call(homeChoices,focus))
      return error('Bitte wähle einen Schwerpunkt.', 400)
    await d1SpaceDatabase().prepare(`INSERT INTO MemberHome(userId,focus,introDone) VALUES (?1,?2,1)
      ON CONFLICT(userId) DO UPDATE SET focus=excluded.focus,introDone=1`).bind(me,focus).run()
    return NextResponse.json({ focus, introDone: true }, { headers })
  } catch (e) {
    return requestErrorResponse(e) ?? error('Auswahl konnte nicht gespeichert werden.', 500)
  }
}
