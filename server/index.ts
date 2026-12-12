import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve, extname } from 'node:path';
import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { z } from 'zod';
import { db, getSetting, setSetting } from './db.ts';
import {
  audit, checkPassword, endSession, isConfigured, isHttps, loginThrottled, newApiKey, noteFail,
  requireAuth, resolveAuth, sessionOnly, setPassword, startSession, type Auth,
} from './auth.ts';
import { vaultReminders, vaultRoutes } from './vault.ts';
import { socialIssues, socialPublicRoutes, socialRoutes, startSocialScheduler } from './social.ts';
import { mailRoutes } from './mail.ts';
import { businessRoutes } from './business.ts';
import { assistantRoutes } from './assistant.ts';
import { leadRoutes, startLeadScheduler } from './leads.ts';
import { backupRoutes, startBackupScheduler } from './backup.ts';
import { quoteRoutes } from './quotes.ts';
import { draftRoutes } from './draft.ts';
import { jobRoutes, jobRules } from './jobs.ts';
import { calendarRoutes, startCalendarScheduler } from './calendar.ts';
import { isRemote, phoneRoutes, remoteGate } from './phone.ts';
import { siteIssues, startWatchScheduler, watchRoutes } from './watch.ts';
import { twoFactorEnabled, twoFactorRoutes, verifySecondFactor } from './twofactor.ts';
import { timingSafeEqual } from 'node:crypto';
import { hostingIssues, hostingRoutes, pendingDeploys, startScheduler } from './hosting.ts';

const app = new Hono<{ Variables: { auth: Auth } }>();
app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff'); c.header('X-Frame-Options', 'DENY'); c.header('Referrer-Policy', 'no-referrer');
  c.header('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  if (isHttps(c)) c.header('Strict-Transport-Security', 'max-age=31536000');
  if (c.req.path.startsWith('/api/')) c.header('Cache-Control', 'no-store');
});
const now = () => new Date().toISOString();
const today = () => new Date().toLocaleDateString('en-CA');
const date = z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]);
const CURRENCIES = ['INR', 'USD'] as const;
const currency = z.enum(CURRENCIES);
const PRIORITIES = ['Low', 'Medium', 'High'] as const;
const COMM_KINDS = ['Call', 'Email', 'WhatsApp', 'Meeting'] as const;
const INV_STATUSES = ['Draft', 'Sent', 'Paid'] as const;

type Row = Record<string, any>;
const q = (sql: string, ...p: any[]) => db.prepare(sql).all(...p) as Row[];
const one = (sql: string, ...p: any[]) => db.prepare(sql).get(...p) as Row | undefined;
const run = (sql: string, ...p: any[]) => db.prepare(sql).run(...p);

const toType = (r: Row) => ({ id: r.id, name: r.name, position: r.position, stages: JSON.parse(r.stages),
  fields: JSON.parse(r.fields), invoiceable: !!r.invoiceable });
const toItem = (r: Row) => ({ id: r.id, typeId: r.type_id, name: r.name, link: r.link, status: r.status, client: r.client,
  priority: r.priority, tags: JSON.parse(r.tags), notes: r.notes, custom: JSON.parse(r.custom),
  nextFollowUp: r.next_follow_up, createdAt: r.created_at, updatedAt: r.updated_at });
const toInvoice = (r: Row) => ({ id: r.id, itemId: r.item_id, number: r.number, issueDate: r.issue_date, dueDate: r.due_date,
  status: r.status, currency: r.currency, notes: r.notes, lines: JSON.parse(r.lines), createdAt: r.created_at });
const toComm = (r: Row) => ({ id: r.id, kind: r.kind, date: r.date, text: r.text });
const invoiceTotal = (lines: { qty: number; rate: number }[]) => lines.reduce((s, l) => s + l.qty * l.rate, 0);

const bad = (c: any, msg: string, code = 400) => c.json({ error: msg }, code);
const parse = async <T extends z.ZodTypeAny>(c: any, schema: T): Promise<z.infer<T> | Response> => {
  const body = await c.req.json().catch(() => null);
  const r = schema.safeParse(body);
  return r.success ? r.data : bad(c, r.error.issues.map(i => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '));
};

// ---------- auth routes (open) ----------
const api = new Hono<{ Variables: { auth: Auth } }>();
const SETUP_TOKEN = process.env.SETUP_TOKEN ?? '';
api.use('*', remoteGate);
api.get('/auth/status', c => c.json({ configured: isConfigured(), authenticated: !!resolveAuth(c), remote: isRemote(c), setupToken: !isConfigured() && !!SETUP_TOKEN }));
api.post('/auth/setup', async c => {
  if (isConfigured()) return bad(c, 'Already set up', 409);
  const b = await parse(c, z.object({ password: z.string().min(10).max(200), setupToken: z.string().max(200).optional() }));
  if (b instanceof Response) return b;
  // An online server must not let a stranger claim first-run setup: it needs the SETUP_TOKEN set at deploy time.
  if (process.env.PUBLIC_URL && !SETUP_TOKEN) return bad(c, 'Setup is locked. Set SETUP_TOKEN on the server first.', 403);
  if (SETUP_TOKEN) { const a = Buffer.from(b.setupToken ?? ''), w = Buffer.from(SETUP_TOKEN);
    if (a.length !== w.length || !timingSafeEqual(a, w)) { noteFail(c); return bad(c, 'Wrong setup token.', 403); } }
  await setPassword(b.password); startSession(c); audit('you', 'setup');
  return c.json({ ok: true });
});
api.post('/auth/login', async c => {
  if (loginThrottled(c)) return bad(c, 'Too many attempts. Wait a minute and try again.', 429);
  const b = await parse(c, z.object({ password: z.string().max(200), code: z.string().max(20).optional() }));
  if (b instanceof Response) return b;
  if (!(await checkPassword(b.password))) { noteFail(c); audit('unknown', 'login-failed'); return bad(c, 'Wrong password', 401); }
  if (twoFactorEnabled()) {
    if (!b.code) return c.json({ error: 'Enter the 6-digit code from your authenticator app.', needsCode: true }, 401);
    if (!verifySecondFactor(b.code)) { noteFail(c); audit('unknown', 'login-failed', '', 'wrong 2fa code'); return c.json({ error: 'That code is wrong or already used.', needsCode: true }, 401); }
  }
  startSession(c); audit('you', 'login');
  return c.json({ ok: true });
});
api.post('/auth/logout', c => { endSession(c); return c.json({ ok: true }); });

socialPublicRoutes(api);
api.use('*', requireAuth);

// ---------- settings ----------
// The name and small picture shown in the corner.
const profile = () => ({ name: '', photo: '', ...JSON.parse(getSetting('profile') ?? '{}') as { name?: string; photo?: string } });
const withName = () => { const p = profile(); return { ...p, name: p.name || 'Shivam' }; };
api.get('/profile', sessionOnly, c => c.json(withName()));
api.put('/profile', sessionOnly, async c => {
  const b = await parse(c, z.object({ name: z.string().trim().min(1).max(60).optional(),
    photo: z.string().max(300_000).regex(/^$|^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/).optional() }));
  if (b instanceof Response) return b;
  setSetting('profile', JSON.stringify({ ...profile(), ...b }));
  return c.json(withName());
});

api.get('/settings', c => c.json({ currency: getSetting('currency') ?? 'INR', today: today() }));
api.patch('/settings', sessionOnly, async c => {
  const b = await parse(c, z.object({ currency: currency.optional() }));
  if (b instanceof Response) return b;
  if (b.currency) setSetting('currency', b.currency);
  audit(c.get('auth').actor, 'settings.update', '', JSON.stringify(b));
  return c.json({ currency: getSetting('currency') });
});
api.post('/auth/password', sessionOnly, async c => {
  const b = await parse(c, z.object({ current: z.string(), next: z.string().min(10).max(200) }));
  if (b instanceof Response) return b;
  if (!(await checkPassword(b.current))) return bad(c, 'Current password is wrong', 401);
  await setPassword(b.next); run('DELETE FROM sessions'); startSession(c); audit('you', 'password.change');
  return c.json({ ok: true });
});

// ---------- types ----------
const fieldDef = z.object({ key: z.string().min(1).max(40).regex(/^[a-z0-9_]+$/), label: z.string().min(1).max(60),
  kind: z.enum(['text', 'number', 'date', 'url']) });
const typeInput = z.object({ name: z.string().trim().min(1).max(60),
  stages: z.array(z.string().trim().min(1).max(40)).min(1).max(12).refine(s => new Set(s).size === s.length, 'Stages must be unique'),
  fields: z.array(fieldDef).max(30).default([]), invoiceable: z.boolean().default(true) });
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || randomUUID().slice(0, 8);

api.get('/types', c => c.json(q('SELECT * FROM types ORDER BY position, name').map(toType)));
api.post('/types', async c => {
  const b = await parse(c, typeInput); if (b instanceof Response) return b;
  let id = slug(b.name); if (one('SELECT 1 x FROM types WHERE id=?', id)) id += '-' + randomUUID().slice(0, 4);
  if (one('SELECT 1 x FROM types WHERE name=?', b.name)) return bad(c, 'A type with this name exists', 409);
  const pos = (one('SELECT COALESCE(MAX(position),-1)+1 p FROM types')!).p;
  run('INSERT INTO types(id,name,position,stages,fields,invoiceable) VALUES(?,?,?,?,?,?)', id, b.name, pos,
    JSON.stringify(b.stages), JSON.stringify(b.fields), b.invoiceable ? 1 : 0);
  audit(c.get('auth').actor, 'type.create', id);
  return c.json(toType(one('SELECT * FROM types WHERE id=?', id)!), 201);
});
api.put('/types/:id', async c => {
  const t = one('SELECT * FROM types WHERE id=?', c.req.param('id')); if (!t) return bad(c, 'Type not found', 404);
  const b = await parse(c, typeInput); if (b instanceof Response) return b;
  const dupe = one('SELECT 1 x FROM types WHERE name=? AND id<>?', b.name, t.id);
  if (dupe) return bad(c, 'A type with this name exists', 409);
  const orphan = q('SELECT status, COUNT(*) n FROM items WHERE type_id=? GROUP BY status', t.id).find(r => !b.stages.includes(r.status));
  if (orphan) return bad(c, `${orphan.n} item(s) are in “${orphan.status}”. Move them first, then remove the stage.`, 409);
  run('UPDATE types SET name=?,stages=?,fields=?,invoiceable=? WHERE id=?', b.name, JSON.stringify(b.stages), JSON.stringify(b.fields), b.invoiceable ? 1 : 0, t.id);
  audit(c.get('auth').actor, 'type.update', t.id);
  return c.json(toType(one('SELECT * FROM types WHERE id=?', t.id)!));
});
api.delete('/types/:id', async c => {
  const id = c.req.param('id'); const n = one('SELECT COUNT(*) n FROM items WHERE type_id=?', id)!.n;
  if (n) return bad(c, `${n} item(s) use this type. Delete or move them first.`, 409);
  run('DELETE FROM types WHERE id=?', id); audit(c.get('auth').actor, 'type.delete', id);
  return c.json({ ok: true });
});

// ---------- items ----------
const itemBase = z.object({
  typeId: z.string(), name: z.string().trim().min(1).max(200), link: z.union([z.literal(''), z.string().url().max(2000)]),
  status: z.string(), client: z.string().trim().max(200), priority: z.enum(PRIORITIES),
  tags: z.array(z.string().trim().min(1).max(40)).max(30), notes: z.string().max(20000),
  custom: z.record(z.string().max(60), z.string().max(2000)), nextFollowUp: date,
});
const itemCreate = itemBase.partial({ link: true, status: true, client: true, priority: true, tags: true, notes: true, custom: true, nextFollowUp: true });
const itemPatch = itemBase.partial();
const getType = (id: string) => one('SELECT * FROM types WHERE id=?', id);

api.get('/items', c => {
  const where: string[] = [], p: any[] = [];
  const f = c.req.query();
  if (f.type) { where.push('type_id=?'); p.push(f.type); }
  if (f.status) { where.push('status=?'); p.push(f.status); }
  if (f.q) { where.push('(name LIKE ? OR client LIKE ? OR tags LIKE ?)'); const l = `%${f.q}%`; p.push(l, l, l); }
  return c.json(q(`SELECT * FROM items ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY updated_at DESC`, ...p).map(toItem));
});
api.post('/items', async c => {
  const b = await parse(c, itemCreate); if (b instanceof Response) return b;
  const t = getType(b.typeId); if (!t) return bad(c, 'Unknown type');
  const stages: string[] = JSON.parse(t.stages);
  const status = b.status ?? stages[0]; if (!stages.includes(status)) return bad(c, `“${status}” is not a stage of ${t.name}`);
  const id = randomUUID(), ts = now();
  run(`INSERT INTO items(id,type_id,name,link,status,client,priority,tags,notes,custom,next_follow_up,created_at,updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, b.typeId, b.name, b.link ?? '', status, b.client ?? '', b.priority ?? 'Medium',
    JSON.stringify([...new Set(b.tags ?? [])]), b.notes ?? '', JSON.stringify(b.custom ?? {}), b.nextFollowUp ?? '', ts, ts);
  if (b.typeId === 'job') jobRules(id, !!b.nextFollowUp);
  audit(c.get('auth').actor, 'item.create', id, b.name);
  return c.json(toItem(one('SELECT * FROM items WHERE id=?', id)!), 201);
});
const loadItem = (id: string) => one('SELECT * FROM items WHERE id=?', id);
api.get('/items/:id', c => {
  const r = loadItem(c.req.param('id')); if (!r) return bad(c, 'Item not found', 404);
  return c.json({ ...toItem(r),
    comms: q('SELECT * FROM comms WHERE item_id=? ORDER BY date DESC, created_at DESC', r.id).map(toComm),
    invoices: q('SELECT * FROM invoices WHERE item_id=? ORDER BY created_at DESC', r.id).map(toInvoice) });
});
api.patch('/items/:id', async c => {
  const r = loadItem(c.req.param('id')); if (!r) return bad(c, 'Item not found', 404);
  const b = await parse(c, itemPatch); if (b instanceof Response) return b;
  const typeId = b.typeId ?? r.type_id, t = getType(typeId); if (!t) return bad(c, 'Unknown type');
  const stages: string[] = JSON.parse(t.stages);
  let status = b.status ?? r.status;
  if (!stages.includes(status)) { if (b.typeId && !b.status) status = stages[0]; else return bad(c, `“${status}” is not a stage of ${t.name}`); }
  const m = { name: b.name ?? r.name, link: b.link ?? r.link, client: b.client ?? r.client, priority: b.priority ?? r.priority,
    tags: JSON.stringify([...new Set(b.tags ?? JSON.parse(r.tags))]), notes: b.notes ?? r.notes,
    custom: JSON.stringify(b.custom ?? JSON.parse(r.custom)), fu: b.nextFollowUp ?? r.next_follow_up };
  run(`UPDATE items SET type_id=?,name=?,link=?,status=?,client=?,priority=?,tags=?,notes=?,custom=?,next_follow_up=?,updated_at=? WHERE id=?`,
    typeId, m.name, m.link, status, m.client, m.priority, m.tags, m.notes, m.custom, m.fu, now(), r.id);
  if (typeId === 'job' && status !== r.status) jobRules(r.id, b.nextFollowUp !== undefined && b.nextFollowUp !== r.next_follow_up);
  audit(c.get('auth').actor, 'item.update', r.id, Object.keys(b).join(','));
  return c.json(toItem(loadItem(r.id)!));
});
api.delete('/items/:id', c => {
  const r = loadItem(c.req.param('id')); if (!r) return bad(c, 'Item not found', 404);
  run('DELETE FROM items WHERE id=?', r.id); audit(c.get('auth').actor, 'item.delete', r.id, r.name);
  return c.json({ ok: true });
});

// ---------- comms ----------
api.post('/items/:id/comms', async c => {
  const r = loadItem(c.req.param('id')); if (!r) return bad(c, 'Item not found', 404);
  const b = await parse(c, z.object({ kind: z.enum(COMM_KINDS), date: date.optional(), text: z.string().trim().min(1).max(5000) }));
  if (b instanceof Response) return b;
  run('INSERT INTO comms(id,item_id,kind,date,text,created_at) VALUES(?,?,?,?,?,?)', randomUUID(), r.id, b.kind, b.date || today(), b.text, now());
  run('UPDATE items SET updated_at=? WHERE id=?', now(), r.id);
  audit(c.get('auth').actor, 'comm.create', r.id, b.kind);
  return c.json({ ok: true }, 201);
});
api.delete('/items/:id/comms/:cid', c => {
  run('DELETE FROM comms WHERE id=? AND item_id=?', c.req.param('cid'), c.req.param('id'));
  audit(c.get('auth').actor, 'comm.delete', c.req.param('id'));
  return c.json({ ok: true });
});

// ---------- invoices ----------
const invInput = z.object({
  currency: currency, dueDate: date, status: z.enum(INV_STATUSES), notes: z.string().max(2000),
  lines: z.array(z.object({ description: z.string().trim().max(500), qty: z.number().min(0).max(1e6), rate: z.number().min(0).max(1e9) })).min(1).max(100),
});
api.post('/items/:id/invoices', async c => {
  const r = loadItem(c.req.param('id')); if (!r) return bad(c, 'Item not found', 404);
  if (!r.client) return bad(c, 'Add a client to this item before invoicing');
  const b = await parse(c, invInput.partial({ currency: true, dueDate: true, status: true, notes: true })); if (b instanceof Response) return b;
  const n = Number(getSetting('invoice_counter') ?? 0) + 1; setSetting('invoice_counter', String(n));
  const id = randomUUID();
  run('INSERT INTO invoices(id,item_id,number,issue_date,due_date,status,currency,notes,lines,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
    id, r.id, 'INV-' + String(n).padStart(4, '0'), today(), b.dueDate ?? '', b.status ?? 'Draft', b.currency ?? getSetting('currency'), b.notes ?? '', JSON.stringify(b.lines), now());
  if (b.status === 'Paid') run('UPDATE invoices SET paid_at=? WHERE id=?', today(), id);
  audit(c.get('auth').actor, 'invoice.create', r.id);
  return c.json(toInvoice(one('SELECT * FROM invoices WHERE id=?', id)!), 201);
});
api.put('/invoices/:id', async c => {
  const inv = one('SELECT * FROM invoices WHERE id=?', c.req.param('id')); if (!inv) return bad(c, 'Invoice not found', 404);
  const b = await parse(c, invInput); if (b instanceof Response) return b;
  run('UPDATE invoices SET currency=?,due_date=?,status=?,notes=?,lines=? WHERE id=?', b.currency, b.dueDate, b.status, b.notes, JSON.stringify(b.lines), inv.id);
  run('UPDATE invoices SET paid_at=? WHERE id=?', b.status === 'Paid' ? inv.paid_at || today() : '', inv.id);
  audit(c.get('auth').actor, 'invoice.update', inv.number);
  return c.json(toInvoice(one('SELECT * FROM invoices WHERE id=?', inv.id)!));
});
api.delete('/invoices/:id', c => {
  run('DELETE FROM invoices WHERE id=?', c.req.param('id')); audit(c.get('auth').actor, 'invoice.delete', c.req.param('id'));
  return c.json({ ok: true });
});
api.get('/invoices/:id', c => {
  const inv = one('SELECT * FROM invoices WHERE id=?', c.req.param('id')); if (!inv) return bad(c, 'Invoice not found', 404);
  const item = loadItem(inv.item_id)!;
  return c.json({ ...toInvoice(inv), client: item.client, itemName: item.name });
});

// ---------- dashboard ----------
api.get('/dashboard', c => {
  const isYou = c.get('auth').actor === 'you';
  const t = today(), weekEnd = new Date(Date.now() + 7 * 864e5).toLocaleDateString('en-CA');
  const types = Object.fromEntries(q('SELECT id,name FROM types').map(r => [r.id, r.name]));
  const items = q('SELECT * FROM items').map(toItem);
  const invs = q("SELECT i.*, it.name item_name, it.client FROM invoices i JOIN items it ON it.id=i.item_id WHERE i.status<>'Paid'");
  type Ev = { kind: 'follow-up' | 'invoice' | 'reminder'; link?: string; date: string; title: string; subtitle: string; itemId: string; overdue: boolean };
  const events: Ev[] = [
    ...items.filter(i => i.nextFollowUp).map(i => ({ kind: 'follow-up' as const, date: i.nextFollowUp, title: i.name,
      subtitle: [types[i.typeId], i.client].filter(Boolean).join(' · '), itemId: i.id, overdue: i.nextFollowUp < t })),
    ...invs.filter(i => i.due_date).map(i => ({ kind: 'invoice' as const, date: i.due_date, title: `${i.number} · ${i.client}`,
      subtitle: `${i.currency} ${invoiceTotal(JSON.parse(i.lines)).toLocaleString('en-IN')} unpaid`, itemId: i.item_id, overdue: i.due_date < t })),
    ...(isYou && !isRemote(c) ? vaultReminders().map(r => ({ kind: 'reminder' as const, date: r.date, title: r.label, subtitle: 'Finance vault', itemId: '', link: '/vault', overdue: r.date < t })) : []),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const needs = events.filter(e => e.date <= t), week = events.filter(e => e.date > t && e.date <= weekEnd);
  const outstanding: Record<string, number> = {};
  for (const i of invs) outstanding[i.currency] = (outstanding[i.currency] ?? 0) + invoiceTotal(JSON.parse(i.lines));
  const byType = q('SELECT id,name,stages FROM types ORDER BY position').map(ty => ({ typeId: ty.id, name: ty.name,
    stages: JSON.parse(ty.stages).map((s: string) => ({ stage: s, count: items.filter(i => i.typeId === ty.id && i.status === s).length })) }));
  const attention = items.filter(i => i.status === 'Attention').map(i => ({ id: i.id, name: i.name, type: types[i.typeId] }));
  return c.json({ today: t, needs, week, outstanding, byType, attention, hosting: [...hostingIssues(), ...socialIssues(), ...(isYou ? siteIssues() : [])], approvals: pendingDeploys(), totalItems: items.length });
});

// ---------- access keys + audit (session only) ----------
api.get('/keys', sessionOnly, c => c.json(q('SELECT id,name,prefix,scope,created_at,last_used_at,revoked FROM api_keys ORDER BY created_at DESC')
  .map(r => ({ id: r.id, name: r.name, prefix: r.prefix, scope: r.scope, createdAt: r.created_at, lastUsedAt: r.last_used_at, revoked: !!r.revoked }))));
api.post('/keys', sessionOnly, async c => {
  const b = await parse(c, z.object({ name: z.string().trim().min(1).max(60), scope: z.enum(['read', 'write']) }));
  if (b instanceof Response) return b;
  const k = newApiKey(), id = randomUUID();
  run('INSERT INTO api_keys(id,name,hash,prefix,scope,created_at) VALUES(?,?,?,?,?,?)', id, b.name, k.hash, k.prefix, b.scope, now());
  audit('you', 'key.create', id, `${b.name} (${b.scope})`);
  return c.json({ id, key: k.raw }, 201); // shown once
});
api.delete('/keys/:id', sessionOnly, c => {
  run('UPDATE api_keys SET revoked=1 WHERE id=?', c.req.param('id')); audit('you', 'key.revoke', c.req.param('id'));
  return c.json({ ok: true });
});
api.get('/audit', sessionOnly, c => c.json(q('SELECT * FROM audit ORDER BY id DESC LIMIT 200')));

twoFactorRoutes(api);
hostingRoutes(api);
vaultRoutes(api);
socialRoutes(api);
mailRoutes(api);
businessRoutes(api);
assistantRoutes(api, app);
leadRoutes(api);
backupRoutes(api);
quoteRoutes(api);
watchRoutes(api);
draftRoutes(api);
jobRoutes(api);
calendarRoutes(api);
phoneRoutes(api);
app.route('/api', api);
app.notFound(c => c.req.path.startsWith('/api/') ? c.json({ error: 'Not found' }, 404) : spa(c));
app.onError((e, c) => { console.error(e); return c.json({ error: 'Something went wrong on the server' }, 500); });

// ---------- static UI (after `npm run build`) ----------
const dist = resolve('dist');
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.ico': 'image/x-icon' };
function spa(c: any) {
  const p = c.req.path === '/' ? '/index.html' : c.req.path;
  let file = resolve(dist + p);
  if (!file.startsWith(dist) || !existsSync(file)) file = resolve(dist, 'index.html');
  if (!existsSync(file)) return c.text('UI not built. Run: npm run build (or npm run dev)', 404);
  return c.body(readFileSync(file), 200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
    'Cache-Control': file.includes('assets') ? 'public, max-age=31536000, immutable' : 'no-cache' });
}

const port = Number(process.env.PORT ?? 3100);
startScheduler();
startSocialScheduler();
startLeadScheduler();
startBackupScheduler();
startWatchScheduler(); startCalendarScheduler();
// Local runs bind to this computer only. In a container set HOST=0.0.0.0 (the host's proxy is then the only way in).
const hostname = process.env.HOST ?? '127.0.0.1';
serve({ fetch: app.fetch, port, hostname }, () => console.log(`Shivam-CRM running at ${process.env.PUBLIC_URL ?? `http://localhost:${port}`}`));
