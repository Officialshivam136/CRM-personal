// Encrypted finance vault.
//  - A random data key (DEK) encrypts every entry (AES-256-GCM, entry id as authenticated data).
//  - The DEK is stored twice, wrapped: once by a key derived from the vault password (scrypt), once by the recovery key.
//  - Unlocked keys live only in server memory, tied to your login session, and expire after 5 idle minutes.
//  - Claude/API keys can never reach any /vault route.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, randomUUID, scrypt as _scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { z } from 'zod';
import { db, getSetting, setSetting } from './db.ts';
import { audit, sessionOnly, type Auth } from './auth.ts';

type Row = Record<string, any>;
const scrypt = promisify(_scrypt) as (pw: string, salt: Buffer, len: number, o: object) => Promise<Buffer>;
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const IDLE_MS = 5 * 60_000;
const now = () => new Date().toISOString();
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

// ---- schema: single source of truth for forms and masking ----
type F = { key: string; label: string; secret?: boolean; mask?: 'last4'; kind?: 'text' | 'number' | 'month' | 'url' };
export const KINDS: Record<string, { label: string; plural: string; fields: F[] }> = {
  login: { label: 'Login', plural: 'Logins', fields: [
    { key: 'url', label: 'Website URL', kind: 'url' },
    { key: 'username', label: 'Username or email' },
    { key: 'password', label: 'Password', secret: true },
    { key: 'totp', label: '2FA / backup code (optional)', secret: true },
    { key: 'category', label: 'Folder / category' },
    { key: 'notes', label: 'Notes' }] },
  card: { label: 'Card', plural: 'Cards', fields: [
    { key: 'bank', label: 'Bank or issuer' }, { key: 'holder', label: 'Name on card' }, { key: 'network', label: 'Network (Visa, RuPay…)' },
    { key: 'number', label: 'Card number', secret: true, mask: 'last4' }, { key: 'expiry', label: 'Expiry (MM/YY)' },
    { key: 'cvv', label: 'CVV (optional)', secret: true }, { key: 'pin', label: 'PIN (optional)', secret: true },
    { key: 'limit', label: 'Credit limit', kind: 'number' }, { key: 'billingDay', label: 'Bill due day of month', kind: 'number' }, { key: 'notes', label: 'Notes' }] },
  bank: { label: 'Bank account', plural: 'Bank accounts', fields: [
    { key: 'bank', label: 'Bank' }, { key: 'holder', label: 'Account holder' }, { key: 'type', label: 'Type (Savings, Current…)' },
    { key: 'accountNumber', label: 'Account number', secret: true, mask: 'last4' }, { key: 'ifsc', label: 'IFSC / SWIFT' }, { key: 'branch', label: 'Branch' },
    { key: 'upi', label: 'UPI ID' }, { key: 'customerId', label: 'Customer ID', secret: true }, { key: 'notes', label: 'Notes' }] },
  subscription: { label: 'Subscription', plural: 'Subscriptions', fields: [
    { key: 'amount', label: 'Amount', kind: 'number' }, { key: 'currency', label: 'Currency (INR or USD)' }, { key: 'cycle', label: 'Billing (monthly or yearly)' },
    { key: 'paidWith', label: 'Paid with' }, { key: 'notes', label: 'Notes' }] },
  note: { label: 'Secure note', plural: 'Secure notes', fields: [{ key: 'body', label: 'Note', secret: true }] },
};
const mask = (v: string, m?: 'last4') => !v ? '' : m === 'last4' ? '•••• ' + v.replace(/\s+/g, '').slice(-4) : '••••••••';

// ---- crypto helpers ----
const seal = (key: Buffer, plain: string, aad = ''): string => {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv); if (aad) c.setAAD(Buffer.from(aad));
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map(b => b.toString('base64')).join('.');
};
const open = (key: Buffer, blob: string, aad = ''): string => {
  const [iv, tag, enc] = blob.split('.').map(s => Buffer.from(s, 'base64'));
  const d = createDecipheriv('aes-256-gcm', key, iv); if (aad) d.setAAD(Buffer.from(aad)); d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
};
const kekFromPassword = (pw: string, salt: Buffer) => scrypt(pw.normalize('NFKC'), salt, 32, SCRYPT);
const B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newRecoveryKey = () => { const b = randomBytes(20); let s = ''; for (const x of b) s += B32[x % 32]; for (let i = 0; i < 8; i++) s += B32[randomBytes(1)[0] % 32]; return s.match(/.{4}/g)!.join('-'); };
const kekFromRecovery = (rk: string) => Buffer.from(hkdfSync('sha256', Buffer.from(rk.replace(/[^A-Z2-9]/gi, '').toUpperCase()), Buffer.alloc(0), 'shivam-crm-vault-recovery', 32));

// ---- unlocked key cache, per login session ----
const unlocked = new Map<string, { dek: Buffer; expires: number }>();
const sid = (c: any) => { const t = getCookie(c, 'scrm_session'); return t ? sha(t) : ''; };
const keyFor = (c: any): Buffer | null => {
  const s = sid(c), u = unlocked.get(s); if (!u) return null;
  if (!db.prepare('SELECT 1 x FROM sessions WHERE token_hash=?').get(s)) { unlocked.delete(s); return null; } // logged out
  if (u.expires < Date.now()) { unlocked.delete(s); return null; }
  u.expires = Date.now() + IDLE_MS; return u.dek;
};
export const lockSession = (tokenHash: string) => unlocked.delete(tokenHash);
const initialized = () => !!getSetting('vault_dek_pw');
const fails: number[] = [];
const throttled = () => { const cut = Date.now() - 60_000; while (fails.length && fails[0] < cut) fails.shift(); return fails.length >= 5; };

const fieldsSchema = z.record(z.string().max(40), z.string().max(5000));
const entryInput = z.object({
  kind: z.enum(['login', 'card', 'bank', 'subscription', 'note']), title: z.string().trim().min(1).max(120), fields: fieldsSchema.default({}),
  remindOn: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).default(''), remindLabel: z.string().trim().max(80).default(''),
  remindRepeat: z.enum(['none', 'monthly', 'yearly']).default('none'),
});

function view(r: Row, dek: Buffer) {
  const p = JSON.parse(open(dek, r.enc, r.id)) as { title: string; fields: Record<string, string> };
  const def = KINDS[r.kind]?.fields ?? [];
  const fields: Record<string, string> = {}, has: Record<string, boolean> = {};
  for (const f of def) { const v = p.fields[f.key] ?? ''; has[f.key] = !!v; fields[f.key] = f.secret ? mask(v, f.mask) : v; }
  return { id: r.id, kind: r.kind, title: p.title, fields, has, remindOn: r.remind_on, remindLabel: r.remind_label, remindRepeat: r.remind_repeat, updatedAt: r.updated_at };
}

// Reminder rows visible to the dashboard even while locked (label is plain text by design).
export function vaultReminders() {
  return (db.prepare("SELECT id,remind_on,remind_label FROM vault_entries WHERE remind_on<>''").all() as Row[])
    .map(r => ({ id: r.id, date: r.remind_on as string, label: (r.remind_label || 'Finance reminder') as string }));
}
const nextDate = (d: string, repeat: string) => { const x = new Date(d + 'T00:00:00'); if (repeat === 'monthly') x.setMonth(x.getMonth() + 1); else x.setFullYear(x.getFullYear() + 1); return x.toLocaleDateString('en-CA'); };

export function vaultRoutes(api: Hono<{ Variables: { auth: Auth } }>) {
  const v = new Hono<{ Variables: { auth: Auth } }>();
  const bad = (c: any, m: string, code = 400) => c.json({ error: m }, code);
  v.use('*', sessionOnly);
  const parse = async <T extends z.ZodTypeAny>(c: any, s: T) => { const r = s.safeParse(await c.req.json().catch(() => null)); return r.success ? r.data as z.infer<T> : null; };

  v.get('/schema', c => c.json(KINDS));
  v.get('/status', c => { const u = unlocked.get(sid(c)); return c.json({ initialized: initialized(), unlocked: !!u && u.expires > Date.now(), idleMinutes: IDLE_MS / 60000 }); });

  v.post('/setup', async c => {
    if (initialized()) return bad(c, 'The vault is already set up', 409);
    const b = await parse(c, z.object({ password: z.string().min(12).max(200) })); if (!b) return bad(c, 'Use a vault password of at least 12 characters');
    const dek = randomBytes(32), salt = randomBytes(16), recovery = newRecoveryKey();
    setSetting('vault_salt', salt.toString('hex'));
    setSetting('vault_dek_pw', seal(await kekFromPassword(b.password, salt), dek.toString('hex')));
    setSetting('vault_dek_rec', seal(kekFromRecovery(recovery), dek.toString('hex')));
    unlocked.set(sid(c), { dek, expires: Date.now() + IDLE_MS }); audit('you', 'vault.setup');
    return c.json({ recoveryKey: recovery }); // shown once, never stored
  });
  v.post('/unlock', async c => {
    if (throttled()) return bad(c, 'Too many attempts. Wait a minute and try again.', 429);
    const b = await parse(c, z.object({ password: z.string().max(200) })); if (!b || !initialized()) return bad(c, 'Vault is not set up');
    try {
      const dek = Buffer.from(open(await kekFromPassword(b.password, Buffer.from(getSetting('vault_salt')!, 'hex')), getSetting('vault_dek_pw')!), 'hex');
      unlocked.set(sid(c), { dek, expires: Date.now() + IDLE_MS }); audit('you', 'vault.unlock'); return c.json({ ok: true });
    } catch { fails.push(Date.now()); audit('unknown', 'vault.unlock-failed'); return bad(c, 'Wrong vault password', 401); }
  });
  v.post('/lock', c => { unlocked.delete(sid(c)); audit('you', 'vault.lock'); return c.json({ ok: true }); });
  v.post('/recover', async c => {
    if (throttled()) return bad(c, 'Too many attempts. Wait a minute and try again.', 429);
    const b = await parse(c, z.object({ recoveryKey: z.string().max(100), password: z.string().min(12).max(200) })); if (!b) return bad(c, 'Enter the recovery key and a new password of at least 12 characters');
    try {
      const dek = Buffer.from(open(kekFromRecovery(b.recoveryKey), getSetting('vault_dek_rec')!), 'hex'), salt = randomBytes(16);
      setSetting('vault_salt', salt.toString('hex')); setSetting('vault_dek_pw', seal(await kekFromPassword(b.password, salt), dek.toString('hex')));
      unlocked.set(sid(c), { dek, expires: Date.now() + IDLE_MS }); audit('you', 'vault.recover'); return c.json({ ok: true });
    } catch { fails.push(Date.now()); return bad(c, 'That recovery key is not right', 401); }
  });
  v.post('/password', async c => {
    const b = await parse(c, z.object({ current: z.string(), next: z.string().min(12).max(200) })); if (!b) return bad(c, 'The new password needs at least 12 characters');
    try {
      const dek = Buffer.from(open(await kekFromPassword(b.current, Buffer.from(getSetting('vault_salt')!, 'hex')), getSetting('vault_dek_pw')!), 'hex'), salt = randomBytes(16);
      setSetting('vault_salt', salt.toString('hex')); setSetting('vault_dek_pw', seal(await kekFromPassword(b.next, salt), dek.toString('hex')));
      audit('you', 'vault.password'); return c.json({ ok: true });
    } catch { return bad(c, 'Current vault password is wrong', 401); }
  });

  const need = (c: any) => { const k = keyFor(c); return k ?? null; };
  v.get('/entries', c => {
    const dek = need(c); if (!dek) return bad(c, 'The vault is locked', 423);
    return c.json((db.prepare('SELECT * FROM vault_entries ORDER BY created_at').all() as Row[]).map(r => view(r, dek)));
  });
  v.post('/entries', async c => {
    const dek = need(c); if (!dek) return bad(c, 'The vault is locked', 423);
    const b = await parse(c, entryInput); if (!b) return bad(c, 'Check the title and fields');
    const id = randomUUID(), ts = now(), allowed = new Set(KINDS[b.kind].fields.map(f => f.key));
    const fields = Object.fromEntries(Object.entries(b.fields).filter(([k, x]) => allowed.has(k) && x));
    db.prepare('INSERT INTO vault_entries(id,kind,enc,remind_on,remind_label,remind_repeat,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)')
      .run(id, b.kind, seal(dek, JSON.stringify({ title: b.title, fields }), id), b.remindOn, b.remindLabel, b.remindRepeat, ts, ts);
    audit('you', 'vault.create', id, b.kind); return c.json(view(db.prepare('SELECT * FROM vault_entries WHERE id=?').get(id) as Row, dek), 201);
  });
  v.put('/entries/:id', async c => {
    const dek = need(c); if (!dek) return bad(c, 'The vault is locked', 423);
    const r = db.prepare('SELECT * FROM vault_entries WHERE id=?').get(c.req.param('id')) as Row | undefined; if (!r) return bad(c, 'Not found', 404);
    const b = await parse(c, entryInput.omit({ kind: true })); if (!b) return bad(c, 'Check the title and fields');
    const cur = JSON.parse(open(dek, r.enc, r.id)) as { title: string; fields: Record<string, string> }, allowed = new Set(KINDS[r.kind].fields.map(f => f.key));
    const fields = { ...cur.fields };   // missing key = keep, empty string = clear
    for (const [k, x] of Object.entries(b.fields)) if (allowed.has(k)) { if (x === '') delete fields[k]; else fields[k] = x; }
    db.prepare('UPDATE vault_entries SET enc=?,remind_on=?,remind_label=?,remind_repeat=?,updated_at=? WHERE id=?')
      .run(seal(dek, JSON.stringify({ title: b.title, fields }), r.id), b.remindOn, b.remindLabel, b.remindRepeat, now(), r.id);
    audit('you', 'vault.update', r.id, r.kind); return c.json(view(db.prepare('SELECT * FROM vault_entries WHERE id=?').get(r.id) as Row, dek));
  });
  v.delete('/entries/:id', c => {
    if (!need(c)) return bad(c, 'The vault is locked', 423);
    db.prepare('DELETE FROM vault_entries WHERE id=?').run(c.req.param('id')); audit('you', 'vault.delete', c.req.param('id')); return c.json({ ok: true });
  });
  v.get('/entries/:id/fields/:key', c => {
    const dek = need(c); if (!dek) return bad(c, 'The vault is locked', 423);
    const r = db.prepare('SELECT * FROM vault_entries WHERE id=?').get(c.req.param('id')) as Row | undefined; if (!r) return bad(c, 'Not found', 404);
    const key = c.req.param('key'); if (!KINDS[r.kind].fields.some(f => f.key === key)) return bad(c, 'Unknown field', 404);
    audit('you', 'vault.reveal', r.id, key);
    return c.json({ value: (JSON.parse(open(dek, r.enc, r.id)).fields[key] ?? '') as string });
  });
  v.post('/entries/:id/done', c => {   // works while locked: only touches the plain reminder columns
    const r = db.prepare('SELECT * FROM vault_entries WHERE id=?').get(c.req.param('id')) as Row | undefined; if (!r) return bad(c, 'Not found', 404);
    const next = r.remind_repeat === 'none' ? '' : nextDate(r.remind_on, r.remind_repeat);
    db.prepare('UPDATE vault_entries SET remind_on=? WHERE id=?').run(next, r.id); audit('you', 'vault.reminder-done', r.id); return c.json({ next });
  });
  api.route('/vault', v);
}
