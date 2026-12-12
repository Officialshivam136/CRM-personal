import { createHash, randomBytes, scrypt as _scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { db, getSetting, setSetting } from './db.ts';

const scrypt = promisify(_scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const COOKIE = 'scrm_session';
const SESSION_MS = 1000 * 60 * 60 * 24 * 14;

export type Scope = 'full' | 'read' | 'write' | 'deploy';
export type Auth = { actor: string; scope: Scope };

export const isConfigured = () => !!getSetting('pw_hash');

export async function setPassword(pw: string) {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 64);
  setSetting('pw_hash', `${salt.toString('hex')}:${key.toString('hex')}`);
}
export async function checkPassword(pw: string): Promise<boolean> {
  const stored = getSetting('pw_hash');
  if (!stored) return false;
  const [s, k] = stored.split(':');
  const key = await scrypt(pw, Buffer.from(s, 'hex'), 64);
  const want = Buffer.from(k, 'hex');
  return key.length === want.length && timingSafeEqual(key, want);
}

export function startSession(c: Context) {
  const token = randomBytes(32).toString('hex');
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  db.prepare('INSERT INTO sessions(token_hash,expires_at) VALUES(?,?)').run(sha(token), Date.now() + SESSION_MS);
  setCookie(c, COOKIE, token, { httpOnly: true, sameSite: 'Strict', path: '/', maxAge: SESSION_MS / 1000, secure: isHttps(c) });
}
export function endSession(c: Context) {
  const t = getCookie(c, COOKIE);
  if (t) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(t));
  deleteCookie(c, COOKIE, { path: '/' });
}

export function resolveAuth(c: Context): Auth | null {
  const bearer = c.req.header('authorization')?.match(/^Bearer (scrm_[\w-]+)$/)?.[1];
  if (bearer) {
    const row = db.prepare('SELECT id,name,scope FROM api_keys WHERE hash=? AND revoked=0').get(sha(bearer)) as
      | { id: string; name: string; scope: Scope } | undefined;
    if (!row) return null;
    db.prepare('UPDATE api_keys SET last_used_at=? WHERE id=?').run(new Date().toISOString(), row.id);
    return { actor: `key:${row.name}`, scope: row.scope };
  }
  const t = getCookie(c, COOKIE);
  if (!t) return null;
  const row = db.prepare('SELECT expires_at FROM sessions WHERE token_hash=?').get(sha(t)) as { expires_at: number } | undefined;
  return row && row.expires_at > Date.now() ? { actor: 'you', scope: 'full' } : null;
}

// Every /api route below this middleware needs a valid session or API key.
export const requireAuth: MiddlewareHandler = async (c, next) => {
  const a = resolveAuth(c);
  if (!a) return c.json({ error: 'Not signed in' }, 401);
  const mutating = !['GET', 'HEAD'].includes(c.req.method);
  if (mutating && a.actor === 'you') {
    const origin = c.req.header('origin');
    // Behind a private-network proxy the address the browser used may arrive as x-forwarded-host.
    if (origin && ![c.req.header('host'), c.req.header('x-forwarded-host')].includes(new URL(origin).host)) return c.json({ error: 'Bad origin' }, 403);
  }
  if (mutating && a.scope === 'read') return c.json({ error: 'This key is read-only' }, 403);
  c.set('auth', a);
  await next();
};
export const sessionOnly: MiddlewareHandler = async (c, next) => {
  if ((c.get('auth') as Auth).scope !== 'full') return c.json({ error: 'Only you can do this from the app' }, 403);
  await next();
};

export const audit = (actor: string, action: string, target = '', detail = '') =>
  db.prepare('INSERT INTO audit(at,actor,action,target,detail) VALUES(?,?,?,?,?)')
    .run(new Date().toISOString(), actor, action, target, detail.slice(0, 500));

export const newApiKey = () => {
  const raw = 'scrm_' + randomBytes(24).toString('base64url');
  return { raw, hash: sha(raw), prefix: raw.slice(0, 9) };
};

// Behind Fly's proxy the real visitor address and scheme arrive in headers (only the proxy can reach the app).
export const clientIp = (c: Context) => c.req.header('fly-client-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0].trim() ?? 'local';
export const isHttps = (c: Context) => c.req.header('x-forwarded-proto') === 'https' || (process.env.PUBLIC_URL ?? '').startsWith('https://');
export const publicOrigin = (c: Context) => process.env.PUBLIC_URL?.replace(/\/$/, '') ?? `${isHttps(c) ? 'https' : 'http'}://${c.req.header('host')}`;

// Slow down password guessing: 5 failures per minute per visitor, 40 per minute overall.
const fails = new Map<string, number[]>(), all: number[] = [];
const prune = (a: number[]) => { const cutoff = Date.now() - 60_000; while (a.length && a[0] < cutoff) a.shift(); return a; };
export const loginThrottled = (c: Context) => prune(all).length >= 40 || prune(fails.get(clientIp(c)) ?? []).length >= 5;
export const noteFail = (c: Context) => { const k = clientIp(c); const a = fails.get(k) ?? []; a.push(Date.now()); fails.set(k, a); all.push(Date.now());
  if (fails.size > 500) for (const [key, v] of fails) if (!prune(v).length) fails.delete(key); };
