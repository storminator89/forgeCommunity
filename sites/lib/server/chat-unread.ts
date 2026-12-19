import 'server-only';

import { d1DateMs, d1SpaceDatabase } from './d1-space-reads';
import { Prisma } from '@/generated/prisma/client';
import prisma from '@/lib/prisma';
import { getDatabaseProvider, getPostgresqlSchema } from '@/lib/database-provider';

function table(name: 'ChatReadCursor' | 'ChatChannel' | 'ChatMember' | 'ChatMessage') {
  // PrismaPg applies ?schema= to ORM queries but not to unqualified raw SQL.
  // Names are fixed here; quote and escape the validated URL schema.
  const schema = getDatabaseProvider() === 'postgresql' ? getPostgresqlSchema() : null;
  return Prisma.raw(`${schema ? `"${schema.replaceAll('"', '""')}".` : ''}"${name}"`);
}

/**
 * One indexed, account-scoped query regardless of the number of channels.
 * The channel list is broader for admins than the messages API, so enforce
 * message readability again here instead of trusting list visibility.
 * Missing cursor rows mean "not yet visited", not historical unread.
 */
export async function getUnreadChannelIds(userId: string): Promise<Set<string>> {
  const rows = await prisma.$queryRaw<{ channelId: string }[]>(Prisma.sql`
    SELECT read_cursor."channelId"
    FROM ${table('ChatReadCursor')} AS read_cursor
    JOIN ${table('ChatChannel')} AS chat_channel ON chat_channel."id" = read_cursor."channelId"
    WHERE read_cursor."userId" = ${userId}
      AND (
        chat_channel."isPrivate" = false
        OR EXISTS (
          SELECT 1 FROM ${table('ChatMember')} AS chat_member
          WHERE chat_member."channelId" = chat_channel."id" AND chat_member."userId" = ${userId}
        )
      )
      AND (
        (read_cursor."lastReadCreatedAt" IS NULL AND EXISTS (
          SELECT 1 FROM ${table('ChatMessage')} AS chat_message
          WHERE chat_message."channelId" = read_cursor."channelId"
            AND chat_message."authorId" <> ${userId}
        ))
        OR EXISTS (
          SELECT 1 FROM ${table('ChatMessage')} AS chat_message
          WHERE chat_message."channelId" = read_cursor."channelId"
            AND chat_message."createdAt" > read_cursor."lastReadCreatedAt"
            AND chat_message."authorId" <> ${userId}
        )
        OR EXISTS (
          SELECT 1 FROM ${table('ChatMessage')} AS chat_message
          WHERE chat_message."channelId" = read_cursor."channelId"
            AND chat_message."createdAt" = read_cursor."lastReadCreatedAt"
            AND chat_message."id" > read_cursor."lastReadId"
            AND chat_message."authorId" <> ${userId}
        )
      )`);
  return new Set(rows.map(row => row.channelId));
}

/** Advances one durable position without allowing an older device to regress it. */
export async function advanceChatReadCursor(
  userId: string,
  channelId: string,
  position: { id: string; createdAt: Date } | null,
): Promise<void> {
  // The id tie-break matches message ordering. Repeated reads and late
  // devices leave the cursor in place and do not cause uniqueness errors.
  const currentMs = d1DateMs('ChatReadCursor.lastReadCreatedAt');
  const nextMs = d1DateMs('excluded.lastReadCreatedAt');
  await d1SpaceDatabase().prepare(`INSERT INTO ChatReadCursor(userId, channelId, lastReadCreatedAt, lastReadId)
    SELECT ?1,c.id,?3,?4 FROM ChatChannel c WHERE c.id=?2
      AND EXISTS (SELECT 1 FROM User WHERE id=?1)
      AND (c.isPrivate=0 OR EXISTS (SELECT 1 FROM ChatMember m WHERE m.channelId=c.id AND m.userId=?1))
      AND (?4 IS NULL OR EXISTS (SELECT 1 FROM ChatMessage m WHERE m.id=?4 AND m.channelId=c.id))
    ON CONFLICT(userId,channelId) DO UPDATE SET lastReadCreatedAt=excluded.lastReadCreatedAt, lastReadId=excluded.lastReadId
      WHERE excluded.lastReadCreatedAt IS NOT NULL AND (
        ChatReadCursor.lastReadCreatedAt IS NULL OR ${currentMs}<${nextMs}
        OR (${currentMs}=${nextMs} AND ChatReadCursor.lastReadId<excluded.lastReadId))`)
    .bind(userId,channelId,position?.createdAt.toISOString().replace('Z','+00:00') ?? null,position?.id ?? null).run();
}
