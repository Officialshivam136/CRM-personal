// Using the CRM from a phone over a private network (Tailscale). The server still listens only on this computer;
// the network's proxy passes requests in. Those requests are refused unless phone access is switched on, and even
// then the vault, mail and security settings stay on the computer.
import type { Context, Hono, MiddlewareHandler } from 'hono';
import { z } from 'zod';
import { getSetting, setSetting } from './db.ts';
import { audit, sessionOnly, type Auth } from './auth.ts';
import { twoFactorEnabled } from './twofactor.ts';

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
// A proxy always adds a forwarding header, so a request can't pass itself off as local. A hosted copy (PUBLIC_URL) is its own case.
export const isRemote = (c: Context) => !process.env.PUBLIC_URL
  && (!!c.req.header('x-forwarded-for') || !!c.req.header('x-forwarded-host') || !LOCAL.test(c.req.header('host') ?? 'localhost'));
const allowed = () => getSetting('phone_access') === 'on' && twoFactorEnabled();

const COMPUTER_ONLY = /^\/(vault|mail|keys|2fa|backups|phone|auth\/password|auth\/setup|assistant\/key|calendar|leads\/gemini-key|leads\/sheets|jobs\/mail)(\/|$)/;
const READ_ONLY = /^\/(hosting|social)(\/|$)/;

export const remoteGate: MiddlewareHandler = async (c, next) => {
  if (!isRemote(c)) return next();
  if (!allowed()) return c.json({ error: 'Phone access is off. On your computer, turn it on in Settings.' }, 403);
  const path = c.req.path.replace(/^\/api/, '');
  if (COMPUTER_ONLY.test(path) || (READ_ONLY.test(path) && !['GET', 'HEAD'].includes(c.req.method)))
    return c.json({ error: 'This part opens only on your computer.' }, 403);
  await next();
};

export function phoneRoutes(api: Hono<{ Variables: { auth: Auth } }>) {
  const state = () => ({ on: allowed(), twoFactor: twoFactorEnabled() });
  api.get('/phone', sessionOnly, c => c.json(state()));
  api.put('/phone', sessionOnly, async c => {
    const b = z.object({ on: z.boolean() }).safeParse(await c.req.json().catch(() => null));
    if (!b.success) return c.json({ error: 'Choose on or off' }, 400);
    if (b.data.on && !twoFactorEnabled()) return c.json({ error: 'Turn on two-factor login first.' }, 400);
    setSetting('phone_access', b.data.on ? 'on' : ''); audit('you', 'phone.access', '', b.data.on ? 'on' : 'off');
    return c.json(state());
  });
}
