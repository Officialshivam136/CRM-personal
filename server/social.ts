// Read-only social connections (OAuth): YouTube via Google, Facebook Pages and Instagram business accounts via Meta.
// Tokens and app secrets are encrypted with secret.ts. Nothing here posts, comments or changes anything on the platforms.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Hono } from 'hono';
import { z } from 'zod';
import { db } from './db.ts';
import { decrypt, encrypt } from './secret.ts';
import { audit, publicOrigin, sessionOnly, type Auth } from './auth.ts';

type Row = Record<string, any>;
type ProviderId = 'google' | 'meta' | 'linkedin';
const now = () => new Date().toISOString();
const today = () => new Date().toLocaleDateString('en-CA');

export const URLS = {
  googleAuth: process.env.GOOGLE_AUTH_URL ?? 'https://accounts.google.com/o/oauth2/v2/auth',
  googleToken: process.env.GOOGLE_TOKEN_URL ?? 'https://oauth2.googleapis.com/token',
  youtube: process.env.YOUTUBE_API ?? 'https://www.googleapis.com/youtube/v3',
  metaAuth: process.env.META_AUTH_URL ?? 'https://www.facebook.com/v21.0/dialog/oauth',
  graph: process.env.GRAPH_API ?? 'https://graph.facebook.com/v21.0',
  linkedinAuth: process.env.LINKEDIN_AUTH_URL ?? 'https://www.linkedin.com/oauth/v2/authorization',
  linkedinToken: process.env.LINKEDIN_TOKEN_URL ?? 'https://www.linkedin.com/oauth/v2/accessToken',
  linkedinApi: process.env.LINKEDIN_API ?? 'https://api.linkedin.com/v2',
};
export const SOCIAL_PROVIDERS: Record<ProviderId, { name: string; covers: string; scopes: string[]; consoleUrl: string; setup: string }> = {
  google: {
    name: 'Google', covers: 'YouTube channels', scopes: ['https://www.googleapis.com/auth/youtube.readonly'],
    consoleUrl: 'https://console.cloud.google.com/apis/credentials',
    setup: 'In Google Cloud, enable “YouTube Data API v3”, then create an OAuth client of type “Web application”. Add the redirect address below as an authorised redirect URI. While the consent screen is in Testing, add your own Google account as a test user.',
  },
  meta: {
    name: 'Meta', covers: 'Facebook Pages and Instagram business accounts', scopes: ['pages_show_list', 'pages_read_engagement', 'instagram_basic', 'business_management'],
    consoleUrl: 'https://developers.facebook.com/apps',
    setup: 'Create a Meta app of type “Business”, add the “Facebook Login for Business” product, and add the redirect address below under Valid OAuth Redirect URIs. In development mode it works for accounts that have a role on the app, which is you. Your Instagram account must be a business or creator account linked to a Facebook Page.',
  },
  linkedin: {
    name: 'LinkedIn', covers: 'LinkedIn profile connection (activity alerts come via Gmail)', scopes: ['openid', 'profile', 'email'],
    consoleUrl: 'https://www.linkedin.com/developers/apps',
    setup: 'Create a LinkedIn Developer app, add the “Sign In with LinkedIn using OpenID Connect” product, and register the redirect address below under Authorized redirect URLs. LinkedIn’s API does not expose personal notifications, so new activity alerts arrive automatically under Mail → LinkedIn when Gmail is connected.',
  },
};
const isProvider = (p: string): p is ProviderId => p in SOCIAL_PROVIDERS;

db.exec(`
CREATE TABLE IF NOT EXISTS oauth_apps (provider TEXT PRIMARY KEY, client_id TEXT NOT NULL, secret_enc TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS social_connections (
  id TEXT PRIMARY KEY, provider TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', token_enc TEXT NOT NULL,
  expires_at INTEGER, connected_at TEXT NOT NULL, last_sync_at TEXT, last_error TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS social_accounts (
  connection_id TEXT NOT NULL REFERENCES social_connections(id) ON DELETE CASCADE, ref TEXT NOT NULL, platform TEXT NOT NULL,
  name TEXT NOT NULL, handle TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '', followers INTEGER, posts INTEGER, views INTEGER,
  recent TEXT NOT NULL DEFAULT '[]', synced_at TEXT NOT NULL, PRIMARY KEY (connection_id, ref)
);
CREATE TABLE IF NOT EXISTS social_history (
  connection_id TEXT NOT NULL REFERENCES social_connections(id) ON DELETE CASCADE, ref TEXT NOT NULL, day TEXT NOT NULL,
  followers INTEGER NOT NULL, PRIMARY KEY (connection_id, ref, day)
);
CREATE TABLE IF NOT EXISTS social_activity (
  id TEXT PRIMARY KEY, platform TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '', seen INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
`);

// ---------- app credentials ----------
export const appFor = (p: ProviderId) => {
  const r = db.prepare('SELECT client_id, secret_enc FROM oauth_apps WHERE provider=?').get(p) as Row | undefined;
  return r ? { clientId: r.client_id as string, secret: decrypt(r.secret_enc) } : null;
};

// ---------- tokens ----------
export type Tokens = { access: string; refresh?: string; expiresAt?: number };
const saveTokens = (id: string, t: Tokens) =>
  db.prepare('UPDATE social_connections SET token_enc=?, expires_at=? WHERE id=?').run(encrypt(JSON.stringify(t)), t.expiresAt ?? null, id);

export async function http(url: string, init: RequestInit & { token?: string } = {}): Promise<any> {
  const headers: Record<string, string> = { ...(init.headers as Record<string, string>) };
  if (init.token) headers.Authorization = `Bearer ${init.token}`;
  const r = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(20_000) });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = body?.error_description ?? body?.error?.message ?? (typeof body?.error === 'string' ? body.error : '') ?? '';
    throw Object.assign(new Error(msg || `HTTP ${r.status}`), { status: r.status, code: body?.error?.code ?? body?.error });
  }
  return body;
}
export const form = (o: Record<string, string>) => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o).toString() });

async function exchangeCode(p: ProviderId, code: string, redirectUri: string, verifier: string): Promise<Tokens> {
  const app = appFor(p); if (!app) throw new Error('App credentials are missing');
  if (p === 'google') {
    const t = await http(URLS.googleToken, form({ code, client_id: app.clientId, client_secret: app.secret, redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: verifier }));
    return { access: t.access_token, refresh: t.refresh_token, expiresAt: Date.now() + (t.expires_in ?? 3600) * 1000 };
  }
  if (p === 'linkedin') {
    const t = await http(URLS.linkedinToken, form({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: app.clientId, client_secret: app.secret }));
    return { access: t.access_token, refresh: t.refresh_token, expiresAt: t.expires_in ? Date.now() + t.expires_in * 1000 : undefined };
  }
  const q = (o: Record<string, string>) => `${URLS.graph}/oauth/access_token?${new URLSearchParams(o)}`;
  const short = await http(q({ client_id: app.clientId, client_secret: app.secret, redirect_uri: redirectUri, code }));
  const long = await http(q({ grant_type: 'fb_exchange_token', client_id: app.clientId, client_secret: app.secret, fb_exchange_token: short.access_token }));
  return { access: long.access_token, expiresAt: long.expires_in ? Date.now() + long.expires_in * 1000 : undefined };
}

async function accessToken(conn: Row): Promise<string> {
  const t = JSON.parse(decrypt(conn.token_enc)) as Tokens;
  if (conn.provider === 'meta' || conn.provider === 'linkedin') {
    if (t.expiresAt && t.expiresAt < Date.now()) throw new Error(`${SOCIAL_PROVIDERS[conn.provider as ProviderId].name} access expired. Reconnect to keep syncing.`);
    return t.access;
  }
  if (t.expiresAt && t.expiresAt > Date.now() + 60_000) return t.access;
  if (!t.refresh) throw new Error('Google access expired. Reconnect.');
  const app = appFor('google'); if (!app) throw new Error('Google app credentials are missing');
  try {
    const r = await http(URLS.googleToken, form({ client_id: app.clientId, client_secret: app.secret, refresh_token: t.refresh, grant_type: 'refresh_token' }));
    const next = { access: r.access_token, refresh: r.refresh_token ?? t.refresh, expiresAt: Date.now() + (r.expires_in ?? 3600) * 1000 };
    saveTokens(conn.id, next); return next.access;
  } catch (e) {
    if ((e as any).code === 'invalid_grant') throw new Error('Google access was revoked or expired. Reconnect.');
    throw e;
  }
}

// ---------- fetching ----------
type Recent = { title: string; url: string; date: string; metric: string };
type Acct = { ref: string; platform: 'YouTube' | 'Facebook' | 'Instagram' | 'LinkedIn'; name: string; handle: string; url: string;
  followers: number | null; posts: number | null; views: number | null; recent: Recent[] };
const n = (v: unknown) => (v === undefined || v === null || v === '' || isNaN(Number(v)) ? null : Number(v));
const compact = (x: number) => new Intl.NumberFormat('en-IN', { notation: 'compact' }).format(x);

async function fetchYouTube(token: string): Promise<{ accounts: Acct[]; label: string }> {
  const ch = await http(`${URLS.youtube}/channels?part=snippet,statistics,contentDetails&mine=true`, { token });
  const accounts: Acct[] = [];
  for (const c of ch.items ?? []) {
    const s = c.statistics ?? {}, custom = String(c.snippet?.customUrl ?? '').replace(/^@/, '');
    let recent: Recent[] = [];
    const uploads = c.contentDetails?.relatedPlaylists?.uploads;
    if (uploads) {
      const pl = await http(`${URLS.youtube}/playlistItems?part=snippet,contentDetails&maxResults=5&playlistId=${encodeURIComponent(uploads)}`, { token });
      const ids = (pl.items ?? []).map((i: any) => i.contentDetails?.videoId).filter(Boolean);
      const stats = ids.length ? await http(`${URLS.youtube}/videos?part=statistics&id=${ids.join(',')}`, { token }) : { items: [] };
      const views = Object.fromEntries((stats.items ?? []).map((v: any) => [v.id, n(v.statistics?.viewCount)]));
      recent = (pl.items ?? []).map((i: any) => {
        const id = i.contentDetails?.videoId, v = views[id];
        return { title: String(i.snippet?.title ?? 'Untitled').slice(0, 140), url: `https://youtube.com/watch?v=${id}`,
          date: i.contentDetails?.videoPublishedAt ?? i.snippet?.publishedAt ?? '', metric: v == null ? '' : `${compact(v)} views` };
      });
    }
    accounts.push({ ref: c.id, platform: 'YouTube', name: c.snippet?.title ?? 'YouTube channel', handle: custom,
      url: custom ? `https://youtube.com/@${custom}` : `https://youtube.com/channel/${c.id}`,
      followers: s.hiddenSubscriberCount ? null : n(s.subscriberCount), posts: n(s.videoCount), views: n(s.viewCount), recent });
  }
  if (!accounts.length) throw new Error('This Google account has no YouTube channel. Pick the brand account that owns the channel when you connect.');
  return { accounts, label: accounts.map(a => a.name).join(', ') };
}

async function fetchMeta(token: string): Promise<{ accounts: Acct[]; label: string }> {
  const accounts: Acct[] = [];
  const me = await http(`${URLS.graph}/me?fields=name`, { token });
  let next: string | undefined = `${URLS.graph}/me/accounts?limit=50&fields=${encodeURIComponent('id,name,link,fan_count,followers_count,instagram_business_account{id,username,name,followers_count,media_count}')}`;
  const pages: any[] = [];
  for (let i = 0; next && i < 20; i++) { const r = await http(next, { token }); pages.push(...(r.data ?? [])); next = r.paging?.next; }
  for (const p of pages) {
    let recent: Recent[] = [];
    try {
      const posts = await http(`${URLS.graph}/${p.id}/posts?limit=5&fields=message,created_time,permalink_url`, { token });
      recent = (posts.data ?? []).map((x: any) => ({ title: String(x.message ?? 'Post').split('\n')[0].slice(0, 140), url: x.permalink_url ?? '', date: x.created_time ?? '', metric: '' }));
    } catch { /* posts need pages_read_engagement; keep the page without them */ }
    accounts.push({ ref: p.id, platform: 'Facebook', name: p.name, handle: '', url: p.link ?? `https://facebook.com/${p.id}`,
      followers: n(p.followers_count) ?? n(p.fan_count), posts: null, views: null, recent });
    const ig = p.instagram_business_account;
    if (ig?.id) {
      let igRecent: Recent[] = [];
      try {
        const media = await http(`${URLS.graph}/${ig.id}/media?limit=5&fields=caption,permalink,timestamp,like_count,comments_count`, { token });
        igRecent = (media.data ?? []).map((m: any) => ({ title: String(m.caption ?? 'Post').split('\n')[0].slice(0, 140), url: m.permalink ?? '', date: m.timestamp ?? '',
          metric: [m.like_count != null && `${compact(m.like_count)} likes`, m.comments_count != null && `${compact(m.comments_count)} comments`].filter(Boolean).join(' · ') }));
      } catch { /* keep the account without recent media */ }
      accounts.push({ ref: ig.id, platform: 'Instagram', name: ig.name || ig.username, handle: ig.username ?? '', url: ig.username ? `https://instagram.com/${ig.username}` : '',
        followers: n(ig.followers_count), posts: n(ig.media_count), views: null, recent: igRecent });
    }
  }
  if (!accounts.length) throw new Error('No Facebook Pages were shared. Reconnect and tick the Pages (and their Instagram accounts) you want to see.');
  return { accounts, label: me.name ?? 'Meta' };
}

async function fetchLinkedIn(token: string): Promise<{ accounts: Acct[]; label: string }> {
  const me = await http(`${URLS.linkedinApi}/userinfo`, { token });
  const name = String(me.name ?? ([me.given_name, me.family_name].filter(Boolean).join(' ') || 'LinkedIn profile'));
  const email = String(me.email ?? '');
  return {
    label: name,
    accounts: [{
      ref: String(me.sub ?? 'me'),
      platform: 'LinkedIn',
      name,
      handle: email,
      url: 'https://www.linkedin.com/feed/',
      followers: null,
      posts: null,
      views: null,
      recent: [],
    }],
  };
}

function logActivity(platform: string, title: string, detail = '', url = '') {
  db.prepare('INSERT INTO social_activity(id,platform,title,detail,url,seen,created_at) VALUES(?,?,?,?,?,0,?)')
    .run(randomUUID(), platform, title.slice(0, 140), detail.slice(0, 240), url, now());
  // Keep only the latest 100 events.
  db.prepare('DELETE FROM social_activity WHERE id NOT IN (SELECT id FROM social_activity ORDER BY created_at DESC LIMIT 100)').run();
}

// ---------- sync ----------
const syncing = new Set<string>();
export async function syncConnection(id: string): Promise<{ ok: boolean; error?: string }> {
  const conn = db.prepare('SELECT * FROM social_connections WHERE id=?').get(id) as Row | undefined;
  if (!conn || syncing.has(id)) return { ok: false, error: conn ? 'Already syncing' : 'Not found' };
  syncing.add(id);
  try {
    const token = await accessToken(conn);
    const { accounts, label } = conn.provider === 'google' ? await fetchYouTube(token)
      : conn.provider === 'linkedin' ? await fetchLinkedIn(token)
      : await fetchMeta(token);
    const ts = now(), day = today();
    db.exec('BEGIN');
    try {
      const prevRows = new Map(
        (db.prepare('SELECT ref,followers,posts,recent FROM social_accounts WHERE connection_id=?').all(id) as Row[])
          .map(r => [r.ref as string, r]),
      );
      const up = db.prepare(`INSERT INTO social_accounts(connection_id,ref,platform,name,handle,url,followers,posts,views,recent,synced_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(connection_id,ref) DO UPDATE SET platform=excluded.platform,name=excluded.name,handle=excluded.handle,url=excluded.url,followers=excluded.followers,
        posts=excluded.posts,views=excluded.views,recent=excluded.recent,synced_at=excluded.synced_at`);
      const hist = db.prepare('INSERT INTO social_history(connection_id,ref,day,followers) VALUES(?,?,?,?) ON CONFLICT(connection_id,ref,day) DO UPDATE SET followers=excluded.followers');
      for (const a of accounts) {
        const prev = prevRows.get(a.ref);
        if (prev) {
          if (a.followers != null && prev.followers != null && a.followers !== prev.followers) {
            const diff = a.followers - prev.followers;
            logActivity(a.platform, `${a.handle ? `@${a.handle}` : a.name}: ${diff > 0 ? '+' : ''}${diff} follower${Math.abs(diff) === 1 ? '' : 's'}`,
              `Now ${a.followers.toLocaleString('en-IN')}`, a.url);
          }
          const oldRecent = JSON.parse(prev.recent || '[]') as Recent[];
          const oldByKey = new Map(oldRecent.map(r => [r.url || r.title, r]));
          for (const r of a.recent) {
            const key = r.url || r.title;
            const old = oldByKey.get(key);
            if (!old) logActivity(a.platform, `New ${a.platform} post`, r.title, r.url || a.url);
            else if (r.metric && old.metric && r.metric !== old.metric) logActivity(a.platform, `New engagement on ${a.platform}`, `${r.title} (${r.metric})`, r.url || a.url);
          }
        }
        up.run(id, a.ref, a.platform, a.name, a.handle, a.url, a.followers, a.posts, a.views, JSON.stringify(a.recent), ts);
        if (a.followers != null) hist.run(id, a.ref, day, a.followers);
      }
      db.prepare('DELETE FROM social_accounts WHERE connection_id=? AND synced_at<>?').run(id, ts);
      db.prepare("UPDATE social_connections SET last_sync_at=?, last_error='', label=? WHERE id=?").run(ts, label, id);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    updateLinkedItems();
    return { ok: true };
  } catch (e) {
    const st = (e as any).status;
    const msg = (e as any).code === 190 ? 'Meta access expired. Reconnect to keep syncing.' : st === 401 || st === 403 ? `${SOCIAL_PROVIDERS[conn.provider as ProviderId].name} refused access: ${(e as Error).message}. Reconnect if this keeps happening.` : (e as Error).message;
    db.prepare('UPDATE social_connections SET last_error=? WHERE id=?').run(msg.slice(0, 300), id);
    return { ok: false, error: msg };
  } finally { syncing.delete(id); }
}

// Match synced accounts to "Social account" items by platform + handle, or by profile link.
const norm = (s: string) => s.trim().toLowerCase().replace(/^@/, '');
const linkKey = (u: string) => { try { const x = new URL(u); return (x.hostname.replace(/^www\./, '') + x.pathname.replace(/\/$/, '')).toLowerCase(); } catch { return ''; } };
function socialItems() {
  return (db.prepare("SELECT id,name,link,custom FROM items WHERE type_id='social-account'").all() as Row[])
    .map(r => ({ id: r.id as string, name: r.name as string, link: r.link as string, custom: JSON.parse(r.custom) as Record<string, string> }));
}
function findItem(items: ReturnType<typeof socialItems>, a: Row) {
  return items.find(i => (i.custom.platform ?? '').toLowerCase() === String(a.platform).toLowerCase() && a.handle && norm(i.custom.handle ?? '') === norm(a.handle))
    ?? items.find(i => i.link && a.url && linkKey(i.link) === linkKey(a.url));
}
function updateLinkedItems() {
  const items = socialItems();
  const upd = db.prepare('UPDATE items SET custom=?, updated_at=? WHERE id=?');
  for (const a of db.prepare('SELECT platform,handle,url,followers FROM social_accounts WHERE followers IS NOT NULL').all() as Row[]) {
    const it = findItem(items, a);
    if (it && it.custom.followers !== String(a.followers)) { it.custom.followers = String(a.followers); upd.run(JSON.stringify(it.custom), now(), it.id); }
  }
}

export function startSocialScheduler() {
  const tick = () => { for (const r of db.prepare('SELECT id FROM social_connections').all() as Row[]) void syncConnection(r.id); };
  setTimeout(tick, 8_000).unref(); setInterval(tick, 60 * 60_000).unref();
}

export function listSocial() {
  const items = socialItems();
  const weekAgo = new Date(Date.now() - 7 * 864e5).toLocaleDateString('en-CA');
  const past = db.prepare('SELECT followers FROM social_history WHERE connection_id=? AND ref=? AND day<=? ORDER BY day DESC LIMIT 1');
  return (db.prepare('SELECT * FROM social_accounts ORDER BY platform, name COLLATE NOCASE').all() as Row[]).map(a => {
    const before = past.get(a.connection_id, a.ref, weekAgo) as Row | undefined, it = findItem(items, a);
    return { connectionId: a.connection_id, ref: a.ref, platform: a.platform, name: a.name, handle: a.handle, url: a.url,
      followers: a.followers, posts: a.posts, views: a.views, recent: JSON.parse(a.recent) as Recent[], syncedAt: a.synced_at,
      change7d: before && a.followers != null ? a.followers - before.followers : null, linkedItem: it ? { id: it.id, name: it.name } : null };
  });
}

// ---------- routes ----------
type OAuthState = { provider: ProviderId; verifier: string; redirectUri: string; expires: number; page?: string; done?: (t: Tokens) => Promise<void> };
const states = new Map<string, OAuthState>();
export const redirectUriFor = (c: any) => `${publicOrigin(c)}/api/social/callback`;

function remember(st: Omit<OAuthState, 'expires'>) {
  const state = randomBytes(24).toString('base64url');
  for (const [k, v] of states) if (v.expires < Date.now()) states.delete(k);
  states.set(state, { ...st, expires: Date.now() + 10 * 60_000 });
  return state;
}
const googleUrl = (clientId: string, redirectUri: string, scopes: string[], state: string, verifier: string) =>
  `${URLS.googleAuth}?${new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: scopes.join(' '), access_type: 'offline',
    prompt: 'consent select_account', state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' })}`;

// For other features that sign in with the same Google app and come back through /social/callback.
export function googleAuthUrl(c: any, scopes: string[], page: string, done: (t: Tokens) => Promise<void>): string | null {
  const app = appFor('google'); if (!app) return null;
  const verifier = randomBytes(32).toString('base64url'), redirectUri = redirectUriFor(c);
  return googleUrl(app.clientId, redirectUri, scopes, remember({ provider: 'google', verifier, redirectUri, page, done }), verifier);
}

// Public: the provider redirects the browser here. The session cookie is SameSite=Strict and won't arrive,
// so the one-time `state` (created by a signed-in /start call) is what proves the request.
export function socialPublicRoutes(api: Hono<{ Variables: { auth: Auth } }>) {
  api.get('/social/callback', async c => {
    const q = c.req.query(), st = states.get(q.state ?? '');
    if (q.state) states.delete(q.state);
    const back = (k: string, v: string) => {
      if (k === 'error') { console.error('[social callback]', v); audit('oauth-callback', 'social.connect-failed', st?.provider ?? '', v); }
      return c.redirect(`${st?.page ?? '/social'}?${k}=${encodeURIComponent(v)}`);
    };
    if (!st || st.expires < Date.now()) return back('error', 'That sign-in link expired or was already used. Start the connection again.');
    if (q.error) return back('error', `${SOCIAL_PROVIDERS[st.provider].name} didn’t grant access: ${q.error_description ?? q.error_reason ?? q.error}`);
    if (!q.code) return back('error', 'No authorization code came back. Try again.');
    try {
      const tokens = await exchangeCode(st.provider, q.code, st.redirectUri, st.verifier);
      if (st.done) { await st.done(tokens); return back('connected', 'gmail'); }
      const id = randomUUID();
      db.prepare('INSERT INTO social_connections(id,provider,label,token_enc,expires_at,connected_at) VALUES(?,?,?,?,?,?)')
        .run(id, st.provider, SOCIAL_PROVIDERS[st.provider].name, encrypt(JSON.stringify(tokens)), tokens.expiresAt ?? null, now());
      audit('you', 'social.connect', id, st.provider);
      const r = await syncConnection(id);
      return r.ok ? back('connected', st.provider) : back('error', `Connected, but the first sync failed: ${r.error}`);
    } catch (e) { return back('error', `Couldn’t finish connecting: ${(e as Error).message}`); }
  });
}

export function socialRoutes(api: Hono<{ Variables: { auth: Auth } }>) {
  const bad = (c: any, m: string, code = 400) => c.json({ error: m }, code);
  api.get('/social', c => {
    const apps = Object.fromEntries((db.prepare('SELECT provider, client_id FROM oauth_apps').all() as Row[]).map(r => [r.provider, r.client_id as string]));
    const conns = (db.prepare('SELECT id,provider,label,expires_at,connected_at,last_sync_at,last_error FROM social_connections ORDER BY connected_at').all() as Row[])
      .map(r => ({ id: r.id, provider: r.provider, label: r.label, connectedAt: r.connected_at, lastSyncAt: r.last_sync_at, lastError: r.last_error,
        expiresAt: (r.provider === 'meta' || r.provider === 'linkedin') && r.expires_at ? new Date(r.expires_at).toISOString() : null, syncing: syncing.has(r.id) }));
    const providers = (Object.keys(SOCIAL_PROVIDERS) as ProviderId[]).map(p => ({ id: p, ...SOCIAL_PROVIDERS[p], configured: !!apps[p],
      clientIdHint: apps[p] ? apps[p].slice(0, 10) + '…' : '' }));
    return c.json({ redirectUri: redirectUriFor(c), providers, connections: conns, accounts: listSocial() });
  });
  api.get('/social/activity', c => {
    const items = (db.prepare('SELECT * FROM social_activity ORDER BY created_at DESC LIMIT 30').all() as Row[])
      .map(r => ({ id: r.id, platform: r.platform, title: r.title, detail: r.detail, url: r.url, seen: !!r.seen, createdAt: r.created_at }));
    const unseen = (db.prepare('SELECT COUNT(*) n FROM social_activity WHERE seen=0').get() as Row).n as number;
    return c.json({ unseen, items });
  });
  api.post('/social/activity/read', c => {
    db.prepare('UPDATE social_activity SET seen=1 WHERE seen=0').run();
    return c.json({ ok: true });
  });
  api.put('/social/:provider/app', sessionOnly, async c => {
    const p = c.req.param('provider'); if (!isProvider(p)) return bad(c, 'Unknown provider', 404);
    const b = z.object({ clientId: z.string().trim().min(5).max(300), clientSecret: z.string().trim().min(5).max(300) }).safeParse(await c.req.json().catch(() => null));
    if (!b.success) return bad(c, 'Paste both the client ID (App ID) and the client secret (App secret)');
    db.prepare('INSERT INTO oauth_apps(provider,client_id,secret_enc,updated_at) VALUES(?,?,?,?) ON CONFLICT(provider) DO UPDATE SET client_id=excluded.client_id,secret_enc=excluded.secret_enc,updated_at=excluded.updated_at')
      .run(p, b.data.clientId, encrypt(b.data.clientSecret), now());
    audit('you', 'social.app', p); return c.json({ ok: true });
  });
  api.post('/social/:provider/start', sessionOnly, c => {
    const p = c.req.param('provider'); if (!isProvider(p)) return bad(c, 'Unknown provider', 404);
    const app = appFor(p); if (!app) return bad(c, 'Add the app credentials first');
    const verifier = randomBytes(32).toString('base64url'), redirectUri = redirectUriFor(c);
    const state = remember({ provider: p, verifier, redirectUri });
    const scope = SOCIAL_PROVIDERS[p].scopes;
    const url = p === 'google'
      ? googleUrl(app.clientId, redirectUri, scope, state, verifier)
      : p === 'linkedin'
        ? `${URLS.linkedinAuth}?${new URLSearchParams({ response_type: 'code', client_id: app.clientId, redirect_uri: redirectUri, scope: scope.join(' '), state })}`
        : `${URLS.metaAuth}?${new URLSearchParams({ client_id: app.clientId, redirect_uri: redirectUri, response_type: 'code', scope: scope.join(','), state })}`;
    return c.json({ url });
  });
  api.delete('/social/connections/:id', sessionOnly, c => {
    const id = c.req.param('id');
    db.prepare('DELETE FROM social_history WHERE connection_id=?').run(id);
    db.prepare('DELETE FROM social_accounts WHERE connection_id=?').run(id);
    db.prepare('DELETE FROM social_connections WHERE id=?').run(id);
    audit('you', 'social.disconnect', id); return c.json({ ok: true });
  });
  api.post('/social/sync', async c => {
    const out: Record<string, unknown> = {};
    for (const r of db.prepare('SELECT id FROM social_connections').all() as Row[]) out[r.id] = await syncConnection(r.id);
    audit(c.get('auth').actor, 'social.sync'); return c.json(out);
  });
  api.post('/social/add-to-list', async c => {
    const b = z.object({ connectionId: z.string(), ref: z.string() }).safeParse(await c.req.json().catch(() => null));
    if (!b.success) return bad(c, 'connectionId and ref are required');
    const a = db.prepare('SELECT * FROM social_accounts WHERE connection_id=? AND ref=?').get(b.data.connectionId, b.data.ref) as Row | undefined;
    if (!a) return bad(c, 'Account not found', 404);
    if (!db.prepare("SELECT 1 x FROM types WHERE id='social-account'").get()) return bad(c, 'The Social account type was deleted. Recreate it on the Types screen.');
    const id = randomUUID(), ts = now();
    const custom = { platform: a.platform, ...(a.handle ? { handle: a.handle } : {}), ...(a.followers != null ? { followers: String(a.followers) } : {}) };
    db.prepare(`INSERT INTO items(id,type_id,name,link,status,client,priority,tags,notes,custom,next_follow_up,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, 'social-account', `${a.platform} · ${a.handle || a.name}`, a.url, 'Active', '', 'Medium', '[]', '', JSON.stringify(custom), '', ts, ts);
    audit(c.get('auth').actor, 'item.create', id, `from ${a.platform}: ${a.name}`);
    return c.json({ id }, 201);
  });
}

// Shown on Today: connections that failed, will expire within a week, or have new social activity.
export function socialIssues() {
  const soon = Date.now() + 7 * 864e5;
  const connAlerts = (db.prepare('SELECT id,provider,label,last_error,expires_at FROM social_connections').all() as Row[])
    .filter(r => r.last_error || ((r.provider === 'meta' || r.provider === 'linkedin') && r.expires_at && r.expires_at < soon))
    .map(r => ({ provider: 'social', ref: r.id, name: `${SOCIAL_PROVIDERS[r.provider as ProviderId].name}: ${r.label}`,
      detail: r.last_error ? 'Sync failed' : `Access expires ${new Date(r.expires_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}. Reconnect.` }));
  const unseen = (db.prepare('SELECT COUNT(*) n FROM social_activity WHERE seen=0').get() as Row).n as number;
  if (unseen > 0) {
    connAlerts.push({ provider: 'social', ref: 'activity', name: 'Social activity', detail: `${unseen} new update${unseen === 1 ? '' : 's'} on your connected accounts.` });
  }
  return connAlerts;
}
