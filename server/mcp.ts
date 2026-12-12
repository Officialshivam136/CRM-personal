// Shivam-CRM MCP server (stdio). It talks to the running CRM over HTTP with a scoped API key,
// so every permission check and audit entry happens in the CRM itself.
//   CRM_API_KEY=scrm_...  [CRM_URL=http://localhost:3100]  npx tsx server/mcp.ts
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const BASE = (process.env.CRM_URL ?? 'http://localhost:3100').replace(/\/$/, '');
const KEY = process.env.CRM_API_KEY;
if (!KEY?.startsWith('scrm_')) {
  console.error('CRM_API_KEY is missing. Create a key in Shivam-CRM under Claude access and set CRM_API_KEY.');
  process.exit(1);
}

async function crm(path: string, method = 'GET', body?: unknown): Promise<any> {
  let r: Response;
  try {
    r = await fetch(BASE + '/api' + path, { method, headers: { Authorization: `Bearer ${KEY}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined });
  } catch { throw new Error(`Can't reach Shivam-CRM at ${BASE}. Start it with "npm start" in D:\\CRM.`); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(r.status === 401 ? 'The API key was rejected. It may have been revoked.' : (data.error ?? `Request failed (${r.status})`));
  return data;
}
const ok = (v: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(v, null, 2) }] });
const wrap = <A,>(fn: (a: A) => Promise<unknown>) => async (a: A) => {
  try { return ok(await fn(a)); } catch (e) { return { isError: true, content: [{ type: 'text' as const, text: (e as Error).message }] }; }
};
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const readOnly = { readOnlyHint: true, openWorldHint: false };
const writes = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

const server = new McpServer({ name: 'shivam-crm', version: '0.1.0' });

server.registerTool('crm_dashboard', {
  title: 'Today dashboard',
  description: 'What needs attention now: overdue and due-today follow-ups and invoices, the next 7 days, unpaid invoice totals per currency, stage counts per type, and items in Attention.',
  inputSchema: {}, annotations: readOnly,
}, wrap(async () => crm('/dashboard')));

server.registerTool('crm_list_types', {
  title: 'List item types',
  description: 'Item types with their ordered stages (valid status values) and custom field definitions. Call this before creating or moving items.',
  inputSchema: {}, annotations: readOnly,
}, wrap(async () => crm('/types')));

server.registerTool('crm_list_items', {
  title: 'List items',
  description: 'List portfolio items (websites, deployed sites, agents, and any custom types). Filter by type id, status, or a text search over name, client and tags. Returns a summary; use crm_get_item for notes, communication log and invoices.',
  inputSchema: { type: z.string().optional().describe('Type id, e.g. "deployed-site"'), status: z.string().optional(), query: z.string().optional().describe('Matches name, client or tag') },
  annotations: readOnly,
}, wrap(async ({ type, status, query }: { type?: string; status?: string; query?: string }) => {
  const p = new URLSearchParams(); if (type) p.set('type', type); if (status) p.set('status', status); if (query) p.set('q', query);
  const [items, types] = await Promise.all([crm('/items?' + p), crm('/types')]);
  const names = Object.fromEntries(types.map((t: any) => [t.id, t.name]));
  return items.map((i: any) => ({ id: i.id, name: i.name, type: names[i.typeId] ?? i.typeId, typeId: i.typeId, status: i.status, client: i.client,
    priority: i.priority, tags: i.tags, nextFollowUp: i.nextFollowUp, link: i.link, updatedAt: i.updatedAt }));
}));

server.registerTool('crm_get_item', {
  title: 'Get one item',
  description: 'Full detail for one item: fields, notes, custom fields, communication log and invoices.',
  inputSchema: { id: z.string() }, annotations: readOnly,
}, wrap(async ({ id }: { id: string }) => crm(`/items/${encodeURIComponent(id)}`)));

server.registerTool('crm_list_hosting', {
  title: 'List hosted sites',
  description: 'Sites synced from Vercel and Cloudflare: health (ok, failing, building, idle), production domains, repo, last deploy time and commit message, and the portfolio item each one is linked to. Read-only. Use crm_sync_hosting to refresh first if the data looks old.',
  inputSchema: { provider: z.enum(['vercel', 'cloudflare']).optional(), health: z.enum(['ok', 'failing', 'building', 'idle']).optional(), query: z.string().optional().describe('Matches name or domain') },
  annotations: readOnly,
}, wrap(async ({ provider, health, query }: { provider?: string; health?: string; query?: string }) => {
  const r = await crm('/hosting'); const q = query?.toLowerCase();
  return { connections: r.integrations.map((i: any) => ({ provider: i.provider, connected: i.connected, lastSyncAt: i.lastSyncAt, lastError: i.lastError, warnings: i.warnings })),
    sites: r.sites.filter((s: any) => (!provider || s.provider === provider) && (!health || s.health === health) &&
      (!q || s.name.toLowerCase().includes(q) || s.domains.some((d: string) => d.toLowerCase().includes(q)))) };
}));

server.registerTool('crm_sync_hosting', {
  title: 'Refresh hosting data',
  description: 'Pull the latest projects, domains and deploy status from Vercel and Cloudflare into the CRM. Read-only toward the providers. Needs a key with "Read and update" access. Can take several seconds.',
  inputSchema: { provider: z.enum(['vercel', 'cloudflare']).optional() }, annotations: { ...writes, idempotentHint: true, openWorldHint: true },
}, wrap(async ({ provider }: { provider?: string }) => crm('/hosting/sync' + (provider ? '?provider=' + provider : ''), 'POST')));

server.registerTool('crm_request_redeploy', {
  title: 'Request a Vercel redeploy',
  description: 'Ask to redeploy a Vercel project (rebuilds its current production deployment; no code changes). This does NOT deploy by itself: it files a request that the person must approve in Shivam-CRM (Hosting page or Today). Tell the person the project name and that it is waiting for their approval, then check with crm_get_deploy_request. Needs a key with "Read and update" access. Vercel projects only.',
  inputSchema: { site: z.string().describe('Project name or domain, e.g. "vihara-in" (must match exactly one site)') },
  annotations: { ...writes, openWorldHint: false },
}, wrap(async ({ site }: { site: string }) => {
  const q = site.trim().toLowerCase();
  const sites = (await crm('/hosting')).sites.filter((s: any) => s.provider === 'vercel');
  let hits = sites.filter((s: any) => s.name.toLowerCase() === q || s.domains.some((d: string) => d.toLowerCase() === q));
  if (!hits.length) hits = sites.filter((s: any) => s.name.toLowerCase().includes(q) || s.domains.some((d: string) => d.toLowerCase().includes(q)));
  if (hits.length !== 1) throw new Error(hits.length ? `"${site}" matches ${hits.length} sites: ${hits.map((s: any) => s.name).join(', ')}. Use the exact name.` : `No Vercel site matches "${site}".`);
  return crm('/hosting/redeploy', 'POST', { provider: 'vercel', ref: hits[0].ref });
}));

server.registerTool('crm_get_deploy_request', {
  title: 'Check a redeploy request',
  description: 'Status of redeploy requests: pending (waiting for the person to approve), done, failed, rejected or expired. Give a request id from crm_request_redeploy, or omit it to list the most recent requests. Read-only.',
  inputSchema: { id: z.string().optional() }, annotations: readOnly,
}, wrap(async ({ id }: { id?: string }) => crm(id ? `/hosting/redeploys/${encodeURIComponent(id)}` : '/hosting/redeploys')));

server.registerTool('crm_list_social', {
  title: 'List connected social accounts',
  description: 'Live data from connected YouTube channels, Facebook Pages and Instagram business accounts: followers, 7-day follower change, post and view counts, and the 5 most recent posts with their engagement. Read-only.',
  inputSchema: { platform: z.enum(['YouTube', 'Facebook', 'Instagram']).optional() }, annotations: readOnly,
}, wrap(async ({ platform }: { platform?: string }) => {
  const r = await crm('/social');
  return { connections: r.connections.map((x: any) => ({ provider: x.provider, label: x.label, lastSyncAt: x.lastSyncAt, lastError: x.lastError, expiresAt: x.expiresAt })),
    accounts: r.accounts.filter((a: any) => !platform || a.platform === platform) };
}));

server.registerTool('crm_sync_social', {
  title: 'Refresh social data',
  description: 'Pull the latest followers and recent posts from connected social accounts. Read-only toward the platforms. Needs a key with "Read and update" access.',
  inputSchema: {}, annotations: { ...writes, idempotentHint: true, openWorldHint: true },
}, wrap(async () => crm('/social/sync', 'POST')));

server.registerTool('crm_create_item', {
  title: 'Create item',
  description: 'Create a portfolio item. Needs a key with "Read and update" access. status must be a stage of the type (see crm_list_types); it defaults to the first stage.',
  inputSchema: { typeId: z.string(), name: z.string().min(1), status: z.string().optional(), link: z.string().url().optional(), client: z.string().optional(),
    priority: z.enum(['Low', 'Medium', 'High']).optional(), tags: z.array(z.string()).optional(), notes: z.string().optional(), nextFollowUp: date.optional() },
  annotations: writes,
}, wrap(async (a: Record<string, unknown>) => crm('/items', 'POST', a)));

server.registerTool('crm_update_item', {
  title: 'Update item',
  description: 'Change fields on an item: status, notes, client, priority, tags, link, nextFollowUp (YYYY-MM-DD, or "" to clear). Only the fields you pass change. Needs a key with "Read and update" access. This tool cannot delete items.',
  inputSchema: { id: z.string(), name: z.string().min(1).optional(), status: z.string().optional(), link: z.string().optional(), client: z.string().optional(),
    priority: z.enum(['Low', 'Medium', 'High']).optional(), tags: z.array(z.string()).optional(), notes: z.string().optional(),
    nextFollowUp: z.union([date, z.literal('')]).optional(), custom: z.record(z.string(), z.string()).optional().describe('Replaces all custom fields; fetch the item first and send the full set') },
  annotations: { ...writes, idempotentHint: true },
}, wrap(async ({ id, ...rest }: { id: string } & Record<string, unknown>) => crm(`/items/${encodeURIComponent(id)}`, 'PATCH', rest)));

server.registerTool('crm_log_communication', {
  title: 'Log a call, email or meeting',
  description: 'Add a dated communication entry to an item. Needs a key with "Read and update" access.',
  inputSchema: { id: z.string(), kind: z.enum(['Call', 'Email', 'Meeting']), text: z.string().min(1), date: date.optional().describe('Defaults to today') },
  annotations: writes,
}, wrap(async ({ id, ...rest }: { id: string } & Record<string, unknown>) => crm(`/items/${encodeURIComponent(id)}/comms`, 'POST', rest)));

await server.connect(new StdioServerTransport());
console.error(`shivam-crm MCP ready (${BASE})`);
