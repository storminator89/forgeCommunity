import { NextResponse } from 'next/server'
import { getServerSession } from '@/lib/sites-auth/server'
import { readJsonObject, requestErrorResponse } from '@/lib/server/api-input'
import { isSameOriginRequest } from '@/lib/server/auth-security'
import { reactionKeys, type Reaction } from '@/lib/community-interactions'
import { hydrateInteractions, projectScores } from '@/lib/server/community-interactions'
import { d1SpaceDatabase } from '@/lib/server/d1-space-reads'

const headers = { 'Cache-Control': 'private, no-store' }
const error = (error: string, status = 400) => NextResponse.json({ error }, { status, headers })

// One choice and one reaction per person. PUT with null retracts that choice.
// Every write checks the target in the same statement as the modification.
export async function PUT(request: Request) {
  try {
    if (!isSameOriginRequest(request)) return error('Anfrage abgelehnt.', 403)
    const user = (await getServerSession())?.user?.id
    if (!user) return error('Bitte melde dich an.', 401)
    const { id, kind, value } = await readJsonObject(request, 2048)
    if (!id || typeof id !== 'string' || id.length > 200) return error('Ungültiger Eintrag.')
    const db = d1SpaceDatabase()
    if (kind === 'rating') {
      if (value !== null && (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 5))
        return error('Wähle einen bis fünf Sterne.')
      const project = await db.prepare('SELECT authorId FROM Project WHERE id=?1').bind(id).first<{ authorId: string }>()
      if (!project) return error('Projekt nicht gefunden.', 404)
      if (project.authorId === user) return error('Eigene Projekte können nicht bewertet werden.', 403)
      if (value === null) await db.prepare('DELETE FROM ProjectRating WHERE projectId=?1 AND userId=?2').bind(id, user).run()
      else await db.prepare(`INSERT INTO ProjectRating(projectId,userId,rating)
        SELECT id,?2,?3 FROM Project WHERE id=?1 AND authorId<>?2
        ON CONFLICT(projectId,userId) DO UPDATE SET rating=excluded.rating`).bind(id, user, value).run()
      const [projectWithScore] = await projectScores([{ id }], user)
      return NextResponse.json(projectWithScore.score, { headers })
    }
    const post = await db.prepare(`SELECT json_array_length(c.options) AS choices
      FROM Post p LEFT JOIN CommunityPoll c ON p.id=c.postId WHERE p.id=?1 AND p.published=1`)
      .bind(id).first<{ choices: number | null }>()
    if (!post) return error('Beitrag nicht gefunden.', 404)
    if (kind === 'reaction') {
      if (value === null) await db.prepare('DELETE FROM CommunityReaction WHERE postId=?1 AND userId=?2').bind(id, user).run()
      else if (typeof value === 'string' && reactionKeys.includes(value as Reaction)) {
        await db.prepare(`INSERT INTO CommunityReaction(postId,userId,reaction)
          SELECT id,?2,?3 FROM Post WHERE id=?1 AND published=1
          ON CONFLICT(postId,userId) DO UPDATE SET reaction=excluded.reaction`).bind(id, user, value).run()
      } else return error('Unbekannte Reaktion.')
    } else if (kind === 'vote' && post.choices) {
      if (value === null) await db.prepare('DELETE FROM CommunityVote WHERE postId=?1 AND userId=?2').bind(id, user).run()
      else if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < post.choices) {
        await db.prepare(`INSERT INTO CommunityVote(postId,userId,choice)
          SELECT p.id,?2,?3 FROM Post p JOIN CommunityPoll c ON p.id=c.postId
          WHERE p.id=?1 AND p.published=1 AND ?3<json_array_length(c.options)
          ON CONFLICT(postId,userId) DO UPDATE SET choice=excluded.choice`).bind(id, user, value).run()
      } else return error('Diese Auswahl ist ungültig.')
    } else return error('Aktion nicht verfügbar.')
    const [updated] = await hydrateInteractions([{ id }], user)
    return NextResponse.json(updated.interactions, { headers })
  } catch (e) {
    return requestErrorResponse(e) ?? error('Speichern fehlgeschlagen. Bitte versuche es erneut.', 500)
  }
}
