export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { listReports } from '@/lib/server/d1-report-queue';
import { getServerSession } from '@/lib/sites-auth/server';
import prisma from '@/lib/prisma';
import { authOptions } from '@/lib/auth';
import { isSameOriginRequest } from '@/lib/server/auth-security';
import { readJsonObject, readPage, requestErrorResponse } from '@/lib/server/api-input';
import { sanitizeTextServer } from '@/lib/server/sanitize-html';
import { isReportReason, isReportTargetType } from '@/lib/reporting';
import { createSpaceContentReport } from '@/lib/server/space-report';
import { spaceErrorResponse } from '@/lib/server/space-api';

// A best-effort abuse throttle, not a strict concurrent quota. The database
// unique key is the hard guarantee against repeat reports of one target.
const SOFT_REPORTS_PER_DAY = 5;

function isUniqueViolation(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id;
    if (!userId) return NextResponse.json({ error: 'Nicht authentifiziert' }, { status: 401, headers: { 'Cache-Control': 'private, no-store' } });
    if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Ungültige Anfragequelle' }, { status: 403, headers: { 'Cache-Control': 'private, no-store' } });

    const body = await readJsonObject(request, 2048);
    const { targetType, targetId, reason, details } = body;
    if (!isReportTargetType(targetType) || !isReportReason(reason) ||
        typeof targetId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(targetId) ||
        (details !== undefined && typeof details !== 'string')) {
      return NextResponse.json({ error: 'Ungültige Meldung' }, { status: 400, headers: { 'Cache-Control': 'private, no-store' } });
    }

    const safeDetails = typeof details === 'string' ? sanitizeTextServer(details) : '';
    if (safeDetails.length > 500 || (reason === 'OTHER' && safeDetails.length < 5)) {
      return NextResponse.json({ error: 'Bitte einen gültigen Hinweis eingeben (maximal 500 Zeichen)' }, { status: 400, headers: { 'Cache-Control': 'private, no-store' } });
    }

    if (targetType === 'SPACE_DISCUSSION' || targetType === 'SPACE_REPLY' || targetType === 'SPACE_MISSION_CONTRIBUTION') {
      return createSpaceContentReport({ userId, targetType, targetId, reason,
        details: safeDetails || null, since: new Date(Date.now() - 24 * 60 * 60 * 1000), softLimit: SOFT_REPORTS_PER_DAY });
    }

    const unique = { reporterId_targetType_targetId: { reporterId: userId, targetType, targetId } };
    const existing = await prisma.contentReport.findUnique({ where: unique, select: { id: true } });
    if (existing) return NextResponse.json({ id: existing.id, alreadyReported: true }, { headers: { 'Cache-Control': 'private, no-store' } });

    const target = targetType === 'POST'
      ? await prisma.post.findUnique({ where: { id: targetId }, select: { authorId: true, published: true } })
      : await prisma.comment.findUnique({ where: { id: targetId }, select: {
          authorId: true, post: { select: { published: true } },
        } });
    if (!target || (targetType === 'POST' ? !('published' in target && target.published) :
      !('post' in target && target.post.published))) {
      return NextResponse.json({ error: 'Inhalt nicht gefunden' }, { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
    }
    if (target.authorId === userId) {
      return NextResponse.json({ error: 'Eigene Inhalte können nicht gemeldet werden' }, { status: 400, headers: { 'Cache-Control': 'private, no-store' } });
    }

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const recentCount = await prisma.contentReport.count({ where: { reporterId: userId, createdAt: { gte: since } } });
    if (recentCount >= SOFT_REPORTS_PER_DAY) {
      return NextResponse.json({ error: 'Zu viele Meldungen. Bitte später erneut versuchen.' }, { status: 429, headers: { 'Cache-Control': 'private, no-store' } });
    }

    try {
      const report = await prisma.contentReport.create({ data: {
        reporterId: userId, targetType, targetId, reason, details: safeDetails || null,
      }, select: { id: true } });
      return NextResponse.json({ id: report.id, alreadyReported: false }, { status: 201, headers: { 'Cache-Control': 'private, no-store' } });
    } catch (error) {
      if (isUniqueViolation(error)) {
        const duplicate = await prisma.contentReport.findUnique({ where: unique, select: { id: true } });
        if (duplicate) return NextResponse.json({ id: duplicate.id, alreadyReported: true }, { headers: { 'Cache-Control': 'private, no-store' } });
      }
      throw error;
    }
  } catch (error) {
    const inputError = requestErrorResponse(error);
    if (inputError) {
      inputError.headers.set('Cache-Control', 'private, no-store');
      return inputError;
    }
    console.error('Report creation failed:', error);
    return NextResponse.json({ error: 'Meldung konnte nicht gespeichert werden' }, { status: 500, headers: { 'Cache-Control': 'private, no-store' } });
  }
}

export async function GET(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id;
    if (!userId) return NextResponse.json({ error: 'Nicht authentifiziert' }, { status: 401, headers: { 'Cache-Control': 'private, no-store' } });
    const status = new URL(request.url).searchParams.get('status') ?? 'OPEN';
    if (!['OPEN', 'DISMISSED', 'RESOLVED'].includes(status)) {
      return NextResponse.json({ error: 'Ungültiger Status' }, { status: 400, headers: { 'Cache-Control': 'private, no-store' } });
    }
    const page = readPage(request, 20);
    const result = await listReports(userId, status, page);
    return NextResponse.json(result,
      { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return spaceErrorResponse(error, 'Meldungen konnten nicht geladen werden');
  }
}
