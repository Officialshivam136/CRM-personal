// Read-only Gmail: the mail Gmail marks important, and LinkedIn's notification emails.
// LinkedIn has no API for a person's own notifications, so their emails are the source.
// Messages are never written to disk: only the Google tokens are stored (encrypted), and
// headers are held in memory for a few minutes. Signed-in browser only, never an access key.
import { randomUUID } from 'node:crypto';
import type { Hono } from 'hono';
import { db } from './db.ts';
import { decrypt, encrypt } from './secret.ts';
import { audit, sessionOnly, type Auth } from './auth.ts';
import { appFor, http, form, googleAuthUrl, redirectUriFor, URLS, type Tokens } from './social.ts';

type Row = Record<string, any>;
const GMAIL = process.env.GMAIL_API ?? 'https://gmail.googleapis.com/gmail/v1';
const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const TTL = 5 * 60_000;

db.exec(`CREATE TABLE IF NOT EXISTS mail_accounts (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, token_enc TEXT NOT NULL,
  connected_at TEXT NOT NULL, last_sync_at TEXT, last_error TEXT NOT NULL DEFAULT ''
);`);

export type AppHint = '' | 'Offer' | 'Interview' | 'Rejected' | 'Applied';
export type Mail = { id: string; account: string; from: string; fromEmail: string; subject: string; snippet: string; date: number; unread: boolean; url: string; hint?: AppHint };
type Box = { important: Mail[]; linkedin: Mail[]; instagram: Mail[]; applications: Mail[] };
const cache = new Map<string, { at: number; box: Box }>();

const QUERIES: Record<keyof Box, string> = {
  important: '(is:important OR is:starred) newer_than:14d -from:linkedin.com -from:instagram.com -in:spam -in:trash',
  linkedin: 'from:linkedin.com newer_than:14d -in:spam -in:trash',
  instagram: '(from:mail.instagram.com OR from:instagram.com) newer_than:14d -in:spam -in:trash',
  applications: '(application OR applied OR interview OR recruiter OR "hiring team" OR "job offer" OR shortlisted OR "application status" OR "thank you for applying" OR from:greenhouse.io OR from:lever.co OR from:ashbyhq.com OR from:workday.com OR from:myworkday.com OR from:smartrecruiters.com OR from:naukri.com OR from:indeed.com OR from:wellfound.com OR from:internshala.com) newer_than:30d -in:spam -in:trash',
};

export function classifyAppMail(subject: string, snippet: string): AppHint {
  const s = `${subject} ${snippet}`.toLowerCase();
  if (/\b(offer letter|job offer|pleased to offer|extending an offer|offer of employment)\b/.test(s)) return 'Offer';
  if (/\b(interview|schedule a call|technical round|phone screen|coding assessment|video call|meet with our team|next round)\b/.test(s)) return 'Interview';
  if (/\b(not moving forward|unfortunately|regret to inform|decided not to proceed|other candidates|position has been filled|rejected)\b/.test(s)) return 'Rejected';
  if (/\b(thank you for applying|thanks for applying|application received|received your application|submitted your application|we have received)\b/.test(s)) return 'Applied';
  return '';
}

async function accessToken(a: Row): Promise<string> {
  const t = JSON.parse(decrypt(a.token_enc)) as Tokens;
  if (t.expiresAt && t.expiresAt > Date.now() + 60_000) return t.access;
  const app = appFor('google'); if (!app) throw new Error('Google app credentials are missing');
  if (!t.refresh) throw new Error('Gmail access expired. Reconnect.');
  try {
    const r = await http(URLS.googleToken, form({ client_id: app.clientId, client_secret: app.secret, refresh_token: t.refresh, grant_type: 'refresh_token' }));
    const next: Tokens = { access: r.access_token, refresh: r.refresh_token ?? t.refresh, expiresAt: Date.now() + (r.expires_in ?? 3600) * 1000 };
    db.prepare('UPDATE mail_accounts SET token_enc=? WHERE id=?').run(encrypt(JSON.stringify(next)), a.id);
    return next.access;
  } catch (e) {
    if ((e as any).code === 'invalid_grant') throw new Error('Gmail access was revoked or expired. Reconnect.');
    throw e;
  }
}

// Gmail snippets arrive HTML-escaped.
const unescape = (s: string) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

async function fetchList(token: string, email: string, q: string, withHint = false): Promise<Mail[]> {
  const list = await http(`${GMAIL}/users/me/messages?${new URLSearchParams({ q, maxResults: '25' })}`, { token });
  const ids: string[] = (list.messages ?? []).map((m: any) => m.id);
  const out: Mail[] = [];
  for (let i = 0; i < ids.length; i += 8) {
    out.push(...await Promise.all(ids.slice(i, i + 8).map(async id => {
      const m = await http(`${GMAIL}/users/me/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`, { token });
      const head = (name: string) => String(m.payload?.headers?.find((h: any) => h.name.toLowerCase() === name)?.value ?? '');
      const rawFrom = head('from');
      const fromEmail = rawFrom.match(/<([^>]+)>/)?.[1]?.trim().toLowerCase() ?? (rawFrom.includes('@') ? rawFrom.trim().toLowerCase() : '');
      const subject = head('subject') || '(no subject)';
      const snippet = unescape(String(m.snippet ?? ''));
      const hint = withHint ? classifyAppMail(subject, snippet) : undefined;
      return { id, account: email, from: rawFrom.replace(/\s*<[^>]*>$/, '').replace(/^"|"$/g, '') || rawFrom, fromEmail, subject,
        snippet, date: Number(m.internalDate ?? 0), unread: (m.labelIds ?? []).includes('UNREAD'),
        url: `https://mail.google.com/mail/u/?authuser=${encodeURIComponent(email)}#all/${encodeURIComponent(m.threadId ?? id)}`,
        ...(withHint ? { hint } : {}) };
    })));
  }
  return out;
}

async function boxFor(a: Row, fresh: boolean): Promise<Box> {
  const hit = cache.get(a.id);
  if (!fresh && hit && Date.now() - hit.at < TTL) return hit.box;
  try {
    const token = await accessToken(a);
    const box = {
      important: await fetchList(token, a.email, QUERIES.important),
      linkedin: await fetchList(token, a.email, QUERIES.linkedin),
      instagram: await fetchList(token, a.email, QUERIES.instagram),
      applications: await fetchList(token, a.email, QUERIES.applications, true),
    };
    cache.set(a.id, { at: Date.now(), box });
    db.prepare("UPDATE mail_accounts SET last_sync_at=?, last_error='' WHERE id=?").run(new Date().toISOString(), a.id);
    return box;
  } catch (e) {
    db.prepare('UPDATE mail_accounts SET last_error=? WHERE id=?').run((e as Error).message.slice(0, 300), a.id);
    return hit?.box ?? { important: [], linkedin: [], instagram: [], applications: [] };
  }
}

export async function getMailSnapshot(fresh = false) {
  const rows = db.prepare('SELECT * FROM mail_accounts ORDER BY connected_at').all() as Row[];
  const boxes = await Promise.all(rows.map(a => boxFor(a, fresh)));
  const merge = (k: keyof Box) => boxes.flatMap(b => b[k]).sort((a, b) => b.date - a.date);
  const accounts = (db.prepare('SELECT id,email,last_sync_at,last_error FROM mail_accounts ORDER BY connected_at').all() as Row[])
    .map(r => ({ id: r.id, email: r.email, lastSyncAt: r.last_sync_at, lastError: r.last_error }));
  return { accounts, important: merge('important'), linkedin: merge('linkedin'), instagram: merge('instagram'), applications: merge('applications') };
}

export function mailRoutes(api: Hono<{ Variables: { auth: Auth } }>) {
  api.get('/mail', sessionOnly, async c => {
    const fresh = c.req.query('fresh') === '1';
    const snap = await getMailSnapshot(fresh);
    return c.json({ configured: !!appFor('google'), redirectUri: redirectUriFor(c), ...snap });
  });

  api.post('/mail/connect', sessionOnly, c => {
    const url = googleAuthUrl(c, [SCOPE], '/mail', async tokens => {
      const me = await http(`${GMAIL}/users/me/profile`, { token: tokens.access });
      const email = String(me.emailAddress);
      db.prepare(`INSERT INTO mail_accounts(id,email,token_enc,connected_at) VALUES(?,?,?,?)
        ON CONFLICT(email) DO UPDATE SET token_enc=excluded.token_enc, last_error=''`)
        .run(randomUUID(), email, encrypt(JSON.stringify(tokens)), new Date().toISOString());
      cache.clear();
      audit('you', 'mail.connect', email);
    });
    return url ? c.json({ url }) : c.json({ error: 'Add your Google app credentials on the Social page first' }, 400);
  });

  api.delete('/mail/accounts/:id', sessionOnly, c => {
    const id = c.req.param('id');
    db.prepare('DELETE FROM mail_accounts WHERE id=?').run(id);
    cache.delete(id); audit('you', 'mail.disconnect', id); return c.json({ ok: true });
  });
}
