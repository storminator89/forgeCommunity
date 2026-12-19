"use client";

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/lib/sites-auth/react';
import { getResultHref, resultNames, type SearchTarget } from '@/lib/search-results';
import { NavigationArtwork } from '@/components/navigation-artwork';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { navigationItems, adminNavigation, moderationNavigation, canSeeLearnerJourney } from '@/lib/navigation';
import { canSeeLearnerPathways } from '@/lib/pathway-visibility';

export function NavigationSearch({ collapsed = false, keyboardShortcut = true, onNavigate, hideLearnerPathways = false }: { collapsed?: boolean; keyboardShortcut?: boolean; onNavigate?: () => void; hideLearnerPathways?: boolean }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const router = useRouter();
  const { data: session, status } = useSession();
  const learnerItems = navigationItems.filter(item =>
    (item.href !== '/courses/pathways' || (!hideLearnerPathways && canSeeLearnerPathways(session?.user?.role))) &&
    (item.href !== '/courses/journey' || (status === 'authenticated' && canSeeLearnerJourney(session?.user?.role))));
  const items = [...learnerItems,
    ...(['MODERATOR', 'ADMIN'].includes(session?.user?.role ?? '') ? moderationNavigation : []),
    ...(session?.user?.role === 'ADMIN' ? adminNavigation : [])];
  const term = query.trim();
  const [results, setResults] = useState<SearchTarget[]>([]);
  const [phase, setPhase] = useState<'idle'|'pending'|'done'|'error'>('idle');
  const resultsRef = useRef<HTMLElement>(null);

  useEffect(() => {
    setResults([]);
    if (!open || term.length < 2 || !session?.user?.id) { setPhase('idle'); return; }
    const controller = new AbortController();
    setPhase('pending');
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch('/api/search?type=all&limit=5&query=' + encodeURIComponent(term), {
          signal: controller.signal, cache: 'no-store',
        });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (controller.signal.aborted) return;
        setResults(data.results.slice(0, 5));
        setPhase('done');
      } catch {
        if (!controller.signal.aborted) setPhase('error');
      }
    }, 240);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [term, open, session?.user?.id]);
  const matches = items.filter(item => item.name.toLocaleLowerCase('de').includes(term.toLocaleLowerCase('de')));

  useEffect(() => {
    if (!keyboardShortcut) return;
    const shortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (!open) returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setOpen(!open);
      }
    };
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, [keyboardShortcut, open]);

  const navigate = (href: string) => {
    // Navigation owns the next focus target; the old drawer may be closing.
    returnFocusRef.current = null;
    setOpen(false); setQuery(''); onNavigate?.();
    if (href.startsWith('/')) router.push(href);
    else window.location.assign(href);
  };
  return <>
    <button type="button" onClick={event => { returnFocusRef.current = event.currentTarget; setOpen(true); }} aria-label="Schnellsuche öffnen"
      className={`mb-5 flex h-11 w-full items-center gap-2 rounded-[10px] border border-input bg-background px-3 text-sm text-muted-foreground transition-colors hover:border-primary hover:text-foreground ${collapsed ? 'lg:justify-center lg:px-0' : ''}`}>
      <NavigationArtwork href="/search" className="h-4 w-4" />
      <span className={collapsed ? 'lg:hidden' : ''}>Schnellsuche</span>
      <kbd className={`ml-auto rounded-[0.25rem] border px-1.5 py-0.5 text-[11px] ${collapsed ? 'lg:hidden' : ''}`}>⌘/Ctrl K</kbd>
    </button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent aria-describedby={undefined} className="max-w-lg gap-4 border-input p-5 sm:p-7" onCloseAutoFocus={event => {
        // Button and shortcut openers live outside Radix's DialogTrigger tree.
        event.preventDefault();
        const target = returnFocusRef.current;
        returnFocusRef.current = null;
        if (target?.isConnected) target.focus();
      }}>
        <div className="space-y-1">
          <DialogTitle className="text-xl font-semibold tracking-tight">Schnell zum Ziel</DialogTitle>

        </div>
        <form onSubmit={event => { event.preventDefault(); navigate(`/search?q=${encodeURIComponent(term)}`); }}>
          <Input autoFocus maxLength={120} onKeyDown={event => {
            if (event.key === 'ArrowDown') { event.preventDefault(); resultsRef.current?.querySelector('button')?.focus(); }
          }} aria-label="Bereich oder Inhalt suchen" placeholder="Was suchst du?" value={query} onChange={event => setQuery(event.target.value)} />
        </form>
        <p role="status" className="sr-only">{matches.length} Bereiche gefunden</p>
        <nav aria-label="Suchergebnisse" className="max-h-[50dvh] overflow-y-auto p-1" ref={resultsRef}
          onKeyDown={event => {
            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
            event.preventDefault();
            const buttons = Array.from(event.currentTarget.querySelectorAll('button'));
            const next = buttons.indexOf(event.target as HTMLButtonElement) + (event.key === 'ArrowDown' ? 1 : -1);
            if (next < 0) event.currentTarget.parentElement?.querySelector('input')?.focus();
            else buttons[next]?.focus();
          }}>
          {phase !== 'idle' && <div role="status" className="text-sm text-muted-foreground px-3 py-2">
            {phase === 'pending' ? 'Inhalte werden gesucht …' : phase === 'error' ? 'Vorschläge nicht verfügbar.' : results.length ? 'Passende Inhalte' : 'Keine passenden Inhalte.'}
          </div>}
          {results.map(item => <button key={item.type + item.id} type="button" onClick={() => navigate(getResultHref(item))}
            className="flex min-h-11 w-full items-center gap-3 rounded-[10px] px-3 py-2 text-left text-sm hover:bg-muted">
            <span className="min-w-0 flex-1 truncate font-medium">{item.title}</span>
            <span className="text-muted-foreground">{resultNames[item.type]}</span>
          </button>)}
          {matches.length > 0 && term && <p className="px-3 py-2 text-sm text-muted-foreground">Bereiche</p>}
          {matches.map(item => <button type="button" key={item.href} onClick={() => navigate(item.href)}
            className="flex min-h-11 w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-left text-sm hover:bg-muted">
            <NavigationArtwork href={item.href} className="h-4 w-4" fallback={<item.icon className="h-4 w-4" aria-hidden="true" />} />{item.name}
          </button>)}
          {term.length >= 2 && <button type="button" onClick={() => navigate(`/search?q=${encodeURIComponent(term)}`)} className="mt-2 min-h-11 w-full [overflow-wrap:anywhere] rounded-[10px] border border-input bg-background px-3 py-3 text-left text-sm font-medium text-primary hover:bg-accent">Alle Ergebnisse für „{term}“</button>}
        </nav>
      </DialogContent>
    </Dialog>
  </>;
}
