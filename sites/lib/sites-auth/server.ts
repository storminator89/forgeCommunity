import { headers } from 'next/headers';
import { env } from 'cloudflare:workers';

const COOKIE_NAME = 'forgecommunity.session';

type SessionUser = {
  id: string;
  email: string;
  name: string | null;
  image: string | null;
  role: string;
  title: string | null;
};

export type SiteSession = { user: SessionUser; expires: string };
export type Session = SiteSession;

export function readSessionToken(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  for (const item of cookieHeader.split(';')) {
    const separator = item.indexOf('=');
    if (separator < 0 || item.slice(0, separator).trim() !== COOKIE_NAME) continue;
    try { return decodeURIComponent(item.slice(separator + 1).trim()) || null; }
    catch { return null; }
  }
  return null;
}

export function sessionCookie(token: string, requestUrl: string, expires: Date): string {
  const secure = new URL(requestUrl).protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Expires=${expires.toUTCString()}${secure}`;
}

export function clearedSessionCookie(requestUrl: string): string {
  const secure = new URL(requestUrl).protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

/** Validates the app-owned session cookie against the database. */
export async function getServerSession(_options?: unknown): Promise<SiteSession | null> {
  const requestHeaders = await headers();
  const token = readSessionToken(requestHeaders.get('cookie'));
  if (!token) return null;

  // Read the live role and expiration together. Avoid initializing a separate
  // ORM client and loading the user relation for every small polling request.
  if (!env.DB) throw new Error('Cloudflare D1 binding DB is unavailable.');
  const db = env.DB.withSession('first-primary');
  const row = await db.prepare(`SELECT s.expires,u.id,u.email,u.name,u.image,u.role,u.title
    FROM Session s JOIN User u ON u.id=s.userId WHERE s.sessionToken=?1`)
    .bind(token).first<SessionUser & {expires:string|number}>();
  if (!row) return null;
  const {expires:stored,...user} = row;
  const expires = new Date(stored);
  if (!Number.isFinite(expires.getTime()) || expires.getTime() <= Date.now()) {
    await db.prepare('DELETE FROM Session WHERE sessionToken=?1 AND expires IS ?2').bind(token,stored).run().catch(()=>undefined);
    return null;
  }
  return { user, expires: expires.toISOString() };
}
