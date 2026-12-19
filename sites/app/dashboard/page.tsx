'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { BadgeCheck, BookOpen, Calendar, Check, ChevronDown, Circle, Compass, Hammer, MessageCircle, Settings2, Users } from 'lucide-react'
import { AppShell, AppHeader } from '@/components/app-shell'
import { Sidebar } from '@/components/Sidebar'
import { ThemeToggle } from '@/components/theme-toggle'
import { UserNav } from '@/components/user-nav'
import { PageContainer } from '@/components/discovery'
import { PageState } from '@/components/page-state'
import { CollectionCover } from '@/components/collection-cover'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { PersonalProgressDashboard } from '@/components/community/PersonalProgressDashboard'
import { usePrivateRewards } from '@/hooks/usePrivateRewards'
import { usePrivateContributions } from '@/hooks/usePrivateContributions'
import { useSession } from '@/lib/sites-auth/react'
import { homeChoices, type HomeFocus, type HomeData } from '@/lib/home'
import { fetchCommunityJson } from '@/lib/community-feed'
import { journeyCourseHref } from '@/app/courses/journey/journey-course-url'

interface Course {
  id: string; title: string; category: string; imageUrl: string | null; instructor: string | null
  participants: number; maxStudents: number | null; canDelete: boolean; price: number | null
  isEnrolled: boolean; completed: boolean; endDate: string | null
}
type Goal = { completedLeaves: number; targetLeaves: number; status: 'active' | 'paused' | 'achieved' | 'ended' }
const goalLabel = { active: 'Mein Lernziel', paused: 'Lernziel pausiert', achieved: 'Lernziel erreicht', ended: 'Lernziel beendet' }
const focusIcons = { learn: BookOpen, connect: Users, build: Hammer, explore: Compass }
const tasks = [
  { key: 'post', action: 'Einen Beitrag schreiben', href: '/community' },
  { key: 'reply', action: 'Auf einen Beitrag antworten', href: '/community?unanswered=1' },
  { key: 'project', action: 'Ein Projekt teilen', href: '/showcases' },
] as const

// The home view only reads other domains via their existing, permission-aware
// endpoints. A failed recommendation should not hide the rest of the page.
function useHomeRead<T>(url: string | null) {
  const [revision, retry] = useState(0)
  const [state, set] = useState<{ data?: T; failed?: boolean }>({})
  useEffect(() => {
    if (!url) return
    const controller = new AbortController()
    set({})
    fetchCommunityJson<T>(url, { cache: 'no-store', signal: controller.signal }).then(
      data => { if (!controller.signal.aborted) set({ data }) },
      () => { if (!controller.signal.aborted) set({ failed: true }) }
    )
    return () => controller.abort()
  }, [url, revision])
  return { ...state, retry: () => retry(i => i+1) }
}

function pickCourses(courses: Course[], skills: string[]) {
  const active = courses.filter(c => !c.canDelete && c.isEnrolled && !c.completed)
  const available = courses.filter(c => !c.isEnrolled && !c.canDelete && !c.price &&
    (c.maxStudents === null || c.participants < c.maxStudents) &&
    (!c.endDate || c.endDate >= new Date().toISOString().slice(0,10)))
  const ranked = available.map(course => {
    const text = `${course.title} ${course.category}`.toLocaleLowerCase('de')
    const match = skills.find(s => text.includes(s.toLocaleLowerCase('de')))
    return { course, match }
  }).sort((a,b) => Number(!!b.match)-Number(!!a.match) || b.course.participants-a.course.participants)
  return { active, ranked }
}

function Dashboard({ id, name, role }: { id: string; name?: string | null; role?: string | null }) {
  const home = useHomeRead<HomeData>('/api/home')
  const courses = useHomeRead<Course[]>('/api/courses')
  const goal = useHomeRead<{ goal: Goal | null }>(role === 'USER' ? '/api/learning-goals/me' : null)
  const rewards = usePrivateRewards(id)
  const contributions = usePrivateContributions(id)
  const [saved, setSaved] = useState<HomeFocus>()
  const [changing, setChanging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const changeRef = useRef<HTMLButtonElement>(null)
  const firstOption = useRef<HTMLButtonElement>(null)
  const data = home.data

  async function choose(focus: HomeFocus) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await fetchCommunityJson('/api/home', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ focus }),
      })
      setSaved(focus)
      setChanging(false)
      requestAnimationFrame(() => changeRef.current?.focus())
    } catch { setError('Auswahl konnte nicht gespeichert werden. Bitte erneut versuchen.') }
    finally { setBusy(false) }
  }
  if (home.failed) return <PageState kind="error" title="Übersicht konnte nicht geladen werden" action={<Button onClick={home.retry}>Erneut versuchen</Button>} />
  if (!data) return <div role="status" className="fc-home-skeleton motion-safe:animate-pulse"><span className="sr-only">Übersicht wird geladen …</span></div>

  const firstName = name?.trim().split(/\s+/)[0]
  const focus = saved ?? data.focus
  const intro = (!data.introDone && !saved) || changing
  const { active, ranked } = pickCourses(courses.data ?? [], data.skills)
  const course = active[0]
  const myGoal = goal.data?.goal
  const mainAction = {
    connect: { label: 'Mitglieder entdecken', href: '/members', text: 'Finde Menschen mit ähnlichen Interessen.' },
    build: { label: 'Zur Projektgalerie', href: '/showcases', text: 'Zeig dein Projekt und hol dir Feedback.' },
    learn: { label: 'Kurs finden', href: '/courses', text: 'Was möchtest du als Nächstes lernen?' },
    explore: { label: 'Zum Feed', href: '/community', text: 'Was gibt es Neues in deiner Community?' },
  }[focus]
  const next = course && (focus === 'learn' || focus === 'explore') ? {
    text: course.title, href: role === 'USER' ? journeyCourseHref(course.id) : '/courses/' + encodeURIComponent(course.id),
    label: 'Weiterlernen',
  } : mainAction
  const progress = tasks.filter(task => data.week[task.key]).length
  const completed = rewards.summary?.completedCourses
  const milestones = [1,3,5]
  const level = completed !== undefined ? milestones.filter(n => n <= completed).length + 1 : null
  const coursesToShow = [...active.slice(0,2).map(course => ({ course, match: 'In Arbeit' })), ...ranked].slice(0,2)
  const project = data.project
  return <div className="fc-home">
    <section className="fc-hello" aria-labelledby="welcome">
      <div>
        <h2 id="welcome">{intro && !changing ? 'Willkommen' : 'Hallo'}{firstName && `, ${firstName}`}!</h2>
        {intro ? <>
          <p>Womit möchtest du starten?</p>
          <div className="fc-choice" role="group" aria-label="Schwerpunkt wählen" aria-busy={busy}>
            {(Object.keys(homeChoices) as HomeFocus[]).map((key,i) => {
              const Icon = focusIcons[key]
              return <button type="button" ref={i===0 ? firstOption : undefined} key={key} disabled={busy}
                aria-pressed={changing && key===focus} onClick={() => void choose(key)}>
                <Icon size={18} aria-hidden />{homeChoices[key]}
              </button>
            })}
          </div>
          {error && <p role="alert">{error}</p>}
        </> : <>
          <p>{next.text}</p>
          <div className="flex flex-wrap gap-2">
            <Link className="fc-primary-action" href={next.href}>{next.label}</Link>
            <button type="button" ref={changeRef} className="fc-change" aria-label="Schwerpunkt ändern" title="Schwerpunkt ändern"
              onClick={() => { setChanging(true); requestAnimationFrame(() => firstOption.current?.focus()) }}><Settings2 size={19} aria-hidden /></button>
          </div>
        </>}
      </div>
      <img src="/images/home/forge-workbench-768.webp" alt="" width={768} height={512} fetchPriority="high" />
    </section>
    <div className="fc-home-layout">
      <div className="fc-home-col">
        <section className="fc-home-section" aria-labelledby="course-heading">
          <div className="fc-home-head"><h2 id="course-heading">{active.length ? 'Deine Kurse' : !ranked.length ? 'Wissen und Lernen' : 'Für dich ausgewählt'}</h2><Link href="/courses">Alle Kurse</Link></div>
          {courses.failed ? <button className="fc-retry" onClick={courses.retry}>Kurse erneut laden</button>
            : !courses.data ? <div role="status" className="fc-strip-skeleton motion-safe:animate-pulse"><span className="sr-only">Kurse werden geladen</span></div>
            : coursesToShow.length ? coursesToShow.map(({ course: c, match }) => <Link className="fc-home-row" key={c.id}
              href={c.isEnrolled && role === 'USER' ? journeyCourseHref(c.id) : '/courses/'+encodeURIComponent(c.id)}>
              <span className="fc-cover-frame"><CollectionCover id={c.id} title={c.title} src={c.imageUrl} /></span>
              <span className="min-w-0"><strong>{c.title}</strong>
                <small>{c.isEnrolled ? 'Weiterlernen' : match ? `Passend zu deinem Skill „${match}“` : c.instructor || 'Kurs entdecken'}</small>
              </span>
            </Link>) : <Link className="fc-home-row" href={role === 'USER' ? '/knowledgebase' : '/courses'}>
              <img src="/images/navigation/knowledge.webp" alt="" width="58" height="58" />
              <span><strong>{role === 'USER' ? 'Wissensdatenbank entdecken' : 'Kurse verwalten'}</strong>
              </span></Link>}
          {goal.failed ? <button className="fc-retry" onClick={goal.retry}>Lernziel erneut laden</button> : role === 'USER' && goal.data &&
            <Link href="/courses/goals" className="fc-goal">
              {myGoal ? <><span>{goalLabel[myGoal.status]}</span><strong>{myGoal.completedLeaves} von {myGoal.targetLeaves}</strong>
                <progress value={Math.min(myGoal.completedLeaves, myGoal.targetLeaves)} max={myGoal.targetLeaves} aria-label="Lernziel" /></>
                : <><BadgeCheck size={18} aria-hidden />Persönliches Lernziel setzen</>}
            </Link>}
        </section>

        <section className="fc-home-section" aria-labelledby="talk-heading">
          <div className="fc-home-head"><h2 id="talk-heading">Aus der Community</h2><Link href="/community">Zum Feed</Link></div>
          {data.conversations.map(post => <Link className="fc-home-row" key={post.id} href={`/community#post-${encodeURIComponent(post.id)}`}>
            <Avatar className="size-10 shrink-0"><AvatarImage alt="" src={post.image || undefined} /><AvatarFallback>{post.author?.[0] || '?'}</AvatarFallback></Avatar>
            <span className="min-w-0 flex-1"><strong>{post.title}</strong><small>{post.author || 'Mitglied'}</small></span>
            <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground"><MessageCircle size={16} aria-hidden />{post.comments}<span className="sr-only"> Kommentare</span></span>
          </Link>)}
          {!data.conversations.length && <Link className="fc-home-row" href="/community"><MessageCircle aria-hidden /><strong>Erstes Gespräch starten</strong></Link>}
        </section>
        {project && <section className="fc-home-section">
          <div className="fc-home-head"><h2>Neues Projekt</h2><Link href="/showcases">Galerie</Link></div>
          <Link className="fc-home-row" href={`/projects/${encodeURIComponent(project.id)}`}>
            <span className="fc-cover-frame"><CollectionCover id={project.id} title={project.title} src={project.imageUrl} project /></span>
            <span><strong>{project.title}</strong><small>{project.author}</small></span>
          </Link>
        </section>}
      </div>

      <div className="fc-home-col">
        <section className="fc-home-section fc-achievements" aria-label="Privater Fortschritt">
          <div className="fc-home-head"><h2>Dein Fortschritt</h2>{level && <b>Level {level}</b>}</div>
          {rewards.error ? <button className="fc-retry" onClick={rewards.refresh}>Fortschritt erneut laden</button> : completed === undefined ?
            <div className="fc-strip-skeleton motion-safe:animate-pulse" role="status"><span className="sr-only">Fortschritt wird geladen</span></div> :
            <>
              <div className="fc-progress-score"><img src="/images/navigation/skills.webp" alt="" width={68} height={68} />
                <div><strong>{rewards.summary?.points} Kurspunkte</strong><small>{completed === 1 ? '1 Kurs abgeschlossen' : `${completed} Kurse abgeschlossen`}</small></div>
              </div>
              <ol className="fc-levels" aria-label="Abzeichen für abgeschlossene Kurse">
                {milestones.map(n => <li key={n} data-earned={completed >= n}>
                  {completed >= n ? <BadgeCheck aria-label="Erreicht" size={19} /> : <Circle size={17} aria-label="Noch offen" />}
                  {n===1 ? '1 Kurs' : `${n} Kurse`}
                </li>)}
              </ol>
            </>}
          <details className="fc-reward-details">
            <summary>Meilensteine und Punkteverlauf <ChevronDown size={16} aria-hidden /></summary>
            <PersonalProgressDashboard rewards={rewards} contributions={contributions} role={role} isSignedIn />
          </details>
        </section>
        <section className="fc-home-section" aria-labelledby="week-heading">
          <div className="fc-home-head"><h2 id="week-heading">Diese Woche</h2><span>{progress} von {tasks.length}</span></div>
          {tasks.map(task => <Link className="fc-task" key={task.key} data-done={data.week[task.key]} href={task.href}>
            {data.week[task.key] ? <Check size={19} aria-label="Erledigt" /> : <Circle size={18} aria-label="Offen" />}
            {task.action}
          </Link>)}
        </section>
        <section className="fc-home-section">
          <div className="fc-home-head"><h2>Nächste Termine</h2><Link href="/events">Kalender</Link></div>
          {data.events.map(event => {
            const date = new Date(event.date)
            return <Link key={event.id} href={`/events#event-${encodeURIComponent(event.id)}`} className="fc-home-row">
              <time dateTime={event.date}>{date.toLocaleDateString('de-DE',{ day:'2-digit', month:'short' })}</time>
              <span><strong>{event.title}</strong><small>{date.toLocaleTimeString('de-DE',{ hour:'2-digit',minute:'2-digit', timeZoneName:'short' })}{event.attending ? ', zugesagt' : ''}</small></span>
            </Link>
          })}
          {!data.events.length && <Link href="/events" className="fc-task"><Calendar size={18} aria-hidden />Keine anstehenden Termine</Link>}
        </section>
      </div>
    </div>
  </div>
}

export default function HomePage() {
  const { data: session, status } = useSession()
  return <AppShell>
    <Sidebar />
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <AppHeader><div className="app-header-row"><h1 className="app-header-title">Übersicht</h1>
        <div className="app-header-actions"><ThemeToggle /><UserNav /></div></div></AppHeader>
      <main id="page-content" tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto">
        <PageContainer>{status === 'loading' ? <div role="status" className="fc-home-skeleton motion-safe:animate-pulse"><span className="sr-only">Anmeldung wird geprüft …</span></div> :
          session?.user?.id ? <Dashboard key={session.user.id + session.user.role} id={session.user.id} name={session.user.name} role={session.user.role} />
            : <PageState title="Bitte melde dich an" action={<Button asChild><Link href="/login">Anmelden</Link></Button>} />}
        </PageContainer>
      </main>
    </div>
  </AppShell>
}
