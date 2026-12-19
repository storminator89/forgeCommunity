import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { emailEqualsInsensitive } from '@/lib/server/database-query'
import { getServerSession } from '@/lib/sites-auth/server'
import { authOptions } from '@/lib/auth'
import bcrypt from 'bcryptjs'
import { adminUserInput } from '@/lib/server/account-security'
import { readJsonObject, requestErrorResponse } from '@/lib/server/api-input'
import { guard, instant, revokeAwards, restoreAwards, revokeInvitations, removeEndorsements } from '@/lib/server/d1-lifecycle'
import { courseLearningDatabase, isD1CourseSnapshotConflict } from '@/lib/server/d1-course-learning'
import { CoursePathError } from '@/lib/server/course-path'
import { readAsAdmin } from '@/lib/server/admin-read'
import { SpaceApiError } from '@/lib/server/space-api'
import { isUserEmailConflict } from '@/lib/server/database-conflicts'

class LastAdminError extends Error {}
class MissingUserError extends Error {}
class OtherLearnersHaveCertificatesError extends Error {}

function mutationError(error: unknown): NextResponse | null {
  if (error instanceof LastAdminError) {
    return NextResponse.json({ error: 'Der letzte Administrator muss erhalten bleiben' }, { status: 400 })
  }
  if (error instanceof MissingUserError) {
    return NextResponse.json({ error: 'Benutzer nicht gefunden' }, { status: 404 })
  }
  if (error instanceof OtherLearnersHaveCertificatesError) {
    return NextResponse.json({ error: 'Dieses Konto kann nicht gelöscht werden, weil andere Mitglieder Zertifikate für seine Kurse besitzen. Es wurden keine Daten gelöscht.' }, { status: 409 })
  }
  if (isD1CourseSnapshotConflict(error) || error instanceof CoursePathError) {
    return NextResponse.json({ error: 'Gleichzeitige Änderung. Bitte erneut versuchen.' }, { status: 409 })
  }
  if (error instanceof SpaceApiError) return NextResponse.json({ error: error.message }, { status: error.status })
  if (isUserEmailConflict(error) || (error instanceof Error && /UNIQUE constraint failed: User.email/i.test(error.message))) {
    return NextResponse.json({ error: 'Diese E-Mail-Adresse wird bereits verwendet' }, { status: 409 })
  }
  return requestErrorResponse(error)
}

// GET: Einzelnen Benutzer abrufen
export async function GET(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const params = await props.params;
  try {
    const session = await getServerSession(authOptions)

    if (!session?.user || session.user.role !== 'ADMIN') {
      return NextResponse.json(
        { error: 'Nicht autorisiert' },
        { status: 401 }
      )
    }

    const result = await readAsAdmin(session.user.id, tx => tx.user.findUnique({
      where: { id: params.id },
      select: {
        id: true,
        name: true,
        email: true,
        image: true,
        coverImage: true,
        bio: true,
        title: true,
        contact: true,
        role: true,
        isTestAccount: true,
        createdAt: true,
        updatedAt: true,
        lastLogin: true,
        userSettings: true,
        badges: {
          include: {
            badge: true,
          }
        },
        skills: {
          include: {
            skill: true,
          }
        },
        posts: {
          select: { id: true }
        },
        comments: {
          select: { id: true }
        },
        likePosts: {
          select: { id: true }
        },
        courses: {
          select: { id: true }
        },
        projects: {
          select: { id: true }
        },
        endorsementsReceived: {
          select: { id: true }
        }
      }
    }))
    if (!result.authorized) {
      return NextResponse.json({ error: 'Nicht autorisiert' }, { status: 401 })
    }
    const user = result.data

    if (!user) {
      return NextResponse.json(
        { error: 'Benutzer nicht gefunden' },
        { status: 404 }
      )
    }

    // Transformiere die Daten für die Frontend-Anzeige
    const transformedUser = {
      ...user,
      stats: {
        postsCount: user.posts.length,
        commentsCount: user.comments.length,
        likesReceived: user.likePosts.length,
        coursesCount: user.courses.length,
        projectsCount: user.projects.length,
        endorsementsCount: user.endorsementsReceived.length
      },
      badges: user.badges.map(b => ({
        name: b.badge.name,
        awardedAt: b.awardedAt,
      })),
      skills: user.skills.map(s => ({
        name: s.skill.name,
        level: s.level,
      })),
      // Entferne die ursprünglichen Arrays
      posts: undefined,
      comments: undefined,
      likePosts: undefined,
      courses: undefined,
      projects: undefined,
      endorsementsReceived: undefined,
    }

    return NextResponse.json(transformedUser, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    console.error('Error fetching user:', error)
    return NextResponse.json(
      { error: 'Fehler beim Abrufen des Benutzers' },
      { status: 500 }
    )
  }
}

// PUT: Benutzer aktualisieren
export async function PUT(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const params = await props.params;
  try {
    const session = await getServerSession(authOptions)

    if (!session?.user) {
      return NextResponse.json(
        { error: 'Nicht authentifiziert' },
        { status: 401 }
      )
    }

    // Prüfe ob der Benutzer Admin ist
    const adminUser = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { role: true }
    })

    if (session.user.role !== 'ADMIN' || adminUser?.role !== 'ADMIN') {
      return NextResponse.json(
        { error: 'Keine Administratorrechte' },
        { status: 403 }
      )
    }

    const parsed = adminUserInput.safeParse(await readJsonObject(request))
    if (!parsed.success || (parsed.data.password !== undefined && !parsed.data.password)) {
      return NextResponse.json(
        { error: 'Ungültige Benutzerdaten oder Passwort' },
        { status: 400 }
      )
    }
    const data = parsed.data
    const { email, name } = data

    // Überprüfe, ob die E-Mail bereits von einem anderen Benutzer verwendet wird
    const existingUser = await prisma.user.findFirst({
      where: {
        ...(await emailEqualsInsensitive(email)),
        NOT: {
          id: params.id
        }
      }
    })

    if (existingUser) {
      return NextResponse.json(
        { error: 'Diese E-Mail-Adresse wird bereits verwendet' },
        { status: 400 }
      )
    }

    const db = courseLearningDatabase()
    const id = params.id
    const actor = session.user.id
    const target = await db.prepare(`SELECT t.email,t.role,t.updatedAt,EXISTS (
      SELECT 1 FROM User a WHERE a.role='ADMIN' AND a.id<>t.id) AS otherAdmin
      FROM User t WHERE t.id=?1 AND EXISTS (SELECT 1 FROM User WHERE id=?2 AND role='ADMIN')`)
      .bind(id,actor).first<{email:string;role:string;updatedAt:string|number;otherAdmin:number}>()
    if (!target) throw new MissingUserError()
    const nextRole = data.role ?? target.role
    if (target.role === 'ADMIN' && nextRole !== 'ADMIN' && !target.otherAdmin) throw new LastAdminError()
    const now = instant()
    const operations = [guard(db,`EXISTS (SELECT 1 FROM User a JOIN User t ON t.id=?1
      WHERE a.id=?2 AND a.role='ADMIN' AND t.role=?3 AND t.email=?4 AND t.updatedAt IS ?5
        AND (t.role<>'ADMIN' OR ?6='ADMIN' OR EXISTS (SELECT 1 FROM User WHERE role='ADMIN' AND id<>?1))
        AND NOT EXISTS (SELECT 1 FROM User WHERE id<>?1 AND lower(trim(email))=?7))`,
      id,actor,target.role,target.email,target.updatedAt,nextRole,email)]
    const restoring = target.role !== 'USER' && nextRole === 'USER' ? await restoreAwards(db,id,target.role,now) : null
    if (restoring) operations.push(...restoring.guards)
    const fields = ['email=?','name=?','role=?','updatedAt=?']
    const values: (string|null)[] = [email,name,nextRole,now]
    for (const key of ['title','bio','contact','image'] as const) {
      if (data[key] !== undefined) { fields.push(key+'=?'); values.push(data[key]) }
    }
    if (target.email.trim().toLowerCase() !== email) {
      fields.push('emailVerified=NULL','verificationToken=NULL','resetPasswordToken=NULL')
    }
    if (data.password) {
      fields.push('password=?')
      values.push(await bcrypt.hash(data.password,12))
      operations.push(db.prepare('DELETE FROM Session WHERE userId=?1').bind(id))
    }
    operations.push(db.prepare(`UPDATE User SET ${fields.join(',')} WHERE id=?`).bind(...values,id))
    const settings = data.settings
    if (settings) {
      const keys = (['emailNotifications','pushNotifications','theme','language'] as const)
        .filter(key=>settings[key] !== undefined)
      if (keys.length) operations.push(db.prepare(`INSERT INTO UserSettings (id,userId,${keys.join(',')})
        VALUES (?,?,${keys.map(()=>'?').join(',')}) ON CONFLICT(userId) DO UPDATE SET
          ${keys.map(key=>key+'=excluded.'+key).join(',')}`)
        .bind(crypto.randomUUID(),id,...keys.map(key=>typeof settings[key] === 'boolean' ? Number(settings[key]) : settings[key])))
    }
    if (target.role === 'USER' && nextRole !== 'USER') {
      operations.push(...revokeInvitations(db,id,false,now),...revokeAwards(db,'member',id,now))
    }
    if (restoring) operations.push(...restoring.writes)
    await db.batch(operations)
    const headers = { 'Cache-Control':'private, no-store' }
    if (id === actor && nextRole !== 'ADMIN') return NextResponse.json({ id, role:nextRole },{headers})
    const result = await readAsAdmin(actor, tx=>tx.user.findUnique({where:{id},select:{
      id:true,email:true,name:true,role:true,image:true,coverImage:true,bio:true,contact:true,title:true,
      createdAt:true,lastLogin:true,updatedAt:true,userSettings:true,isTestAccount:true,endorsements:true,
    }}))
    if (!result.authorized) return NextResponse.json({error:'Keine Administratorrechte'},{status:403,headers})
    if (!result.data) throw new MissingUserError()
    return NextResponse.json(result.data,{headers})
  } catch (error) {
    const handled = mutationError(error)
    if (handled) return handled
    console.error('Error updating user:', error)
    return NextResponse.json(
      { error: 'Fehler beim Aktualisieren des Benutzers' },
      { status: 500 }
    )
  }
}

// DELETE: Benutzer löschen
export async function DELETE(
  request: NextRequest,
  props: { params: Promise<{ id: string }> }
) {
  const params = await props.params;
  try {
    const session = await getServerSession(authOptions)

    if (!session?.user) {
      return NextResponse.json(
        { error: 'Nicht authentifiziert' },
        { status: 401 }
      )
    }

    // Prüfe ob der Benutzer Admin ist
    const adminUser = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { role: true }
    })

    if (session.user.role !== 'ADMIN' || adminUser?.role !== 'ADMIN') {
      return NextResponse.json(
        { error: 'Keine Administratorrechte' },
        { status: 403 }
      )
    }

    // Verhindere das Löschen des eigenen Accounts
    if (session.user.id === params.id) {
      return NextResponse.json(
        { error: 'Sie können Ihren eigenen Account nicht löschen' },
        { status: 400 }
      )
    }

    const db = courseLearningDatabase()
    const id = params.id
    const actor = session.user.id
    const otherCertificates = `EXISTS (SELECT 1 FROM Certificate k JOIN Course c ON c.id=k.courseId
      WHERE c.instructorId=?1 AND k.userId<>?1)`
    const allowed = `FROM User t JOIN User a ON a.id=?2 AND a.role='ADMIN'
      WHERE t.id=?1 AND a.id<>t.id`
    const target = await db.prepare(`SELECT t.role,t.updatedAt,${otherCertificates} AS issued ${allowed}`)
      .bind(id,actor).first<{role:string;updatedAt:string|number;issued:number}>()
    if (!target) throw new MissingUserError()
    if (target.issued) throw new OtherLearnersHaveCertificatesError()
    const now = instant()
    // The acting admin must be a different live account. Foreign keys
    // cascade all remaining user-owned rows and preserve other members' work.
    await db.batch([
      guard(db,`EXISTS (SELECT 1 ${allowed} AND t.role=?3 AND t.updatedAt IS ?4 AND NOT ${otherCertificates})`,
        id,actor,target.role,target.updatedAt),
      ...revokeInvitations(db,id,true,now),
      ...removeEndorsements(db,id),
      ...revokeAwards(db,'instructor',id,now),
      db.prepare('DELETE FROM Certificate WHERE userId=?1').bind(id),
      db.prepare('DELETE FROM H5PContent WHERE userId=?1').bind(id),
      db.prepare('DELETE FROM User WHERE id=?1').bind(id),
    ])

    return NextResponse.json({
      success: true,
      message: 'Benutzer erfolgreich gelöscht'
    })

  } catch (error) {
    const handled = mutationError(error)
    if (handled) return handled
    console.error('Error deleting user:', error)
    return NextResponse.json(
      { error: 'Fehler beim Löschen des Benutzers' },
      { status: 500 }
    )
  }
}
