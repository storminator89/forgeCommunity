import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { emailEqualsInsensitive } from '@/lib/server/database-query'
import { getServerSession } from '@/lib/sites-auth/server'
import { authOptions } from '@/lib/auth'
import { readJsonObject, requestErrorResponse } from '@/lib/server/api-input'
import { saveAccount } from '@/lib/server/d1-profile'
import { ownProfileInput } from '@/lib/server/profile-input'

// GET-Handler für das Abrufen des Benutzerprofils
export async function GET() {
    try {
        const session = await getServerSession(authOptions)

        if (!session?.user?.id) {
            return NextResponse.json(
                { error: 'Nicht autorisiert' },
                { status: 401 }
            )
        }

        const user = await prisma.user.findUnique({
            where: {
                id: session.user.id
            },
            select: {
                id: true,
                name: true,
                email: true,
                image: true,
                userSettings: {
                    select: {
                        language: true,
                        emailNotifications: true,
                        pushNotifications: true,
                        publicRankingOptIn: true,
                    }
                }
            }
        })

        if (!user) {
            return NextResponse.json(
                { error: 'Benutzer nicht gefunden' },
                { status: 404 }
            )
        }

        return NextResponse.json(user, {headers: { "Cache-Control":"private, no-store" }})

    } catch (error) {
        console.error('Fehler beim Abrufen des Benutzerprofils:', error)
        return NextResponse.json(
            { error: 'Interner Serverfehler' },
            { status: 500 }
        )
    }
}

// PUT-Handler für das Aktualisieren des Benutzerprofils
export async function PUT(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions)

        if (!session?.user?.id) {
            return NextResponse.json(
                { error: 'Nicht autorisiert' },
                { status: 401 }
            )
        }

        const parsed = ownProfileInput.safeParse(await readJsonObject(request))
        if (!parsed.success) {
            return NextResponse.json(
                { error: 'Ungültige Profildaten' },
                { status: 400 }
            )
        }
        const data = parsed.data
        const { name, email } = data

        const existingUser = email
            ? await prisma.user.findFirst({
                where: {
                    ...(await emailEqualsInsensitive(email)),
                    NOT: { id: session.user.id },
                },
                select: { id: true },
            })
            : null

        if (existingUser) {
            return NextResponse.json(
                { error: 'Diese E-Mail-Adresse wird bereits verwendet' },
                { status: 409 }
            )
        }

        await saveAccount(session.user.id, data)
        return GET()
    } catch (error) {
        const invalidBody = requestErrorResponse(error)
        if (invalidBody) return invalidBody
        console.error('Fehler beim Aktualisieren des Benutzerprofils:', error)
        return NextResponse.json(
            { error: 'Interner Serverfehler' },
            { status: 500 }
        )
    }
}
