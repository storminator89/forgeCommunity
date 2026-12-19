import { NextResponse } from 'next/server';
import { getServerSession } from '@/lib/sites-auth/server';
import { authOptions } from '@/lib/auth';
import { readAsAdmin } from '@/lib/server/admin-read';
import { d1SpaceDatabase, d1DateMs } from '@/lib/server/d1-space-reads';
import type { DailyCounts } from '@/components/admin/activity-chart';

async function dailyTotals() {
  const start = new Date();
  start.setUTCHours(0,0,0,0);
  start.setUTCDate(start.getUTCDate() - 29);
  const rows = Array.from({ length: 30 }, (_, i) => ({
    day: new Date(start.getTime()+i*86400000).toISOString().slice(0,10), members: 0, posts: 0, replies: 0,
  }));
  const db = d1SpaceDatabase();
  // Only aggregated counts leave the database. Discard drafts and private spaces.
  const aggregate = (source: string, date: string, condition: string) => {
    const ms = d1DateMs(date);
    return db.prepare(`SELECT date(${ms}/1000,'unixepoch') AS day,COUNT(*) AS total FROM ${source}
      WHERE ${condition} AND ${ms} BETWEEN ?1 AND ?2 GROUP BY day`).bind(start.getTime(), Date.now());
  };
  const sets = await db.batch([
    aggregate('User','createdAt','1'),
    aggregate('Post','createdAt','published=1'),
    aggregate('Comment c JOIN Post p ON c.postId=p.id','c.createdAt','p.published=1'),
  ]);
  const keys = ['members','posts','replies'] as const;
  const byDay = new Map<string, DailyCounts>(rows.map(row => [row.day,row]));
  sets.forEach((set,i) => {
    for (const result of set.results as {day: string; total: number}[]) {
      const row = byDay.get(result.day);
      if (row) row[keys[i]] = result.total;
    }
  });
  return rows;
}

export async function GET() {
  const session = await getServerSession(authOptions);

  if (!session || session.user.role !== 'ADMIN') {
    return new NextResponse(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const result = await readAsAdmin(session.user.id, async tx => {
      // The helper checks current admin authority before and after these reads.
      const [totalUsers, totalCourses, totalEvents, totalPosts] = await Promise.all([
        tx.user.count(),
        tx.course.count(),
        tx.event.count(),
        tx.post.count({ where: { published: true } }),
      ]);

      const person = { select: { name: true, image: true } };
      const [recentUsers, recentPosts, recentCourses, daily] = await Promise.all([
        tx.user.findMany({ take: 5, orderBy: { createdAt: 'desc' },
          select: { ...person.select, createdAt: true } }),
        tx.post.findMany({ take: 5, orderBy: { createdAt: 'desc' }, where: { published: true },
          select: { createdAt: true, author: person } }),
        tx.course.findMany({ take: 5, orderBy: { createdAt: 'desc' },
          select: { title: true, createdAt: true, instructor: person } }),
        dailyTotals(),
      ]);
      return { totalUsers, totalCourses, totalEvents, totalPosts, recentUsers, recentPosts, recentCourses, daily };
    });
    if (!result.authorized) {
      return new NextResponse(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const { totalUsers, totalCourses, totalEvents, totalPosts, recentUsers, recentPosts, recentCourses, daily } = result.data;

    // Normalize activities
    const activities = [
      ...recentUsers.map(u => ({
        type: 'USER_REGISTERED',
        user: { name: u.name || 'Unbekannt', image: u.image },
        action: 'hat sich registriert',
        time: u.createdAt,
      })),
      ...recentPosts.map(p => ({
        type: 'POST_CREATED',
        user: { name: p.author.name || 'Unbekannt', image: p.author.image },
        action: 'hat einen neuen Beitrag erstellt',
        time: p.createdAt,
      })),
      ...recentCourses.map(c => ({
        type: 'COURSE_CREATED',
        user: { name: c.instructor.name || 'Unbekannt', image: c.instructor.image },
        action: `hat den Kurs "${c.title}" erstellt`,
        time: c.createdAt,
      })),
    ].sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime())
      .slice(0, 10); // Take top 10 combined

    return new NextResponse(JSON.stringify({
      totalUsers,
      totalCourses,
      totalEvents,
      totalPosts,
      daily, activities
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    console.error('Error fetching dashboard stats:', error);
    return new NextResponse(JSON.stringify({ error: 'Internal Server Error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
