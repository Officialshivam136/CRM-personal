// Follow-up dates as events in a Google Calendar the CRM creates for itself. One way: CRM → calendar.
// Only the item's name is sent, never phone numbers, email addresses or notes.
import type { Hono } from 'hono';
import { db, getSetting, setSetting } from './db.ts';
import { decrypt, encrypt } from './secret.ts';
import { audit, sessionOnly, type Auth } from './auth.ts';
import { appFor, form, googleAuthUrl, http, URLS, type Tokens } from './social.ts';

type Row = Record<string, any>;
const API = process.env.CALENDAR_API ?? 'https://www.googleapis.com/calendar/v3';
const SCOPE = 'https://www.googleapis.com/auth/calendar.app.created';
const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

db.exec('CREATE TABLE IF NOT EXISTS cal_events (item_id TEXT PRIMARY KEY, event_id TEXT NOT NULL, sig TEXT NOT NULL)');

const tokens = () => { const v = getSetting('calendar_token'); return v ? JSON.parse(decrypt(v)) as Tokens : null; };
const saveTokens = (t: Tokens) => setSetting('calendar_token', encrypt(JSON.stringify(t)));
async function access(): Promise<string> {
  const t = tokens(); if (!t) throw new Error('Connect Google Calendar first.');
  if (t.expiresAt && t.expiresAt > Date.now() + 60_000) return t.access;
  const app = appFor('google'); if (!app || !t.refresh) throw new Error('Reconnect Google Calendar.');
  const r = await http(URLS.googleToken, form({ client_id: app.clientId, client_secret: app.secret, refresh_token: t.refresh, grant_type: 'refresh_token' }))
    .catch(e => { throw (e as any).code === 'invalid_grant' ? new Error('Google Calendar access expired. Reconnect.') : e; });
  saveTokens({ access: r.access_token, refresh: r.refresh_token ?? t.refresh, expiresAt: Date.now() + (r.expires_in ?? 3600) * 1000 });
  return r.access_token;
}

const gone = (e: unknown) => [404, 410].includes((e as any).status);
const json = { 'Content-Type': 'application/json' };
const event = (name: string, date: string) => ({
  summary: `Follow up: ${name}`, status: 'confirmed',
  start: { dateTime: `${date}T10:00:00`, timeZone: ZONE }, end: { dateTime: `${date}T10:30:00`, timeZone: ZONE },
  reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 0 }] },
});

// The calendar is created once and reused; if it was deleted in Google, a new one is made and refilled.
async function calendar(token: string) {
  const id = getSetting('calendar_id');
  if (id) {
    try { await http(`${API}/calendars/${encodeURIComponent(id)}`, { token }); return id; } catch (e) { if (!gone(e)) throw e; }
  }
  const made = await http(`${API}/calendars`, { method: 'POST', token, headers: json, body: JSON.stringify({ summary: 'Shivam-CRM', timeZone: ZONE }) });
  db.exec('DELETE FROM cal_events'); setSetting('calendar_id', made.id);
  return made.id as string;
}

let running: Promise<void> | null = null;
async function push() {
  const token = await access(), cal = await calendar(token), base = `${API}/calendars/${encodeURIComponent(cal)}/events`;
  const want = new Map((db.prepare("SELECT id,name,next_follow_up d FROM items WHERE next_follow_up<>''").all() as Row[]).map(r => [r.id as string, r]));
  const have = new Map((db.prepare('SELECT * FROM cal_events').all() as Row[]).map(r => [r.item_id as string, r]));
  for (const [itemId, e] of have) {
    if (want.has(itemId)) continue;
    try { await http(`${base}/${e.event_id}`, { method: 'DELETE', token }); } catch (x) { if (!gone(x)) throw x; }
    db.prepare('DELETE FROM cal_events WHERE item_id=?').run(itemId);
  }
  for (const [itemId, r] of want) {
    const old = have.get(itemId), sig = `${r.d}|${r.name}`;
    if (old?.sig === sig) continue;
    const body = JSON.stringify(event(r.name, r.d));
    let id = '';
    if (old) { try { id = (await http(`${base}/${old.event_id}`, { method: 'PATCH', token, headers: json, body })).id; } catch (x) { if (!gone(x)) throw x; } }
    id ||= (await http(base, { method: 'POST', token, headers: json, body })).id;
    db.prepare('INSERT INTO cal_events(item_id,event_id,sig) VALUES(?,?,?) ON CONFLICT(item_id) DO UPDATE SET event_id=excluded.event_id,sig=excluded.sig').run(itemId, id, sig);
  }
}
// One at a time, so two runs can't create the same event twice.
function sync() {
  return running ??= push()
    .then(() => { setSetting('calendar_status', JSON.stringify({ at: new Date().toISOString(), error: '' })); })
    .catch(e => { setSetting('calendar_status', JSON.stringify({ at: new Date().toISOString(), error: (e as Error).message.slice(0, 300) })); })
    .finally(() => { running = null; });
}

export function startCalendarScheduler() {
  const tick = () => { if (tokens()) void sync(); };
  setTimeout(tick, 15_000).unref(); setInterval(tick, 5 * 60_000).unref();
}

export function calendarRoutes(api: Hono<{ Variables: { auth: Auth } }>) {
  const state = () => ({ connected: !!tokens(), googleReady: !!appFor('google'), events: (db.prepare('SELECT COUNT(*) n FROM cal_events').get() as Row).n as number,
    ...{ at: '', error: '' }, ...JSON.parse(getSetting('calendar_status') ?? '{}') });
  api.get('/calendar', sessionOnly, c => c.json(state()));
  api.post('/calendar/connect', sessionOnly, c => {
    const url = googleAuthUrl(c, [SCOPE], '/settings', async t => { saveTokens(t); audit('you', 'calendar.connect'); void sync(); });
    return url ? c.json({ url }) : c.json({ error: 'Add your Google app’s client ID and secret under Social first.' }, 400);
  });
  api.post('/calendar/sync', sessionOnly, async c => { await sync(); return c.json(state()); });
  // Events already in the calendar stay there; the list of them is kept so reconnecting doesn't duplicate them.
  api.delete('/calendar', sessionOnly, c => {
    db.prepare("DELETE FROM settings WHERE key IN ('calendar_token','calendar_status')").run();
    audit('you', 'calendar.disconnect'); return c.json({ ok: true });
  });
}
