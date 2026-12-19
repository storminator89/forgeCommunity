// app/api/chat/channels/route.ts
import { NextResponse } from 'next/server';
import { getServerSession } from '@/lib/sites-auth/server';
import { authOptions } from '@/lib/auth';
import prisma from '@/lib/prisma';
import { readJsonObject, requestErrorResponse } from '@/lib/server/api-input';
import { d1SpaceDatabase } from '@/lib/server/d1-space-reads';
import { getUnreadChannelIds } from '@/lib/server/chat-unread';

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user || session.user.role !== 'ADMIN') {
      return new NextResponse('Unauthorized', { status: 401 });
    }

    const { name, isPrivate = false } = await readJsonObject(req);

    if (typeof name !== 'string' || !name.trim() || name.length > 100 || typeof isPrivate !== 'boolean') {
      return new NextResponse('Name is required', { status: 400 });
    }

    // Channel erstellen
    const channel = await prisma.chatChannel.create({
      data: {
        name: name.trim(),
        isPrivate,
        // Ersteller automatisch als Mitglied hinzufügen
        members: {
          create: {
            userId: session.user.id,
          },
        },
      },
      select: {
        id: true,
        name: true,
        isPrivate: true,
        _count: {
          select: {
            members: true,
          },
        },
      },
    });

    return NextResponse.json({ ...channel, hasUnread: false });
  } catch (error) {
    const requestError = requestErrorResponse(error);
    if (requestError) return requestError;
    console.error('[CHANNELS_POST]', error);
    return new NextResponse('Internal Error', { status: 500 });
  }
}

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return new NextResponse('Unauthorized', { status: 401 });
    }

    // Channels abrufen, zu denen der Benutzer Zugang hat
    const channels = await prisma.chatChannel.findMany({
      where: {
        OR: [
          { members: { some: { userId: session.user.id } } },
          ...(session.user.role === 'ADMIN'
            ? [{ NOT: { id: { startsWith: 'dm-' } } }]
            : [{ isPrivate: false, NOT: { id: { startsWith: 'dm-' } } }]),
        ],
      },
      select: {
        id: true,
        name: true,
        isPrivate: true,
        _count: {
          select: {
            members: true,
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    const me = session.user.id;
    const direct = channels.filter(channel => channel.id.startsWith('dm-')).map(channel => channel.id);
    // Peer identity and presence require a fresh membership join. No status is
    // exposed to the directory or to an administrator outside this pair.
    const [unread, peers] = await Promise.all([
      getUnreadChannelIds(me),
      direct.length ? d1SpaceDatabase().prepare(`SELECT mine.channelId, peer.name, peer.image, peer.id,
          CASE WHEN presence.seenAt >= ?3 THEN 1 ELSE 0 END AS online
        FROM ChatMember mine
        JOIN ChatChannel c ON mine.channelId=c.id AND c.isPrivate=1
        JOIN ChatMember other ON other.channelId=c.id AND other.userId<>mine.userId
        JOIN User peer ON peer.id=other.userId
        LEFT JOIN ChatPresence presence ON presence.userId=peer.id
        WHERE mine.userId=?1 AND mine.channelId IN (SELECT value FROM json_each(?2))
        AND (SELECT COUNT(*) FROM ChatMember all_members WHERE all_members.channelId=c.id)=2`)
        .bind(me, JSON.stringify(direct), Date.now()-75_000)
        .all<{channelId:string; id:string; name:string|null; image:string|null; online:number}>() : null,
    ]);
    const contacts = new Map((peers?.results ?? []).map(row => [row.channelId, row]));
    return NextResponse.json(channels.filter(c => !c.id.startsWith('dm-') || contacts.has(c.id)).map(channel => {
      const peer = contacts.get(channel.id);
      return {
        ...channel, hasUnread: unread.has(channel.id),
        ...(peer ? { name: peer.name || 'Mitglied', direct: { id:peer.id, image:peer.image, online: !!peer.online } } : {}),
      };
    }), { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('[CHANNELS_GET]', error);
    return new NextResponse('Internal Error', { status: 500 });
  }
}
