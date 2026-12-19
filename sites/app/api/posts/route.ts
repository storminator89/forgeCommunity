// app/api/posts/route.ts

import { NextRequest, NextResponse } from 'next/server'
import { hydrateInteractions, publishPost } from '@/lib/server/community-interactions'
import { validPoll } from '@/lib/community-interactions'
import { isSameOriginRequest } from '@/lib/server/auth-security'
import prisma from '@/lib/prisma' 
import { getServerSession } from '@/lib/sites-auth/server'
import { authOptions } from '@/lib/auth' 
import { sanitizeRichHtmlServer, sanitizeTextServer } from '@/lib/server/sanitize-html'
import { readJsonObject, readPage, requestErrorResponse } from '@/lib/server/api-input'
import { afterCommunityCursor, COMMUNITY_ORDER, COMMUNITY_PAGE_SIZE, communityPage, communityPostInclude, communityVisibility, isCurrentCommunityAdmin, normalizeCommunityPost, readCommunityCursor } from '@/lib/server/community-feed'
import { InvalidTopicError, parsePostTopics, readTopicFilter } from '@/lib/community-topics'
import { InvalidCommunityFilterError, readCommunityFilters } from '@/lib/community-filters'

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    if (!session || !session.user) {
      return NextResponse.json({ error: 'Nicht authentifiziert' }, { status: 401 })
    }

    if (!isSameOriginRequest(req)) return NextResponse.json({ error: 'Anfrage abgelehnt' }, { status: 403 })
    const { title, content, tags, poll } = await readJsonObject(req)

    if (typeof title !== 'string' || typeof content !== 'string') {
      return NextResponse.json({ error: 'Titel und Inhalt sind erforderlich' }, { status: 400 })
    }
    const safeTitle = sanitizeTextServer(title)
    const safeContent = sanitizeRichHtmlServer(content)
    if (!safeTitle || !sanitizeTextServer(safeContent)) {
      return NextResponse.json({ error: 'Titel und Inhalt sind erforderlich' }, { status: 400 })
    }
    const topicNames = parsePostTopics(tags)
    if (!topicNames) return NextResponse.json({ error: 'Bis zu drei gültige Themen sind erlaubt' }, { status: 400 })

    const options = validPoll(poll)
    if (poll !== undefined && !options) return NextResponse.json({ error: 'Wähle zwei bis fünf unterschiedliche Antworten.' }, { status: 400 })
    const id = await publishPost(session.user.id, safeTitle, safeContent, topicNames, options)
    const post = await prisma.post.findUniqueOrThrow({ where: { id }, include: communityPostInclude(session.user.id) })
    const [item] = await hydrateInteractions([normalizeCommunityPost(post, session.user.id)], session.user.id)
    return NextResponse.json(item, { status: 201, headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error: any) {
    console.error(error)
    const inputError = requestErrorResponse(error)
    if (inputError) return inputError
    return NextResponse.json({ error: 'Fehler beim Erstellen des Beitrags' }, { status: 500 })
  }
}

export async function GET(req: NextRequest) {
  try {
    const feed = new URL(req.url).searchParams.get('feed') === '1'
    const tag = readTopicFilter(req)
    const filters = readCommunityFilters(new URL(req.url).searchParams)
    const page = feed ? { take: COMMUNITY_PAGE_SIZE + 1 } : readPage(req)
    const session = await getServerSession(authOptions)
    const userId = session?.user?.id
    if (filters.mine && !userId) return NextResponse.json({ error: 'Bitte melde dich für deine Beiträge an' }, { status: 401, headers: { 'Cache-Control': 'private, no-store' } })
    const filterScope = { ...filters, viewerId: userId }
    const cursor = feed ? readCommunityCursor(req, 'posts', undefined, tag, filterScope) : null
    const isAdmin = await isCurrentCommunityAdmin(userId, session?.user?.role)
    const posts = await prisma.post.findMany({
      where: { AND: [communityVisibility(userId, isAdmin), afterCommunityCursor(cursor), ...(filters.mine ? [{ authorId: userId }] : []), ...(filters.unanswered ? [{ comments: { none: {} } }] : []), ...(tag ? [{ tags: { some: { name: tag } } }] : [])] },
      ...page,
      // The feed renders discussions collapsed. Defer comment previews until
      // one is opened; detail and legacy responses keep their full contract.
      include: communityPostInclude(userId, feed ? 0 : undefined),
      orderBy: COMMUNITY_ORDER,
    })
    if (!feed) return NextResponse.json(await hydrateInteractions(posts.map(post => normalizeCommunityPost(post, userId)), userId), { headers: { 'Cache-Control': 'private, no-store' } })
    const result = communityPage(posts, 'posts', undefined, tag, COMMUNITY_PAGE_SIZE, filterScope)
    return NextResponse.json({ posts: await hydrateInteractions(result.items.map(post => normalizeCommunityPost(post, userId, true)), userId), nextCursor: result.nextCursor }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    console.error(error)
    const inputError = requestErrorResponse(error)
    if (inputError) return inputError
    if (error instanceof InvalidTopicError || error instanceof InvalidCommunityFilterError) return NextResponse.json({ error: error.message }, { status: 400 })
    return NextResponse.json({ error: 'Fehler beim Abrufen der Beiträge' }, { status: 500 })
  }
}
