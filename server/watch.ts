// Two checks on websites: a quick look at a lead's site to find something worth telling them, and a watch over
// your own and your clients' sites (down, SSL certificate or domain about to expire). Signed-in browser only.
import { connect } from 'node:tls';
import type { Hono } from 'hono';
import { db } from './db.ts';
import { audit, sessionOnly, type Auth } from './auth.ts';
import { allowed, probe } from './webpage.ts';

type Row = Record<string, any>;
const RDAP = process.env.RDAP_API ?? 'https://rdap.org/domain';
const DAY = 864e5;

db.exec(`CREATE TABLE IF NOT EXISTS site_watch (
  host TEXT PRIMARY KEY, url TEXT NOT NULL, name TEXT NOT NULL, up INTEGER NOT NULL, detail TEXT NOT NULL DEFAULT '',
  ssl_expires TEXT NOT NULL DEFAULT '', ssl_problem TEXT NOT NULL DEFAULT '',
  domain_expires TEXT NOT NULL DEFAULT '', domain_checked TEXT NOT NULL DEFAULT '', checked_at TEXT NOT NULL
);`);

// ---------- lead website check-up ----------
export async function checkup(website: string) {
  const points: { label: string; say: string }[] = [];
  const add = (label: string, say: string) => points.push({ label, say });
  let r; try { r = await probe(website); } catch (e) { return { opened: false, seconds: 0, points: [{ label: `The website didn’t open (${(e as Error).message})`, say: 'your website did not open when I tried it' }] }; }
  if (r.status >= 400) return { opened: false, seconds: 0, points: [{ label: `The website answered with error ${r.status}`, say: 'your website showed an error when I tried it' }] };
  const html = r.html, seconds = Math.round(r.ms / 100) / 10;
  if (r.url.protocol !== 'https:') add('No HTTPS: browsers mark it “Not secure”', 'browsers mark your website as “Not secure”');
  if (!/<meta[^>]+name=["']?viewport/i.test(html)) add('Not set up for mobile screens', 'your website is not set up for mobile phones');
  if (!/<title[^>]*>\s*[^<\s]/i.test(html)) add('No page title', 'your home page has no title for Google to show');
  if (!/<meta[^>]+name=["']?description/i.test(html)) add('No description for search results', 'your website gives Google no description to show in search results');
  if (r.ms > 3000) add(`Slow to respond (${seconds} seconds)`, `your website took ${seconds} seconds to respond`);
  const years = [...html.matchAll(/(?:©|&copy;|copyright)[^<]{0,40}?((?:19|20)\d{2})(?:\s*[-–]\s*((?:19|20)\d{2}))?/gi)].map(m => Number(m[2] ?? m[1]));
  const year = years.length ? Math.max(...years) : 0;
  if (year && year < new Date().getFullYear() - 1) add(`Footer still says © ${year}`, `the footer of your website still says ${year}`);
  if (!/wa\.me\/|api\.whatsapp\.com|whatsapp:\/\//i.test(html)) add('No WhatsApp button on the home page', 'visitors have no one-tap way to WhatsApp you from your home page');
  if (!/<form[\s>]/i.test(html)) add('No enquiry form on the home page', 'there is no enquiry form on your home page');
  return { opened: true, seconds, points };
}

// ---------- site watch ----------
const SHARED_HOST = /\.(vercel\.app|pages\.dev|workers\.dev|netlify\.app|fly\.dev|onrender\.com|github\.io|web\.app|firebaseapp\.com|blogspot\.com|wordpress\.com|wixsite\.com|business\.site)$/;
const hostOf = (u: string) => { try { return new URL(u).hostname.toLowerCase(); } catch { return ''; } };
// The part of a host name that is registered and renewed: example.com, example.co.in. Shared hosting names have none of their own.
export function registered(host: string) {
  if (SHARED_HOST.test(host) || !host.includes('.') || /^[\d.]+$/.test(host)) return '';
  const p = host.split('.');
  return p.slice(/^(co|com|org|net|gov|edu|ac|firm|gen|ind)\.[a-z]{2}$/.test(p.slice(-2).join('.')) ? -3 : -2).join('.');
}

export function targets() {
  const found = new Map<string, { name: string; url: string }>();
  const add = (name: string, url: string) => { const h = hostOf(url).replace(/^www\./, ''); if (h && !found.has(h)) found.set(h, { name, url }); };
  for (const r of db.prepare("SELECT name,link FROM items WHERE link LIKE 'http%' AND type_id NOT IN ('lead','social-account') AND status NOT IN ('Archived','Deprecated','Idea')").all() as Row[]) add(r.name, r.link);
  for (const r of db.prepare('SELECT name,url,domains FROM hosted_sites').all() as Row[]) {
    const d = (JSON.parse(r.domains) as string[])[0] ?? r.url;
    if (d) add(r.name, /^https?:\/\//i.test(d) ? d : `https://${d}`);
  }
  return [...found].map(([host, v]) => ({ host, ...v }));
}

async function certificate(u: URL): Promise<{ expires: string; problem: string }> {
  const none = { expires: '', problem: '' };
  if (u.protocol !== 'https:' || !(await allowed(u).catch(() => false))) return none;
  return new Promise(done => {
    const s = connect({ host: u.hostname, port: Number(u.port || 443), servername: u.hostname, rejectUnauthorized: false, timeout: 8000 }, () => {
      const cert = s.getPeerCertificate(), to = Date.parse(cert?.valid_to ?? '');
      done({ expires: to ? new Date(to).toISOString().slice(0, 10) : '', problem: s.authorized ? '' : String(s.authorizationError) }); s.destroy();
    });
    s.on('timeout', () => { s.destroy(); done(none); }); s.on('error', () => done(none));
  });
}
async function domainExpiry(domain: string) {
  try {
    const r = await fetch(`${RDAP}/${domain}`, { headers: { Accept: 'application/rdap+json', 'User-Agent': 'crm-site-watch/1.0' }, signal: AbortSignal.timeout(12_000) });
    if (!r.ok) return '';
    const hit = ((await r.json()) as Row).events?.find((e: Row) => e.eventAction === 'expiration');
    return hit ? String(hit.eventDate).slice(0, 10) : '';
  } catch { return ''; }
}

async function checkOne(t: { host: string; name: string; url: string }) {
  const look = async () => {
    const r = await probe(t.url);
    // 401, 403 and 429 mean the site is running but won't let a script in.
    const up = r.status < 400 || [401, 403, 429].includes(r.status);
    return { up, detail: up ? '' : `Error ${r.status}`, url: r.url };
  };
  let res: { up: boolean; detail: string; url: URL };
  try { res = await look(); if (!res.up) res = await look(); }
  catch { try { res = await look(); } catch (e) { res = { up: false, detail: `Didn’t open (${(e as Error).message.slice(0, 80)})`, url: new URL(t.url) }; } }
  const cert = await certificate(res.url);
  const old = db.prepare('SELECT domain_expires, domain_checked FROM site_watch WHERE host=?').get(t.host) as Row | undefined;
  let domain = old?.domain_expires ?? '', at = old?.domain_checked ?? '';
  const name = registered(t.host);
  if (name && (!at || Date.now() - Date.parse(at) > DAY)) { domain = (await domainExpiry(name)) || domain; at = new Date().toISOString(); }
  db.prepare(`INSERT INTO site_watch(host,url,name,up,detail,ssl_expires,ssl_problem,domain_expires,domain_checked,checked_at) VALUES(?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(host) DO UPDATE SET url=excluded.url,name=excluded.name,up=excluded.up,detail=excluded.detail,ssl_expires=excluded.ssl_expires,
    ssl_problem=excluded.ssl_problem,domain_expires=excluded.domain_expires,domain_checked=excluded.domain_checked,checked_at=excluded.checked_at`)
    .run(t.host, t.url, t.name, res.up ? 1 : 0, res.detail, cert.expires, cert.problem, domain, at, new Date().toISOString());
}

let checking: Promise<void> | null = null;
export function checkAll() {
  return (checking ??= (async () => {
    const list = targets();
    for (let i = 0; i < list.length; i += 5) await Promise.all(list.slice(i, i + 5).map(t => checkOne(t).catch(e => console.error('[watch]', t.host, (e as Error).message))));
    for (const r of db.prepare('SELECT host FROM site_watch').all() as Row[]) if (!list.some(t => t.host === r.host)) db.prepare('DELETE FROM site_watch WHERE host=?').run(r.host);
  })().finally(() => { checking = null; }));
}

const daysLeft = (d: string) => Math.ceil((Date.parse(d) - Date.now()) / DAY);
function problems(r: Row) {
  const out: string[] = [];
  if (!r.up) out.push(r.detail);
  if (r.up && r.ssl_problem) out.push('SSL certificate not trusted');
  else if (r.ssl_expires && daysLeft(r.ssl_expires) <= 14) out.push(daysLeft(r.ssl_expires) < 0 ? 'SSL certificate has expired' : `SSL expires in ${daysLeft(r.ssl_expires)} days`);
  if (r.domain_expires && daysLeft(r.domain_expires) <= 30) out.push(daysLeft(r.domain_expires) < 0 ? 'Domain has expired' : `Domain expires in ${daysLeft(r.domain_expires)} days`);
  return out;
}
const rows = () => (db.prepare('SELECT * FROM site_watch ORDER BY name COLLATE NOCASE').all() as Row[]).map(r => ({
  host: r.host as string, name: r.name as string, url: r.url as string, sslExpires: r.ssl_expires as string, domainExpires: r.domain_expires as string, checkedAt: r.checked_at as string, problems: problems(r),
}));
export const siteIssues = () => rows().filter(r => r.problems.length).map(r => ({ provider: 'watch', ref: r.host, name: r.name, detail: r.problems.join(', ') }));

export function startWatchScheduler() {
  const tick = () => void checkAll().catch(e => console.error('[watch]', (e as Error).message));
  setTimeout(tick, 40_000).unref(); setInterval(tick, 6 * 60 * 60_000).unref();
}

export function watchRoutes(api: Hono<{ Variables: { auth: Auth } }>) {
  const state = () => ({ sites: rows(), watching: targets().length });
  api.get('/watch', sessionOnly, c => c.json(state()));
  api.post('/watch', sessionOnly, async c => { await checkAll(); audit('you', 'watch.check'); return c.json(state()); });
  api.post('/leads/:id/checkup', async c => {
    const r = db.prepare("SELECT custom FROM items WHERE id=? AND type_id='lead'").get(c.req.param('id')) as Row | undefined;
    const site = r ? String(JSON.parse(r.custom).website ?? '') : '';
    if (!/^https?:\/\//i.test(site)) return c.json({ error: 'This lead has no website saved.' }, 400);
    return c.json(await checkup(site));
  });
}
