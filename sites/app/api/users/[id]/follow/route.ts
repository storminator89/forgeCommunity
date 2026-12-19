import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getServerSession } from "@/lib/sites-auth/server";
import { authOptions } from '@/lib/auth';
import { createD1UserFollow } from '@/lib/server/d1-user-follow';

// POST zum Folgen eines Benutzers
export async function POST(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const params = await props.params;
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user) {
      return NextResponse.json(
        { error: 'Nicht authentifiziert' },
        { status: 401 }
      );
    }

    const followerId = session.user.id;
    const followingId = params.id;

    // Prüfe, ob der Benutzer sich selbst folgen möchte
    if (followerId === followingId) {
      return NextResponse.json(
        { error: 'Du kannst dir nicht selbst folgen.' },
        { status: 400 }
      );
    }

    // Prüfe, ob der Follow bereits existiert
    const existingFollow = await prisma.follow.findUnique({
      where: {
        followerId_followingId: {
          followerId,
          followingId,
        },
      },
    });

    if (existingFollow) {
      return NextResponse.json(
        { error: 'Du folgst diesem Mitglied bereits.' },
        { status: 400 }
      );
    }

    // The notification and relation commit together. The unique constraint
    // also handles two requests that both passed the existence check.
    const follow = await createD1UserFollow(followerId, followingId, `${session.user.name || 'Ein Mitglied'} folgt dir jetzt.`);

    return NextResponse.json({
      success: true,
      message: `Du folgst jetzt ${follow.following.name || 'diesem Mitglied'}.`,
    });

  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error) {
      if (error.code === 'P2002') return NextResponse.json({ error: 'Du folgst diesem Mitglied bereits.' }, { status: 400 });
      if (error.code === 'P2025') return NextResponse.json({ error: 'Benutzer nicht gefunden' }, { status: 404 });
    }
    console.error('Error following user:', error);
    return NextResponse.json(
      { error: 'Fehler beim Folgen des Benutzers' },
      { status: 500 }
    );
  }
}

// DELETE zum Entfolgen eines Benutzers
export async function DELETE(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const params = await props.params;
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user) {
      return NextResponse.json(
        { error: 'Nicht authentifiziert' },
        { status: 401 }
      );
    }

    const followerId = session.user.id;
    const followingId = params.id;

    // Lösche den Follow
    await prisma.follow.deleteMany({
      where: {
        followerId,
        followingId,
      },
    });

    return NextResponse.json({
      success: true,
      message: 'Du folgst diesem Mitglied nicht mehr.',
    });

  } catch (error) {
    console.error('Error unfollowing user:', error);
    return NextResponse.json(
      { error: 'Fehler beim Entfolgen des Benutzers' },
      { status: 500 }
    );
  }
}

// GET zum Abrufen des Follow-Status
export async function GET(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const params = await props.params;
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user) {
      return NextResponse.json(
        { error: 'Nicht authentifiziert' },
        { status: 401 }
      );
    }

    const followerId = session.user.id;
    const followingId = params.id;

    // Prüfe, ob der Follow existiert
    const follow = await prisma.follow.findUnique({
      where: {
        followerId_followingId: {
          followerId,
          followingId,
        },
      },
    });

    return NextResponse.json({
      isFollowing: !!follow,
      followedAt: follow?.createdAt,
    });

  } catch (error) {
    console.error('Error checking follow status:', error);
    return NextResponse.json(
      { error: 'Fehler beim Abrufen des Follow-Status' },
      { status: 500 }
    );
  }
}
