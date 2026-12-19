import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { emailEqualsInsensitive } from '@/lib/server/database-query'
import { getServerSession } from '@/lib/sites-auth/server'
import { authOptions } from '@/lib/auth'
import bcrypt from 'bcryptjs'
import { adminUserInput } from '@/lib/server/account-security'
import { readJsonObject, requestErrorResponse } from '@/lib/server/api-input'
import { d1SpaceDatabase } from '@/lib/server/d1-space-reads'
import { readAsAdmin } from '@/lib/server/admin-read'

class AdminRoleLostError extends Error {}

// GET: Alle Benutzer abrufen
export async function GET(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions)

    if (!session?.user || session.user.role !== 'ADMIN') {
      return NextResponse.json(
        { error: session?.user ? 'Keine Administratorrechte' : 'Nicht authentifiziert' },
        { status: session?.user ? 403 : 401 }
      )
    }

    const result = await readAsAdmin(session.user.id, tx => tx.user.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        image: true,
        role: true,
        isTestAccount: true,
        title: true,
        contact: true,
        createdAt: true,
        lastLogin: true,
        skills: {
          select: {
            skill: true,
          }
        },
        _count: {
          select: {
            followers: true,
            following: true,
          }
        }
      }
    }));
    if (!result.authorized) {
      return NextResponse.json({ error: 'Keine Administratorrechte' }, { status: 403 })
    }
    const users = result.data;

    const transformedUsers = users.map(user => ({
      id: user.id,
      name: user.name,
      email: user.email,
      image: user.image,
      role: user.role,
      isTestAccount: user.isTestAccount,
      title: user.title,
      contact: user.contact,
      createdAt: user.createdAt,
      lastLogin: user.lastLogin,
      skills: user.skills.map(s => ({
        name: s.skill.name,
      })),
      stats: {
        followersCount: user._count.followers,
        followingCount: user._count.following,
      }
    }));

    return NextResponse.json(transformedUsers, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('Error fetching users:', error)
    return NextResponse.json(
      { error: 'Fehler beim Abrufen der Benutzer' },
      { status: 500 }
    )
  }
}

// POST: Neuen Benutzer erstellen
export async function POST(request: NextRequest) {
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

    if (!adminUser || adminUser.role !== 'ADMIN') {
      return NextResponse.json(
        { error: 'Keine Administratorrechte' },
        { status: 403 }
      )
    }

    const parsed = adminUserInput.safeParse(await readJsonObject(request))
    if (!parsed.success || !parsed.data.password) {
      return NextResponse.json(
        { error: 'Ungültige Benutzerdaten oder Passwort (12–72 UTF-8-Bytes, Groß-/Kleinbuchstaben, Zahl und Sonderzeichen erforderlich)' },
        { status: 400 }
      )
    }
    const data = parsed.data
    const { email, name } = data
    const password = data.password
    if (!password) return NextResponse.json({ error: 'Passwort erforderlich' }, { status: 400 })

    // Überprüfe, ob die E-Mail bereits existiert
    const existingUser = await prisma.user.findFirst({
      where: await emailEqualsInsensitive(email)
    })

    if (existingUser) {
      return NextResponse.json(
        { error: 'Diese E-Mail-Adresse wird bereits verwendet' },
        { status: 400 }
      )
    }

    // Passwort hashen
    const hashedPassword = await bcrypt.hash(password, 12)

    const id = crypto.randomUUID()
    const db = d1SpaceDatabase()
    const now = new Date().toISOString()
    const [account] = await db.batch([
      db.prepare(`INSERT INTO User (id,email,name,password,role,title,bio,contact,image,createdAt,updatedAt)
        SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?10 FROM User a WHERE a.id=?11 AND a.role='ADMIN'`)
        .bind(id,email,name,hashedPassword,data.role || 'USER',data.title || null,data.bio || null,
          data.contact || null,data.image || null,now,session.user.id),
      db.prepare(`INSERT INTO UserSettings(id,userId,emailNotifications,pushNotifications,theme,language)
        SELECT ?1,?2,?3,?4,?5,?6 WHERE changes()=1`).bind(crypto.randomUUID(),id,
          Number(data.settings?.emailNotifications ?? true), Number(data.settings?.pushNotifications ?? true),
          data.settings?.theme || 'LIGHT',data.settings?.language || 'de'),
    ])
    if (!account.meta.changes) throw new AdminRoleLostError()
    const newUser = await prisma.user.findUniqueOrThrow({ where:{id},include:{userSettings:true} })

    // Entferne das Passwort aus der Antwort
    const { password: _password, verificationToken: _verificationToken, resetPasswordToken: _resetPasswordToken, ...userWithoutPassword } = newUser

    return NextResponse.json(userWithoutPassword)

  } catch (error) {
    const inputError = requestErrorResponse(error)
    if (inputError) return inputError
    if (error instanceof AdminRoleLostError) {
      return NextResponse.json({ error: 'Keine Administratorrechte' }, { status: 403 })
    }
    if (typeof error === 'object' && error !== null && 'code' in error) {
      if (error.code === 'P2034') return NextResponse.json({ error: 'Gleichzeitige Änderung. Bitte erneut versuchen.' }, { status: 409 })
      if (error.code === 'P2002') return NextResponse.json({ error: 'Diese E-Mail-Adresse wird bereits verwendet' }, { status: 409 })
    }
    console.error('Error creating user:', error)
    return NextResponse.json(
      { error: 'Fehler beim Erstellen des Benutzers' },
      { status: 500 }
    )
  }
}
