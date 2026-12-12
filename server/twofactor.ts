// Two-factor login (TOTP, RFC 6238) with one-time recovery codes. No third-party service.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Hono } from 'hono';
import { z } from 'zod';
import QRCode from 'qrcode';
import { getSetting, setSetting, db } from './db.ts';
import { decrypt, encrypt } from './secret.ts';
import { audit, checkPassword, sessionOnly, loginThrottled, noteFail, type Auth } from './auth.ts';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32 = (buf: Buffer) => { let bits = '', out = ''; for (const b of buf) bits += b.toString(2).padStart(8, '0');
  for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]; return out; };
const unb32 = (s: string) => { let bits = ''; for (const ch of s.replace(/=+$/, '')) bits += B32.indexOf(ch).toString(2).padStart(5, '0');
  const out: number[] = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); };
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

const hotp = (secret: Buffer, counter: number) => {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac('sha1', secret).update(msg).digest(); const o = h[h.length - 1] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000)).padStart(6, '0');
};
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
// Returns the accepted time step, or null. Allows one step of clock drift.
const matchStep = (secret: Buffer, code: string): number | null => {
  const step = Math.floor(Date.now() / 30_000);
  for (const s of [step, step - 1, step + 1]) if (same(hotp(secret, s), code)) return s;
  return null;
};

export const twoFactorEnabled = () => getSetting('totp_secret') != null && getSetting('totp_secret') !== '';

/** True when `code` is a valid authenticator code (each code works once) or an unused recovery code. */
export function verifySecondFactor(raw: string): boolean {
  const code = raw.replace(/[\s-]/g, '');
  const enc = getSetting('totp_secret'); if (!enc) return false;
  if (/^\d{6}$/.test(code)) {
    const s = matchStep(unb32(decrypt(enc)), code);
    if (s == null || s <= Number(getSetting('totp_last') ?? 0)) return false;
    setSetting('totp_last', String(s)); return true;
  }
  const hashes: string[] = JSON.parse(getSetting('totp_recovery') ?? '[]'), h = sha(code.toLowerCase());
  if (!hashes.includes(h)) return false;
  setSetting('totp_recovery', JSON.stringify(hashes.filter(x => x !== h))); audit('you', '2fa.recovery-used', '', `${hashes.length - 1} left`);
  return true;
}

export function twoFactorRoutes(api: Hono<{ Variables: { auth: Auth } }>) {
  const bad = (c: any, m: string, code = 400) => c.json({ error: m }, code);
  api.get('/2fa', sessionOnly, c => c.json({ enabled: twoFactorEnabled(), recoveryLeft: JSON.parse(getSetting('totp_recovery') ?? '[]').length }));

  api.post('/2fa/start', sessionOnly, async c => {
    if (twoFactorEnabled()) return bad(c, 'Two-factor login is already on.', 409);
    const secret = b32(randomBytes(20));
    setSetting('totp_pending', encrypt(secret));
    const uri = `otpauth://totp/Shivam-CRM?secret=${secret}&issuer=Shivam-CRM&algorithm=SHA1&digits=6&period=30`;
    return c.json({ secret, uri, qr: await QRCode.toString(uri, { type: 'svg', margin: 1, width: 192 }) });
  });

  api.post('/2fa/enable', sessionOnly, async c => {
    const b = z.object({ code: z.string().min(6).max(12) }).safeParse(await c.req.json().catch(() => null));
    const pending = getSetting('totp_pending');
    if (!b.success || !pending) return bad(c, 'Start the setup first, then enter the 6-digit code.');
    const secret = unb32(decrypt(pending)), step = matchStep(secret, b.data.code.replace(/\s/g, ''));
    if (step == null) return bad(c, 'That code didn’t match. Check the time on your phone and try the next code.', 401);
    const codes = Array.from({ length: 8 }, () => randomBytes(5).toString('hex'));
    setSetting('totp_secret', encrypt(decrypt(pending))); setSetting('totp_last', String(step)); setSetting('totp_pending', '');
    setSetting('totp_recovery', JSON.stringify(codes.map(x => sha(x))));
    audit('you', '2fa.enable');
    return c.json({ recoveryCodes: codes.map(x => `${x.slice(0, 5)}-${x.slice(5)}`) });
  });

  api.post('/2fa/disable', sessionOnly, async c => {
    if (loginThrottled(c)) return bad(c, 'Too many attempts. Wait a minute and try again.', 429);
    const b = z.object({ password: z.string().max(200), code: z.string().max(20) }).safeParse(await c.req.json().catch(() => null));
    if (!b.success) return bad(c, 'Enter your password and a code.');
    if (!(await checkPassword(b.data.password)) || !verifySecondFactor(b.data.code)) { noteFail(c); return bad(c, 'Password or code is wrong.', 401); }
    for (const k of ['totp_secret', 'totp_pending', 'totp_recovery', 'totp_last']) setSetting(k, '');
    audit('you', '2fa.disable'); return c.json({ ok: true });
  });
  void db;
}
