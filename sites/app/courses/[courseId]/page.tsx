import { redirect } from 'next/navigation'
import { getServerSession } from '@/lib/sites-auth/server'
import { d1SpaceDatabase } from '@/lib/server/d1-space-reads'
import { sanitizeHtmlPreviewServer } from '@/lib/server/sanitize-html'
import { CourseIntro, type CatalogCourse } from './CourseIntro'

export const dynamic = 'force-dynamic'

// A discovery link can be opened by a member without an enrollment. Only
// catalog fields are sent to that reader. Course materials still require the
// existing learner or author checks on their respective endpoints.
export default async function CoursePage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params
  const path = '/courses/' + encodeURIComponent(courseId)
  const session = await getServerSession()
  if (!session) redirect('/login?callbackUrl=' + encodeURIComponent(path))
  const db = d1SpaceDatabase()
  const row = await db.prepare(`SELECT c.id,c.title,c.description,c.imageUrl,c.price,c.currency,c.maxStudents,
      i.name AS instructor,(SELECT count(*) FROM Enrollment WHERE courseId=c.id) AS participants,
      (a.id=i.id OR (a.role='ADMIN' AND ?3='ADMIN') OR EXISTS (
        SELECT 1 FROM Enrollment WHERE courseId=c.id AND userId=a.id)) AS canOpen
    FROM Course c JOIN User i ON i.id=c.instructorId JOIN User a ON a.id=?1
    WHERE c.id=?2 AND (a.id=i.id OR (a.role='ADMIN' AND ?3='ADMIN') OR
      EXISTS (SELECT 1 FROM CoursePublication p WHERE p.courseId=c.id AND p.id=c.activePublicationId))`)
    .bind(session.user.id,courseId,session.user.role).first<CatalogCourse & {canOpen:number}>()
  if (row?.canOpen) redirect(path + '/contents')
  if (!row) return <CourseIntro course={null} />
  const { canOpen: _, ...course } = row
  return <CourseIntro key={courseId} course={{...course,description:sanitizeHtmlPreviewServer(course.description,1600)}} />
}
