'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, ArrowRight, BookOpen, Users } from 'lucide-react'
import { AppShell, AppHeader } from '@/components/app-shell'
import { Sidebar } from '@/components/Sidebar'
import { PageState } from '@/components/page-state'
import { PageContainer } from '@/components/discovery'
import { ThemeToggle } from '@/components/theme-toggle'
import { UserNav } from '@/components/user-nav'
import { CollectionCover } from '@/components/collection-cover'
import { Button } from '@/components/ui/button'

export interface CatalogCourse {
  id:string; title:string; instructor:string|null; description:string; imageUrl:string|null
  price:number|null; currency:string|null; participants:number; maxStudents:number|null
}

export function CourseIntro({ course }: {course:CatalogCourse|null}) {
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const remaining = course?.maxStudents == null ? null : Math.max(0,course.maxStudents-course.participants)
  const paid = (course?.price ?? 0)>0

  async function enroll() {
    if (!course || busy || paid || remaining===0) return
    const path = '/courses/'+encodeURIComponent(course.id)
    setBusy(true)
    setError('')
    try {
      const result = await fetch('/api'+path+'/enrollment',{method:'POST'})
      if (result.status===401) {
        window.location.assign('/login?callbackUrl='+encodeURIComponent(path))
        return
      }
      if (!result.ok || !(await result.json()).isEnrolled) {
        setError(result.status === 409 ? 'Dieser Platz ist nicht mehr verfügbar.' :
          result.status === 404 ? 'Der Kurs ist nicht mehr verfügbar.' : 'Anmeldung fehlgeschlagen. Bitte versuche es erneut.')
        setBusy(false)
        return
      }
      window.location.assign(path+'/contents')
    } catch {
      setError('Verbindung unterbrochen. Versuche es erneut.')
      setBusy(false)
    }
  }

  return <AppShell>
    <Sidebar />
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <AppHeader><div className="app-header-row"><h1 className="app-header-title">Kursübersicht</h1>
        <div className="app-header-actions"><ThemeToggle /><UserNav /></div></div></AppHeader>
      <main id="page-content" tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto">
        <PageContainer>
          <Link className="mb-5 inline-flex min-h-11 items-center gap-2 text-sm font-medium hover:underline" href="/courses">
            <ArrowLeft aria-hidden size={18}/> Alle Kurse
          </Link>
          {!course ? <PageState title="Dieser Kurs ist nicht verfügbar" action={<Button asChild><Link href="/courses">Kurse entdecken</Link></Button>} />
            : <article className="fc-course-intro">
            <div className="fc-intro-art"><CollectionCover id={course.id} title={course.title} src={course.imageUrl} /></div>
            <div className="min-w-0 p-5 sm:p-8 lg:p-10">
              {course.instructor && <p className="mb-3 inline-flex items-center gap-2 text-sm font-medium text-muted-foreground"><BookOpen size={18} aria-hidden />Mit {course.instructor}</p>}
              <h2 className="text-3xl font-semibold tracking-tight">{course.title}</h2>
              {course.description && <p className="mt-4 leading-relaxed">{course.description}</p>}
              <div className="mt-6 flex flex-wrap items-center gap-4 border-t pt-5 text-sm">
                <span className="inline-flex items-center gap-2"><Users size={18} aria-hidden />
                  {remaining === null ? course.participants + ' angemeldet' :
                    remaining === 1 ? 'Ein Platz frei' : remaining + ' Plätze frei'}
                </span>
                <span className="font-semibold">{paid ? (course.price?.toLocaleString('de-DE',{minimumFractionDigits:2})+' '+(course.currency || 'EUR')) : 'Kostenlos'}</span>
              </div>
              {paid || remaining===0 ? <p className="mt-4 text-muted-foreground">{remaining===0 ? 'Der Kurs ist ausgebucht.' : 'Online-Anmeldung derzeit nicht verfügbar.'}</p>
                : <Button type="button" className="mt-6" disabled={busy} onClick={enroll}>{busy ? 'Wird angemeldet …' : 'Zum Kurs anmelden'} <ArrowRight size={17} aria-hidden /></Button>}
              {error && <p className="mt-3 text-destructive" role="alert">{error}</p>}
            </div>
          </article>}
        </PageContainer>
      </main>
    </div>
  </AppShell>
}
