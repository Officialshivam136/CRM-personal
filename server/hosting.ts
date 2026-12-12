import { Hono } from 'hono';
import { z } from 'zod';
import { db } from './db.ts';
import { decrypt, encrypt } from './secret.ts';
import { audit, sessionOnly, type Auth } from './auth.ts';
import { host, providers, redeployVercel, type ProviderId } from './providers.ts';
import { randomUUID } from 'node:crypto';

type Row = Record<string, any>;
const now = () => new Date().toISOString();
const syncing = new Set<string>();
const isProvider = (p: string): p is ProviderId => p in providers;

export async function syncProvider(p: ProviderId): Promise<{ ok: boolean; error?: string }> {
  const row = db.prepare('SELECT token_enc FROM integrations WHERE provider=?').get(p) as Row | undefined;
  if (!row || syncing.has(p)) return { ok: false, error: row ? 'Already syncing' : 'Not connected' };
  syncing.add(p);
  try {
    const res = await providers[p].sync(decrypt(row.token_enc));
    const ts = now();
    db.exec('BEGIN');
    try {
      const up = db.prepare(`INSERT INTO hosted_sites(provider,ref,name,kind,account,url,domains,repo,branch,health,detail,last_deploy_at,last_deploy_msg,synced_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(provider,ref) DO UPDATE SET name=excluded.name,kind=excluded.kind,account=excluded.account,url=excluded.url,
        domains=excluded.domains,repo=excluded.repo,branch=excluded.branch,health=excluded.health,detail=excluded.detail,last_deploy_at=excluded.last_deploy_at,
        last_deploy_msg=excluded.last_deploy_msg,synced_at=excluded.synced_at`);
      for (const s of res.sites) up.run(p, s.ref, s.name, s.kind, s.account, s.url, JSON.stringify(s.domains), s.repo, s.branch, s.health, s.detail, s.lastDeployAt, s.lastDeployMsg, ts);
      // Drop sites that vanished, unless a part of the sync failed (then we can't be sure they're gone).
      if (!res.warnings.length) db.prepare('DELETE FROM hosted_sites WHERE provider=? AND synced_at<>?').run(p, ts);
      db.prepare('UPDATE integrations SET last_sync_at=?, last_error=\'\', warnings=?, label=? WHERE provider=?').run(ts, JSON.stringify(res.warnings), res.label, p);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return { ok: true };
  } catch (e) {
    const msg = (e as any).status === 401 || (e as any).status === 403 ? 'The provider rejected the token. Reconnect with a new one.' : (e as Error).message;
    db.prepare('UPDATE integrations SET last_error=? WHERE provider=?').run(msg.slice(0, 300), p);
    return { ok: false, error: msg };
  } finally { syncing.delete(p); }
}

db.exec(`CREATE TABLE IF NOT EXISTS deploy_requests (
  id TEXT PRIMARY KEY, provider TEXT NOT NULL, ref TEXT NOT NULL, name TEXT NOT NULL, requested_by TEXT NOT NULL,
  status TEXT NOT NULL, created_at TEXT NOT NULL, decided_at TEXT, result TEXT NOT NULL DEFAULT ''
)`);
const REQUEST_TTL = 60 * 60_000, COOLDOWN = 2 * 60_000;
type DeployReq = { id: string; provider: string; ref: string; name: string; requestedBy: string; status: string; createdAt: string; decidedAt: string | null; result: string };
const reqOut = (r: Row): DeployReq => ({ id: r.id, provider: r.provider, ref: r.ref, name: r.name, requestedBy: r.requested_by, status: r.status, createdAt: r.created_at, decidedAt: r.decided_at, result: r.result });

function expireRequests() {
  db.prepare("UPDATE deploy_requests SET status='expired', decided_at=? WHERE status='pending' AND created_at<?").run(now(), new Date(Date.now() - REQUEST_TTL).toISOString());
}
export function pendingDeploys(): DeployReq[] {
  expireRequests();
  return (db.prepare("SELECT * FROM deploy_requests WHERE status='pending' ORDER BY created_at").all() as Row[]).map(reqOut);
}

// Runs the redeploy and records the outcome. `by` is who asked; `approvedBy` is always the person in the app.
async function runRedeploy(site: Row, requestId: string, by: string): Promise<{ ok: boolean; message: string }> {
  const refuse = (message: string) => { db.prepare("UPDATE deploy_requests SET status='failed', decided_at=?, result=? WHERE id=?").run(now(), message, requestId); return { ok: false, message }; };
  const tok = db.prepare('SELECT token_enc FROM integrations WHERE provider=?').get(site.provider) as Row | undefined;
  if (!tok) return refuse(`${providers[site.provider as ProviderId]?.name ?? site.provider} isn’t connected.`);
  const recent = db.prepare("SELECT decided_at FROM deploy_requests WHERE provider=? AND ref=? AND status='done' ORDER BY decided_at DESC LIMIT 1").get(site.provider, site.ref) as Row | undefined;
  if (recent && Date.now() - Date.parse(recent.decided_at) < COOLDOWN) return refuse(`${site.name} was redeployed a moment ago. Wait two minutes.`);
  try {
    const d = await redeployVercel(decrypt(tok.token_enc), site.ref, site.name, site.account);
    const msg = `Redeploy started${d.url ? `: ${d.url}` : ''}`;
    db.prepare("UPDATE deploy_requests SET status='done', decided_at=?, result=? WHERE id=?").run(now(), msg, requestId);
    audit('you', 'hosting.redeploy', site.name, `requested by ${by}`);
    setTimeout(() => void syncProvider(site.provider as ProviderId), 8_000).unref();
    return { ok: true, message: msg };
  } catch (e) {
    const m = (e as any).status === 403 || (e as any).status === 401 ? 'Vercel rejected the token for this project.' : (e as Error).message;
    db.prepare("UPDATE deploy_requests SET status='failed', decided_at=?, result=? WHERE id=?").run(now(), m.slice(0, 300), requestId);
    audit('you', 'hosting.redeploy-failed', site.name, m);
    return { ok: false, message: m };
  }
}

export function startScheduler() {
  const tick = () => { for (const p of Object.keys(providers) as ProviderId[]) void syncProvider(p); };
  setTimeout(tick, 5_000).unref(); setInterval(tick, 15 * 60_000).unref();
}

export function hostingIssues() {
  return (db.prepare("SELECT provider,ref,name,detail FROM hosted_sites WHERE health='failing' ORDER BY name").all() as Row[])
    .map(r => ({ provider: r.provider, ref: r.ref, name: r.name, detail: r.detail }));
}

function listSites() {
  const items = db.prepare("SELECT id,name,link FROM items WHERE link<>''").all() as Row[];
  const byHost = new Map<string, Row>(); for (const i of items) { const h = host(i.link); if (h && !byHost.has(h)) byHost.set(h, i); }
  return (db.prepare('SELECT * FROM hosted_sites ORDER BY name COLLATE NOCASE').all() as Row[]).map(r => {
    const domains: string[] = JSON.parse(r.domains);
    const hit = [...domains, r.url].map(host).filter(Boolean).map(h => byHost.get(h)).find(Boolean);
    return { provider: r.provider, ref: r.ref, name: r.name, kind: r.kind, account: r.account, url: r.url, domains, repo: r.repo, branch: r.branch,
      health: r.health, detail: r.detail, lastDeployAt: r.last_deploy_at, lastDeployMsg: r.last_deploy_msg,
      linkedItem: hit ? { id: hit.id, name: hit.name } : null };
  });
}
export { listSites };

export function hostingRoutes(api: Hono<{ Variables: { auth: Auth } }>) {
  const bad = (c: any, m: string, code = 400) => c.json({ error: m }, code);
  api.get('/hosting', c => {
    const ints = db.prepare('SELECT provider,label,connected_at,last_sync_at,last_error,warnings FROM integrations').all() as Row[];
    const integrations = (Object.keys(providers) as ProviderId[]).map(p => {
      const r = ints.find(x => x.provider === p);
      return { provider: p, name: providers[p].name, connected: !!r, label: r?.label ?? '', lastSyncAt: r?.last_sync_at ?? null,
        lastError: r?.last_error ?? '', warnings: r ? JSON.parse(r.warnings) : [], syncing: syncing.has(p) };
    });
    return c.json({ integrations, sites: listSites() });
  });
  api.put('/hosting/:provider/token', sessionOnly, async c => {
    const p = c.req.param('provider'); if (!isProvider(p)) return bad(c, 'Unknown provider', 404);
    const b = z.object({ token: z.string().trim().min(10).max(500) }).safeParse(await c.req.json().catch(() => null));
    if (!b.success) return bad(c, 'Paste the API token');
    try {
      const { verifyVercel, verifyCloudflare } = await import('./providers.ts');
      const label = await (p === 'vercel' ? verifyVercel : verifyCloudflare)(b.data.token);
      db.prepare(`INSERT INTO integrations(provider,token_enc,label,connected_at) VALUES(?,?,?,?)
        ON CONFLICT(provider) DO UPDATE SET token_enc=excluded.token_enc,label=excluded.label,connected_at=excluded.connected_at,last_error=''`).run(p, encrypt(b.data.token), label, now());
    } catch (e) { return bad(c, `That token didn’t work: ${(e as Error).message}`, 400); }
    audit('you', 'hosting.connect', p);
    void syncProvider(p);
    return c.json({ ok: true });
  });
  api.delete('/hosting/:provider', sessionOnly, c => {
    const p = c.req.param('provider'); if (!isProvider(p)) return bad(c, 'Unknown provider', 404);
    db.prepare('DELETE FROM integrations WHERE provider=?').run(p); db.prepare('DELETE FROM hosted_sites WHERE provider=?').run(p);
    audit('you', 'hosting.disconnect', p); return c.json({ ok: true });
  });
  api.post('/hosting/sync', async c => {
    const only = c.req.query('provider');
    const list = (only ? [only] : Object.keys(providers)).filter(isProvider);
    const results: Record<string, unknown> = {};
    for (const p of list) results[p] = await syncProvider(p);
    audit(c.get('auth').actor, 'hosting.sync', only ?? 'all');
    return c.json(results);
  });
  // Redeploy. From the app (a session) the confirm dialog is the approval, so it runs now.
  // From a Claude key it only files a request; nothing deploys until the person approves it in the app.
  api.post('/hosting/redeploy', async c => {
    const b = z.object({ provider: z.string(), ref: z.string(), confirm: z.literal(true).optional() }).safeParse(await c.req.json().catch(() => null));
    if (!b.success) return bad(c, 'provider and ref are required');
    if (b.data.provider !== 'vercel') return bad(c, 'Redeploy is available for Vercel projects only.');
    const site = db.prepare('SELECT * FROM hosted_sites WHERE provider=? AND ref=?').get(b.data.provider, b.data.ref) as Row | undefined;
    if (!site) return bad(c, 'Site not found', 404);
    const auth = c.get('auth');
    expireRequests();
    const dup = db.prepare("SELECT id FROM deploy_requests WHERE provider=? AND ref=? AND status='pending'").get(site.provider, site.ref) as Row | undefined;
    const id = randomUUID(), ts = now();
    if (auth.scope === 'full') {
      if (!b.data.confirm) return bad(c, 'Confirm the redeploy first.');
      if (dup) db.prepare("UPDATE deploy_requests SET status='rejected', decided_at=?, result='Replaced by a direct redeploy' WHERE id=?").run(ts, dup.id);
      db.prepare('INSERT INTO deploy_requests(id,provider,ref,name,requested_by,status,created_at) VALUES(?,?,?,?,?,?,?)').run(id, site.provider, site.ref, site.name, 'you', 'pending', ts);
      const r = await runRedeploy(site, id, 'you');
      return c.json({ id, status: r.ok ? 'done' : 'failed', message: r.message }, r.ok ? 200 : 502);
    }
    if (dup) return c.json({ id: dup.id, status: 'pending', message: `Already waiting for approval in Shivam-CRM.` }, 200);
    db.prepare('INSERT INTO deploy_requests(id,provider,ref,name,requested_by,status,created_at) VALUES(?,?,?,?,?,?,?)').run(id, site.provider, site.ref, site.name, auth.actor, 'pending', ts);
    audit(auth.actor, 'hosting.redeploy-request', site.name);
    return c.json({ id, status: 'pending', message: `Requested. ${site.name} will redeploy only after you approve it in Shivam-CRM (Hosting page or Today). The request expires in 1 hour.` }, 202);
  });
  api.get('/hosting/redeploys', c => {
    expireRequests();
    return c.json((db.prepare('SELECT * FROM deploy_requests ORDER BY created_at DESC LIMIT 20').all() as Row[]).map(reqOut));
  });
  api.get('/hosting/redeploys/:id', c => {
    expireRequests();
    const r = db.prepare('SELECT * FROM deploy_requests WHERE id=?').get(c.req.param('id')) as Row | undefined;
    return r ? c.json(reqOut(r)) : bad(c, 'Request not found', 404);
  });
  api.post('/hosting/redeploys/:id/approve', sessionOnly, async c => {
    expireRequests();
    const r = db.prepare('SELECT * FROM deploy_requests WHERE id=?').get(c.req.param('id')) as Row | undefined;
    if (!r) return bad(c, 'Request not found', 404);
    if (r.status !== 'pending') return bad(c, `This request is ${r.status}.`, 409);
    const site = db.prepare('SELECT * FROM hosted_sites WHERE provider=? AND ref=?').get(r.provider, r.ref) as Row | undefined;
    if (!site) return bad(c, 'That site no longer exists.', 404);
    const out = await runRedeploy(site, r.id, r.requested_by);
    return c.json({ status: out.ok ? 'done' : 'failed', message: out.message }, out.ok ? 200 : 502);
  });
  api.post('/hosting/redeploys/:id/reject', sessionOnly, c => {
    const res = db.prepare("UPDATE deploy_requests SET status='rejected', decided_at=?, result='Rejected by you' WHERE id=? AND status='pending'").run(now(), c.req.param('id'));
    if (!res.changes) return bad(c, 'No pending request with that id.', 404);
    audit('you', 'hosting.redeploy-reject', c.req.param('id')); return c.json({ ok: true });
  });
  api.post('/hosting/add-to-portfolio', async c => {
    const b = z.object({ provider: z.string(), ref: z.string() }).safeParse(await c.req.json().catch(() => null));
    if (!b.success) return bad(c, 'provider and ref are required');
    const s = db.prepare('SELECT * FROM hosted_sites WHERE provider=? AND ref=?').get(b.data.provider, b.data.ref) as Row | undefined;
    if (!s) return bad(c, 'Site not found', 404);
    const t = (db.prepare("SELECT * FROM types WHERE id='deployed-site'").get() ?? db.prepare('SELECT * FROM types ORDER BY position LIMIT 1').get()) as Row | undefined;
    if (!t) return bad(c, 'Create an item type first');
    const stages: string[] = JSON.parse(t.stages);
    const status = s.health === 'failing' ? (stages.find(x => x === 'Attention') ?? stages[0]) : (stages.find(x => x === 'Live') ?? stages[0]);
    const id = randomUUID(), ts = now();
    db.prepare(`INSERT INTO items(id,type_id,name,link,status,client,priority,tags,notes,custom,next_follow_up,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, t.id, s.name, s.url, status, '', 'Medium', JSON.stringify([s.provider]), '', '{}', '', ts, ts);
    audit(c.get('auth').actor, 'item.create', id, `from ${s.provider}: ${s.name}`);
    return c.json({ id }, 201);
  });
}
