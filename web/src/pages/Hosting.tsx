import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, RefreshCw, Search } from 'lucide-react';
import { api, type DeployRequest } from '../api';
import { Approvals } from '../Approvals';
import Watch from './Watch';
import { Button, Empty, Input, PageTitle, Select, cx, errMsg } from '../ui';

type Integration = { provider: 'vercel' | 'cloudflare'; name: string; connected: boolean; label: string; lastSyncAt: string | null; lastError: string; warnings: string[]; syncing: boolean };
type Site = { provider: string; ref: string; name: string; kind: string; account: string; url: string; domains: string[]; repo: string; branch: string;
  health: 'ok' | 'failing' | 'building' | 'idle'; detail: string; lastDeployAt: string | null; lastDeployMsg: string; linkedItem: { id: string; name: string } | null };

const help: Record<string, { url: string; steps: string }> = {
  vercel: { url: 'https://vercel.com/account/settings/tokens', steps: 'Create a token with scope set to your account. Tokens can read all teams you belong to.' },
  cloudflare: { url: 'https://dash.cloudflare.com/profile/api-tokens', steps: 'Create a custom token with read access: Zone (Zone), Account (Account Settings), Cloudflare Pages and Workers Scripts.' },
};
const kindLabel: Record<string, string> = { project: 'Project', pages: 'Pages', worker: 'Worker', zone: 'Domain' };
const healthText = { ok: 'Healthy', failing: 'Needs attention', building: 'Building', idle: 'No deploy' } as const;
const dot = { ok: 'bg-pine', failing: 'bg-saffron', building: 'bg-[#4a6fa5]', idle: 'bg-slate/40' } as const;

function ago(iso: string | null) {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`; const h = Math.round(m / 60); if (h < 48) return `${h} h ago`; return `${Math.round(h / 24)} days ago`;
}

export default function Hosting() {
  const qc = useQueryClient(), nav = useNavigate();
  const { data, isLoading } = useQuery({ queryKey: ['hosting'], queryFn: () => api<{ integrations: Integration[]; sites: Site[] }>('/hosting'),
    refetchInterval: q => (q.state.data?.integrations.some(i => i.syncing) ? 2000 : false) });
  const [q, setQ] = useState(''), [prov, setProv] = useState(''), [health, setHealth] = useState('');
  const sync = useMutation({ mutationFn: () => api('/hosting/sync', 'POST'), onSuccess: () => { qc.invalidateQueries({ queryKey: ['hosting'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); } });

  const sites = data?.sites ?? [];
  const shown = useMemo(() => {
    const l = q.trim().toLowerCase();
    return sites.filter(s => (!prov || s.provider === prov) && (!health || s.health === health) && (!l || s.name.toLowerCase().includes(l) || s.domains.some(d => d.toLowerCase().includes(l)) || s.repo.toLowerCase().includes(l)))
      .sort((a, b) => Number(b.health === 'failing') - Number(a.health === 'failing') || a.name.localeCompare(b.name));
  }, [sites, q, prov, health]);
  const failing = sites.filter(s => s.health === 'failing').length, connected = data?.integrations.some(i => i.connected);
  const approvals = useQuery({ queryKey: ['approvals'], queryFn: () => api<DeployRequest[]>('/hosting/redeploys'), refetchInterval: 10_000 });
  const [busy, setBusy] = useState(''), [note, setNote] = useState('');
  const redeploy = async (s: Site) => {
    if (!confirm(`Redeploy ${s.name}?\n\nVercel rebuilds the current live version. Your code doesn’t change, and the site stays up while it builds.`)) return;
    setBusy(s.ref); setNote('');
    try { const r = await api<{ message: string }>('/hosting/redeploy', 'POST', { provider: s.provider, ref: s.ref, confirm: true }); setNote(`${s.name}: ${r.message}`); }
    catch (e) { setNote(`${s.name}: ${errMsg(e)}`); }
    finally { setBusy(''); qc.invalidateQueries({ queryKey: ['approvals'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); setTimeout(() => qc.invalidateQueries({ queryKey: ['hosting'] }), 10_000); }
  };
  const pending = (approvals.data ?? []).filter(r => r.status === 'pending');
  const addToPortfolio = async (s: Site) => { try { const r = await api<{ id: string }>('/hosting/add-to-portfolio', 'POST', { provider: s.provider, ref: s.ref });
    qc.invalidateQueries({ queryKey: ['hosting'] }); qc.invalidateQueries({ queryKey: ['items'] }); nav(`/items?open=${r.id}`); } catch (e) { alert(errMsg(e)); } };

  return (
    <div>
      <PageTitle title="Hosting" sub={!connected ? 'Connect Vercel or Cloudflare to see every site and its deploy status here.'
        : `${sites.length} ${sites.length === 1 ? 'site' : 'sites'}${failing ? ` · ${failing} need${failing === 1 ? 's' : ''} attention` : ' · everything looks healthy'}`}
        action={connected ? <Button onClick={() => sync.mutate()} disabled={sync.isPending || data?.integrations.some(i => i.syncing)}>
          <RefreshCw size={14} className={cx((sync.isPending || data?.integrations.some(i => i.syncing)) && 'animate-spin')} />Sync now</Button> : undefined} />

      <Approvals items={pending} />
      <Watch />
      {note && <p role="status" className="mb-4 rounded-md bg-wash px-3 py-2 text-[13.5px]">{note}</p>}
      <section className="mb-8 divide-y divide-line rounded-lg border border-line bg-paper" aria-label="Connections">
        {data?.integrations.map(i => <Connection key={i.provider} i={i} onChange={() => { qc.invalidateQueries({ queryKey: ['hosting'] }); }} />)}
      </section>

      {connected && (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-72"><Search size={15} className="absolute left-2.5 top-3 text-slate" /><Input className="pl-8" aria-label="Search sites" placeholder="Search name, domain or repo" value={q} onChange={e => setQ(e.target.value)} /></div>
            <Select aria-label="Provider" className="w-auto" value={prov} onChange={e => setProv(e.target.value)}><option value="">All providers</option><option value="vercel">Vercel</option><option value="cloudflare">Cloudflare</option></Select>
            <Select aria-label="Health" className="w-auto" value={health} onChange={e => setHealth(e.target.value)}><option value="">Any health</option>{Object.entries(healthText).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
          </div>
          {isLoading ? <p className="text-slate">Loading…</p> : !sites.length ? <Empty>Connected. The first sync is running; sites appear here in a few seconds.</Empty> : !shown.length ? <Empty>No sites match these filters.</Empty> : (
            <div className="overflow-x-auto rounded-lg border border-line bg-paper">
              <table className="w-full min-w-[960px] text-left">
                <thead><tr className="border-b border-line text-[12.5px] text-slate">{['Site', 'Health', 'Domain', 'Last deploy', 'Portfolio', ''].map(h => <th key={h} className="px-3 py-2.5 font-medium">{h}</th>)}</tr></thead>
                <tbody>{shown.map(s => (
                  <tr key={s.provider + s.ref} className="border-b border-line align-top last:border-0 hover:bg-chalk">
                    <td className="px-3 py-2.5"><div className="font-medium">{s.name}</div>
                      <div className="text-[12.5px] text-slate">{s.provider === 'vercel' ? 'Vercel' : 'Cloudflare'} · {kindLabel[s.kind]}{s.account ? ` · ${s.account}` : ''}</div></td>
                    <td className="px-3 py-2.5"><span className="flex items-center gap-2"><span className={cx('size-2 rounded-full', dot[s.health])} aria-hidden />{healthText[s.health]}</span>
                      {s.health !== 'ok' && <div className="text-[12.5px] text-slate">{s.detail}</div>}</td>
                    <td className="px-3 py-2.5">{s.url ? <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:text-pine hover:underline">{s.domains[0] ?? s.url}<ExternalLink size={12} /></a> : <span className="text-slate">None</span>}
                      {s.domains.length > 1 && <div className="text-[12.5px] text-slate">+{s.domains.length - 1} more</div>}</td>
                    <td className="max-w-[260px] px-3 py-2.5"><div>{ago(s.lastDeployAt)}</div>{(s.lastDeployMsg || s.branch) && <div className="truncate text-[12.5px] text-slate" title={s.lastDeployMsg}>{[s.branch, s.lastDeployMsg].filter(Boolean).join(' · ')}</div>}</td>
                    <td className="px-3 py-2.5">{s.linkedItem ? <button className="cursor-pointer text-pine hover:underline" onClick={() => nav(`/items?open=${s.linkedItem!.id}`)}>{s.linkedItem.name}</button>
                      : s.url ? <Button variant="ghost" className="-ml-3" onClick={() => addToPortfolio(s)}>Add to portfolio</Button> : <span className="text-slate">None</span>}</td>
                    <td className="px-3 py-2 text-right">{s.provider === 'vercel' && s.kind === 'project' && s.health !== 'idle' &&
                      <Button onClick={() => redeploy(s)} disabled={busy === s.ref || s.health === 'building'}>{busy === s.ref ? 'Starting…' : s.health === 'building' ? 'Building' : 'Redeploy'}</Button>}</td>
                  </tr>))}</tbody>
              </table>
            </div>)}
        </>)}
    </div>
  );
}

function Connection({ i, onChange }: { i: Integration; onChange: () => void }) {
  const [token, setToken] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [open, setOpen] = useState(false);
  const connect = async (e: React.FormEvent) => { e.preventDefault(); setErr(''); setBusy(true);
    try { await api(`/hosting/${i.provider}/token`, 'PUT', { token }); setToken(''); setOpen(false); onChange(); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); } };
  const disconnect = async () => { if (!confirm(`Disconnect ${i.name}? Its synced sites are removed from the CRM. Nothing changes on ${i.name}.`)) return; await api(`/hosting/${i.provider}`, 'DELETE'); onChange(); };
  return (
    <div className="px-5 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[160px] flex-1">
          <div className="font-semibold">{i.name}</div>
          <div className="text-[13px] text-slate">{i.connected ? (i.syncing ? 'Syncing…' : `Connected${i.label ? ` as ${i.label}` : ''} · synced ${ago(i.lastSyncAt)}`) : 'Not connected'}</div>
        </div>
        {i.connected ? <><Button variant="ghost" onClick={() => setOpen(!open)}>Replace token</Button><Button variant="danger" onClick={disconnect}>Disconnect</Button></>
          : <Button variant="primary" onClick={() => setOpen(!open)}>Connect</Button>}
      </div>
      {i.lastError && <p role="alert" className="mt-2 text-[13px] text-brick">{i.lastError}</p>}
      {i.warnings.length > 0 && <details className="mt-2 text-[13px] text-slate"><summary className="cursor-pointer">Some data couldn’t be read ({i.warnings.length})</summary>
        <ul className="mt-1 list-disc pl-5">{i.warnings.map(w => <li key={w}>{w}</li>)}</ul><p className="mt-1">This usually means the token is missing a read permission.</p></details>}
      {open && (
        <form onSubmit={connect} className="mt-3 max-w-xl space-y-2">
          <p className="text-[13px] text-slate">{help[i.provider].steps} <a className="text-pine underline" href={help[i.provider].url} target="_blank" rel="noopener noreferrer">Open {i.name} tokens</a>. The token is encrypted on this computer and only used to read.</p>
          <div className="flex gap-2"><Input type="password" aria-label={`${i.name} API token`} autoComplete="off" placeholder="Paste API token" value={token} onChange={e => setToken(e.target.value)} required />
            <Button variant="primary" disabled={busy}>{busy ? 'Checking…' : 'Save'}</Button></div>
          {err && <p role="alert" className="text-brick">{err}</p>}
        </form>)}
    </div>
  );
}
