import 'server-only'
import { d1SpaceDatabase } from './d1-space-reads'
import type { PostInteractions, ProjectScore, Reaction } from '@/lib/community-interactions'

// Keep the post, its tags and any poll in one commit, even if a tag is being
// created concurrently. D1 batches roll back every statement on failure.
export async function publishPost(author: string, title: string, content: string, tags: string[], poll: string[] | null) {
  const db = d1SpaceDatabase()
  const id = crypto.randomUUID()
  const now = new Date().toISOString().replace('Z', '+00:00')
  const statements = [db.prepare(`INSERT INTO Post
    (id, authorId, title, content, createdAt, updatedAt, published)
    VALUES (?1, ?2, ?3, ?4, ?5, ?5, 1)`).bind(id, author, title, content, now)]
  if (tags.length) {
    const names = JSON.stringify(tags)
    statements.push(db.prepare(`INSERT INTO Tag (id, name)
      SELECT lower(hex(randomblob(16))), value FROM json_each(?1) WHERE true
      ON CONFLICT(name) DO NOTHING`).bind(names),
    db.prepare(`INSERT INTO _PostTags (A, B)
      SELECT ?1, id FROM Tag WHERE name IN (SELECT value FROM json_each(?2))`).bind(id, names))
  }
  if (poll) statements.push(db.prepare('INSERT INTO CommunityPoll(postId,options) VALUES (?1,?2)').bind(id, JSON.stringify(poll)))
  await db.batch(statements)
  return id
}

export async function hydrateInteractions<T extends { id: string }>(posts: T[], viewer?: string) {
  if (!posts.length) return []
  const db = d1SpaceDatabase()
  const ids = JSON.stringify(posts.map(p => p.id))
  type Counts = { postId: string; reaction: Reaction; total: number; mine: number }
  type Vote = { postId: string; options: string; choice: number | null; total: number; mine: number }
  const [reactions, polls] = await db.batch([
    db.prepare(`SELECT r.postId, r.reaction, COUNT(*) total, MAX(r.userId=?2) mine
      FROM CommunityReaction r JOIN Post p ON p.id=r.postId AND p.published=1
      WHERE r.postId IN (SELECT value FROM json_each(?1)) GROUP BY r.postId,r.reaction`).bind(ids, viewer ?? null),
    db.prepare(`SELECT c.postId,c.options,v.choice,COUNT(v.userId) total,MAX(v.userId=?2) mine
      FROM CommunityPoll c JOIN Post p ON p.id=c.postId AND p.published=1
      LEFT JOIN CommunityVote v ON c.postId=v.postId
      WHERE c.postId IN (SELECT value FROM json_each(?1)) GROUP BY c.postId,v.choice`).bind(ids, viewer ?? null)
  ])
  const map = new Map<string, PostInteractions>()
  for (const p of posts) map.set(p.id, { reactions: { idea: 0, thanks: 0, applause: 0 }, mine: null, poll: null })
  for (const r of reactions.results as unknown as Counts[]) {
    const entry = map.get(r.postId)!
    entry.reactions[r.reaction] = r.total
    if (r.mine) entry.mine = r.reaction
  }
  for (const r of polls.results as unknown as Vote[]) {
    const entry = map.get(r.postId)!
    if (!entry.poll) {
      const options: string[] = JSON.parse(r.options)
      entry.poll = { options, counts: options.map(() => 0), choice: null }
    }
    if (r.choice !== null) {
      entry.poll.counts[r.choice] = r.total
      if (r.mine) entry.poll.choice = r.choice
    }
  }
  return posts.map(post => ({ ...post, interactions: map.get(post.id)! }))
}

export async function projectScores<T extends { id: string }>(projects: T[], viewer?: string) {
  if (!projects.length) return []
  const { results } = await d1SpaceDatabase().prepare(`SELECT projectId, COUNT(*) AS count,
    AVG(rating) AS average, MAX(CASE WHEN userId=?2 THEN rating END) AS mine
    FROM ProjectRating WHERE projectId IN (SELECT value FROM json_each(?1))
    GROUP BY projectId`).bind(JSON.stringify(projects.map(p => p.id)), viewer ?? null).all<ProjectScore & { projectId: string }>()
  const byId = new Map(results.map(({ projectId, ...score }) => [projectId, score]))
  return projects.map(project => ({ ...project, score: byId.get(project.id) ?? { count: 0, average: null, mine: null } }))
}
