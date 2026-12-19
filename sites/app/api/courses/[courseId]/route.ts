import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from "@/lib/sites-auth/server";
import { authOptions } from '@/lib/auth';
import { guard, instant, revokeAwards } from '@/lib/server/d1-lifecycle';
import { courseLearningDatabase, d1CourseDetail, readD1CourseSnapshot, isD1CourseSnapshotConflict } from '@/lib/server/d1-course-learning';
import { CoursePathError } from '@/lib/server/course-path';

class CourseHasCertificatesError extends Error {}
class CourseNotFoundError extends Error {}
class CourseDeleteForbiddenError extends Error {}

export async function GET(
  request: NextRequest,
  props: { params: Promise<{ courseId: string }> }
) {
  const params = await props.params;
  const courseId = params.courseId;
  try {
    const session = await getServerSession(authOptions);

    if (!session || !session.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!courseId) {
      return NextResponse.json({ error: 'Course ID is required' }, { status: 400 });
    }

    const snapshot = await readD1CourseSnapshot(courseLearningDatabase(), session.user, courseId);
    return NextResponse.json(d1CourseDetail(snapshot), { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    if (error instanceof CoursePathError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json(
      {
        error: 'Failed to fetch course',
      },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  props: { params: Promise<{ courseId: string }> }
) {
  const params = await props.params;
  try {
    const session = await getServerSession(authOptions);

    if (!session || !session.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const courseId = params.courseId;

    if (!courseId) {
      return NextResponse.json({ error: 'Course ID is required' }, { status: 400 });
    }

    const db = courseLearningDatabase();
    const allowed = "(c.instructorId=a.id OR (a.role='ADMIN' AND ?3='ADMIN'))";
    const source = 'FROM Course c JOIN User a ON a.id=?1 WHERE c.id=?2';
    const args = [session.user.id,courseId,session.user.role];
    const current = await db.prepare(`SELECT ${allowed} AS allowed,
      EXISTS (SELECT 1 FROM Certificate WHERE courseId=c.id) AS issued ${source}`)
      .bind(...args).first<{allowed:number; issued:number}>();
    if (!current) throw new CourseNotFoundError();
    if (!current.allowed) throw new CourseDeleteForbiddenError();
    if (current.issued) throw new CourseHasCertificatesError();
    // Any new certificate, transfer or role change aborts the entire batch.
    // Course contents, enrollments and child rows have ON DELETE CASCADE.
    await db.batch([
      guard(db,`EXISTS (SELECT 1 ${source} AND ${allowed} AND
        NOT EXISTS (SELECT 1 FROM Certificate WHERE courseId=c.id))`,...args),
      ...revokeAwards(db,'course',courseId,instant()),
      db.prepare('DELETE FROM Course WHERE id=?1').bind(courseId),
    ]);

    return NextResponse.json({ message: 'Course and all related data deleted successfully' });
  } catch (error) {
    if (error instanceof CourseHasCertificatesError) {
      return NextResponse.json({ error: 'Der Kurs hat ausgestellte Zertifikate und kann nicht gelöscht werden.' }, { status: 409 });
    }
    if (error instanceof CourseNotFoundError) {
      return NextResponse.json({ error: 'Course not found' }, { status: 404 });
    }
    if (error instanceof CourseDeleteForbiddenError) {
      return NextResponse.json({ error: 'Unauthorized to delete this course' }, { status: 403 });
    }
    if (isD1CourseSnapshotConflict(error)) {
      return NextResponse.json({ error: 'Gleichzeitige Änderung. Bitte erneut versuchen.' }, { status: 409 });
    }
    console.error('Error deleting course:', error);
    return NextResponse.json(
      {
        error: 'Failed to delete course',
      },
      { status: 500 }
    );
  }
}
