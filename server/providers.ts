// Read-only adapters. Each returns normalized sites plus warnings for parts it could not read.
export type Health = 'ok' | 'failing' | 'building' | 'idle';
export type Site = {
  ref: string; name: string; kind: 'project' | 'pages' | 'worker' | 'zone'; account: string; url: string; domains: string[];
  repo: string; branch: string; health: Health; detail: string; lastDeployAt: string | null; lastDeployMsg: string;
};
export type SyncResult = { sites: Site[]; warnings: string[]; label: string };

const VERCEL = process.env.VERCEL_API ?? 'https://api.vercel.com';
const CF = process.env.CLOUDFLARE_API ?? 'https://api.cloudflare.com/client/v4';
const host = (u: string) => { try { return new URL(/^https?:/.test(u) ? u : 'https://' + u).hostname.replace(/^www\./, ''); } catch { return ''; } };
export { host };

async function get(base: string, path: string, token: string): Promise<any> {
  const r = await fetch(base + path, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
  if (r.status === 429) throw new Error('Rate limited by the provider. Try again in a few minutes.');
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = body?.error?.message ?? body?.errors?.[0]?.message ?? `HTTP ${r.status}`;
    throw Object.assign(new Error(msg), { status: r.status });
  }
  return body;
}

// ---------- Vercel ----------
const vState = (s?: string): { health: Health; detail: string } => {
  switch (s) {
    case 'READY': return { health: 'ok', detail: 'Ready' };
    case 'ERROR': return { health: 'failing', detail: 'Last production build failed' };
    case 'CANCELED': return { health: 'idle', detail: 'Last build was canceled' };
    case 'BUILDING': case 'QUEUED': case 'INITIALIZING': return { health: 'building', detail: 'Building' };
    default: return { health: 'idle', detail: 'No production deployment' };
  }
};
export async function verifyVercel(token: string) {
  const u = await get(VERCEL, '/v2/user', token);
  return u.user?.username ?? u.user?.email ?? 'Vercel';
}
export async function syncVercel(token: string): Promise<SyncResult> {
  const label = await verifyVercel(token), warnings: string[] = [], sites: Site[] = [];
  const scopes: { id?: string; name: string }[] = [{ name: label }];
  try { for (const t of (await get(VERCEL, '/v2/teams?limit=100', token)).teams ?? []) scopes.push({ id: t.id, name: t.name ?? t.slug }); }
  catch (e) { warnings.push(`Teams: ${(e as Error).message}`); }
  const seen = new Set<string>();
  for (const sc of scopes) {
    try {
      let until: number | undefined;
      for (let page = 0; page < 30; page++) {
        const q = new URLSearchParams({ limit: '100' }); if (sc.id) q.set('teamId', sc.id); if (until) q.set('until', String(until));
        const res = await get(VERCEL, `/v9/projects?${q}`, token);
        for (const p of res.projects ?? []) {
          if (seen.has(p.id)) continue; seen.add(p.id);
          const prod = p.targets?.production, dep = p.latestDeployments?.[0];
          const st = vState(prod?.readyState);
          const aliases: string[] = (prod?.alias ?? []);
          const custom = aliases.filter(a => !a.endsWith('.vercel.app'));
          const domains = custom.length ? custom : aliases.length ? aliases : dep?.url ? [dep.url] : [];
          const m = prod?.meta ?? dep?.meta ?? {};
          sites.push({ ref: p.id, name: p.name, kind: 'project', account: sc.name, url: domains[0] ? `https://${domains[0]}` : '', domains,
            repo: p.link?.org && p.link?.repo ? `${p.link.org}/${p.link.repo}` : '', branch: m.githubCommitRef ?? p.link?.productionBranch ?? '',
            health: st.health, detail: st.detail, lastDeployAt: prod?.createdAt ? new Date(prod.createdAt).toISOString() : null,
            lastDeployMsg: String(m.githubCommitMessage ?? '').split('\n')[0].slice(0, 160) });
        }
        until = res.pagination?.next; if (!until) break;
      }
    } catch (e) { warnings.push(`${sc.name}: ${(e as Error).message}`); }
  }
  if (!sites.length && warnings.length) throw new Error(warnings[0]);
  return { sites, warnings, label };
}

// Redeploy the project's current production deployment (same source, fresh build). The only write the CRM makes to a host.
export async function redeployVercel(token: string, projectId: string, name: string, account: string): Promise<{ id: string; url: string; inspectUrl: string }> {
  let teamId: string | undefined;
  try { teamId = ((await get(VERCEL, '/v2/teams?limit=100', token)).teams ?? []).find((t: any) => (t.name ?? t.slug) === account)?.id; } catch { /* personal scope */ }
  const scope = teamId ? `&teamId=${encodeURIComponent(teamId)}` : '';
  const list = await get(VERCEL, `/v6/deployments?projectId=${encodeURIComponent(projectId)}&target=production&state=READY&limit=1${scope}`, token);
  const from = list.deployments?.[0]?.uid;
  if (!from) throw new Error('This project has no finished production deployment to redeploy.');
  const r = await fetch(`${VERCEL}/v13/deployments?forceNew=1${scope}`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, project: name, deploymentId: from, target: 'production', meta: { action: 'redeploy', source: 'shivam-crm' } }),
    signal: AbortSignal.timeout(30_000),
  });
  const body: any = await r.json().catch(() => ({}));
  if (r.status === 429) throw new Error('Rate limited by Vercel. Try again in a few minutes.');
  if (!r.ok) throw Object.assign(new Error(body?.error?.message ?? `HTTP ${r.status}`), { status: r.status });
  return { id: body.id, url: body.url ? `https://${body.url}` : '', inspectUrl: body.inspectorUrl ?? '' };
}

// ---------- Cloudflare ----------
export async function verifyCloudflare(token: string) {
  const r = await get(CF, '/user/tokens/verify', token);
  if (r.result?.status !== 'active') throw new Error('This token is not active.');
  return 'Cloudflare';
}
async function cfPaged(path: string, token: string, perPage = 50): Promise<any[]> {
  const out: any[] = [];
  for (let page = 1; page <= 40; page++) {
    const r = await get(CF, `${path}${path.includes('?') ? '&' : '?'}per_page=${perPage}&page=${page}`, token);
    out.push(...(r.result ?? [])); if (page >= (r.result_info?.total_pages ?? 1)) break;
  }
  return out;
}
export async function syncCloudflare(token: string): Promise<SyncResult> {
  const label = await verifyCloudflare(token), warnings: string[] = [], sites: Site[] = [];
  let accounts: any[] = [];
  try { accounts = await cfPaged('/accounts', token); } catch (e) { warnings.push(`Accounts: ${(e as Error).message}`); }
  try {
    for (const z of await cfPaged('/zones', token)) {
      const active = z.status === 'active' && !z.paused;
      sites.push({ ref: z.id, name: z.name, kind: 'zone', account: z.account?.name ?? '', url: `https://${z.name}`, domains: [z.name], repo: '', branch: '',
        health: active ? 'ok' : 'failing', detail: z.paused ? 'Cloudflare is paused for this domain' : active ? 'Active' : `Zone is ${z.status}`, lastDeployAt: null, lastDeployMsg: '' });
    }
  } catch (e) { warnings.push(`Domains: ${(e as Error).message}`); }
  for (const a of accounts) {
    try {
      for (const p of await cfPaged(`/accounts/${a.id}/pages/projects`, token, 10)) {
        const d = p.latest_deployment, status = d?.latest_stage?.status;
        const health: Health = !d ? 'idle' : status === 'failure' ? 'failing' : status === 'active' ? 'building' : status === 'success' ? 'ok' : 'idle';
        const domains: string[] = p.domains?.length ? p.domains : p.subdomain ? [p.subdomain] : [];
        const custom = domains.filter(x => !x.endsWith('.pages.dev'));
        const dm = d?.deployment_trigger?.metadata ?? {};
        sites.push({ ref: p.id, name: p.name, kind: 'pages', account: a.name, url: (custom[0] ?? domains[0]) ? `https://${custom[0] ?? domains[0]}` : '',
          domains: custom.length ? custom : domains, repo: p.source?.config ? `${p.source.config.owner}/${p.source.config.repo_name}` : '', branch: dm.branch ?? p.production_branch ?? '',
          health, detail: !d ? 'No deployments yet' : status === 'failure' ? 'Last deployment failed' : status === 'active' ? 'Deploying' : 'Deployed',
          lastDeployAt: d?.created_on ?? null, lastDeployMsg: String(dm.commit_message ?? '').split('\n')[0].slice(0, 160) });
      }
    } catch (e) { warnings.push(`Pages (${a.name}): ${(e as Error).message}`); }
    try {
      const w = (await get(CF, `/accounts/${a.id}/workers/scripts`, token)).result ?? [];
      for (const s of w) sites.push({ ref: `${a.id}:${s.id}`, name: s.id, kind: 'worker', account: a.name, url: '', domains: [], repo: '', branch: '',
        health: 'ok', detail: 'Deployed', lastDeployAt: s.modified_on ?? null, lastDeployMsg: '' });
    } catch (e) { warnings.push(`Workers (${a.name}): ${(e as Error).message}`); }
  }
  if (!sites.length && warnings.length) throw new Error(warnings[0]);
  return { sites, warnings, label };
}

export const providers = {
  vercel: { name: 'Vercel', sync: syncVercel },
  cloudflare: { name: 'Cloudflare', sync: syncCloudflare },
} as const;
export type ProviderId = keyof typeof providers;
