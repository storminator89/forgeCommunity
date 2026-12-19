'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { SiteSession } from './server';

type Status = 'loading' | 'authenticated' | 'unauthenticated';
type DisplayProfile = Partial<Pick<SiteSession['user'], 'name' | 'image' | 'title' | 'email'>>;
type SessionContextValue = { syncProfile: (id: string, changes: DisplayProfile) => void; data: SiteSession | null; status: Status; update: () => Promise<SiteSession | null> };
const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<SiteSession | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const update = useCallback(async () => {
    setStatus('loading');
    try {
      const response = await fetch('/api/auth/session', { cache: 'no-store', credentials: 'same-origin' });
      const session = response.ok ? await response.json() as SiteSession | null : null;
      setData(session);
      setStatus(session?.user?.id ? 'authenticated' : 'unauthenticated');
      return session;
    } catch {
      setData(null);
      setStatus('unauthenticated');
      return null;
    }
  }, []);
  useEffect(() => { void update(); }, [update]);
  // A committed profile update should not remount the active page or discard a draft.
  const syncProfile = useCallback((id: string, changes: DisplayProfile) => {
    setData(current => {
      if (!current || current.user.id !== id) return current;
      const user = { ...current.user };
      if (changes.name !== undefined) user.name = changes.name;
      if (changes.title !== undefined) user.title = changes.title;
      if (changes.image !== undefined) user.image = changes.image;
      if (changes.email !== undefined) user.email = changes.email;
      return { ...current, user };
    });
  }, []);
  const value = useMemo(() => ({ data, status, update, syncProfile }), [data, status, update, syncProfile]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const context = useContext(SessionContext);
  if (!context) throw new Error('useSession must be used inside SessionProvider.');
  return context;
}
