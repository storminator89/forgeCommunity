"use client"

import { useNotifications } from "@/contexts/NotificationContext"
import { Bell } from "lucide-react"
import { useSyncExternalStore } from "react"
import Link from "next/link"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useSession, signOut } from "next-auth/react"
import type { Session } from "next-auth"
import { canSeeLearnerJourney } from "@/lib/navigation"
import { usePathname, useRouter } from "next/navigation"
import {
  User,
  Settings,
  LogOut,
  Shield,
  BookOpen,
  MessageSquare
} from "lucide-react"

function subscribeLocation(callback: () => void) {
  window.addEventListener('popstate', callback)
  window.addEventListener('hashchange', callback)
  return () => {
    window.removeEventListener('popstate', callback)
    window.removeEventListener('hashchange', callback)
  }
}

/** Keep a local return destination without depending on an authenticated view. */
export function useSignInHref() {
  const pathname = usePathname()
  const destination = useSyncExternalStore(subscribeLocation,
    () => `${window.location.pathname}${window.location.search}${window.location.hash}`,
    () => pathname || '/community')
  const callback = destination.startsWith('/') && !destination.startsWith('//') && !destination.includes('\\')
    ? destination : '/community'
  return `/login?callbackUrl=${encodeURIComponent(callback)}`
}

export function UserNav() {
  const { data: session, status } = useSession()
  const signInHref = useSignInHref()
  const { unreadCount } = useNotifications()

  if (status === 'loading') return <span className="flex h-11 w-11 items-center justify-center" role="status">
    <span className="h-8 w-8 rounded-full bg-muted" aria-hidden="true" />
    <span className="sr-only">Anmeldung wird geprüft</span>
  </span>
  if (status !== 'authenticated' || !session?.user?.id) return <Button asChild variant="outline">
    <Link prefetch={false} href={signInHref}>Anmelden</Link>
  </Button>

  // A different account or role must never inherit an open private menu.
  return <>
    <Link href="/notifications" className="studio-bell" aria-label={unreadCount ? 'Benachrichtigungen, ' + unreadCount + ' ungelesen' : 'Benachrichtigungen'}>
      <Bell size={19} aria-hidden="true" />
      {unreadCount > 0 && <span aria-hidden="true" />}
    </Link>
    <AccountMenu key={JSON.stringify([session.user.id, session.user.role])} session={session} />
  </>
}

function AccountMenu({ session }: { session: Session }) {
  const router = useRouter()
  const learningDestination = canSeeLearnerJourney(session.user.role)
    ? { label: 'Mein Lernweg', href: '/courses/journey' }
    : { label: 'Kursübersicht', href: '/courses' }

  const handleSignOut = async () => {
    await signOut({ callbackUrl: '/login', redirect: true })
  }

  const getInitials = (name: string | null | undefined) => {
    if (!name) return "U"
    return name
      .split(" ")
      .map(word => word[0])
      .join("")
      .toUpperCase()
      .slice(0, 2)
  }

  const navigateToProfile = () => {
    if (session?.user?.id) {
      router.push(`/profile/${session.user.id}`)
    }
  }

  const navigateToSettings = () => {
    router.push('/settings')
  }

  const navigateToAdmin = () => {
    router.push('/admin/dashboard')
  }

  const navigateToCourses = () => {
    router.push(learningDestination.href)
  }

  const navigateToMessages = () => {
    router.push('/chat')
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          aria-label="Benutzermenü öffnen"
          className="relative h-11 w-11 rounded-full p-0 hover:bg-accent"
        >
          <Avatar className="h-8 w-8">
            <AvatarImage
              src={session?.user?.image || ''}
              alt={session?.user?.name || 'User'}
              className="object-cover"
            />
            <AvatarFallback className="bg-muted">
              {getInitials(session?.user?.name)}
            </AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56" align="end" forceMount>
        <DropdownMenuLabel className="font-normal">
          <div className="flex flex-col space-y-1">
            <p className="text-sm font-medium leading-none">
              {session?.user?.name}
            </p>
            <p className="text-xs leading-none text-muted-foreground">
              {session?.user?.email}
            </p>
            {session?.user?.title && (
              <p className="text-xs text-muted-foreground">
                {session.user.title}
              </p>
            )}
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem
            onClick={navigateToProfile}
            className="cursor-pointer hover:bg-accent"
          >
            <User className="mr-2 h-4 w-4" />
            <span>Profil</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={navigateToSettings}
            className="cursor-pointer hover:bg-accent"
          >
            <Settings className="mr-2 h-4 w-4" />
            <span>Einstellungen</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={navigateToCourses}
            className="cursor-pointer hover:bg-accent"
          >
            <BookOpen className="mr-2 h-4 w-4" />
            <span>{learningDestination.label}</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={navigateToMessages}
            className="cursor-pointer hover:bg-accent"
          >
            <MessageSquare className="mr-2 h-4 w-4" />
            <span>Nachrichten</span>
          </DropdownMenuItem>
        </DropdownMenuGroup>
        {session?.user?.role === 'ADMIN' && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem
                onClick={navigateToAdmin}
                className="cursor-pointer hover:bg-accent"
              >
                <Shield className="mr-2 h-4 w-4" />
                <span>Admin Dashboard</span>
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={handleSignOut}
          className="text-destructive cursor-pointer hover:bg-destructive/10 focus:bg-destructive/10 focus:text-destructive"
        >
          <LogOut className="mr-2 h-4 w-4" />
          <span>Abmelden</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
