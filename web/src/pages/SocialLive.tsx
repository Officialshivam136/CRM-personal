import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Bell, Check, ChevronDown, Copy, ExternalLink, Mail, RefreshCw } from 'lucide-react';
import { api, fmtDate } from '../api';
import { Button, Input, Label, cx, errMsg } from '../ui';

type Provider = { id: 'google' | 'meta' | 'linkedin'; name: string; covers: string; consoleUrl: string; setup: string; configured: boolean; clientIdHint: string };
type Conn = { id: string; provider: string; label: string; lastSyncAt: string | null; lastError: string; expiresAt: string | null; syncing: boolean };
type Recent = { title: string; url: string; date: string; metric: string };
type Account = { connectionId: string; ref: string; platform: string; name: string; handle: string; url: string; followers: number | null; posts: number | null;
  views: number | null; recent: Recent[]; change7d: number | null; linkedItem: { id: string; name: string } | null };
type ActivityItem = { id: string; platform: string; title: string; detail: string; url: string; seen: boolean; createdAt: string };
type ActivityData = { unseen: number; items: ActivityItem[] };
type Data = { redirectUri: string; providers: Provider[]; connections: Conn[]; accounts: Account[] };

const num = (x: number | null) => (x == null ? '' : x.toLocaleString('en-IN'));
const ago = (iso: string | null) => { if (!iso) return 'never'; const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };

export default function SocialLive() {
  const qc = useQueryClient(), nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const { data } = useQuery({ queryKey: ['social'], queryFn: () => api<Data>('/social'), refetchInterval: q => (q.state.data?.connections.some(c => c.syncing) ? 2000 : false) });
  const activity = useQuery({ queryKey: ['social-activity'], queryFn: () => api<ActivityData>('/social/activity') });
  const [syncing, setSyncing] = useState(false);
  const [notice] = useState(() => sp.get('connected') ? { ok: true, text: `Connected. Your ${sp.get('connected') === 'google' ? 'YouTube' : sp.get('connected') === 'linkedin' ? 'LinkedIn' : 'Meta'} account is below.` }
    : sp.get('error') ? { ok: false, text: sp.get('error')! } : null);
  useEffect(() => { if (sp.has('connected') || sp.has('error')) { const n = new URLSearchParams(sp); n.delete('connected'); n.delete('error'); setSp(n, { replace: true }); } }, []); // eslint-disable-line
  const refresh = () => ['social', 'social-activity', 'items', 'dashboard'].forEach(k => qc.invalidateQueries({ queryKey: [k] }));
  const syncAll = async () => { setSyncing(true); try { await api('/social/sync', 'POST'); } finally { setSyncing(false); refresh(); } };
  const markRead = async () => { await api('/social/activity/read', 'POST'); refresh(); };
  if (!data) return null;
  const connected = data.connections.length > 0;
  const act = activity.data;

  return (
    <section className="mb-10" aria-labelledby="live">
      {notice && <p role="status" className={cx('mb-4 rounded-lg border px-4 py-3', notice.ok ? 'border-pine/30 bg-pine-soft text-pine' : 'border-brick/30 bg-brick-soft text-brick')}>{notice.text}</p>}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id="live" className="text-[15px] font-semibold">Live accounts</h2>
        <div className="flex flex-wrap gap-2">
          <Link to="/mail" className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-paper px-3 text-[13px] font-medium text-pine hover:border-pine">
            <Mail size={14} />LinkedIn &amp; Instagram alerts
          </Link>
          {connected && <Button onClick={syncAll} disabled={syncing}><RefreshCw size={14} className={cx(syncing && 'animate-spin')} />Sync now</Button>}
        </div>
      </div>

      {act && act.items.length > 0 && (
        <div className="mb-5 rounded-lg border border-line bg-paper">
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <span className="flex items-center gap-2 text-[13.5px] font-semibold">
              <Bell size={14} className={act.unseen > 0 ? 'text-saffron' : 'text-slate'} />
              Activity notifications
              {act.unseen > 0 && <span className="rounded-full bg-saffron/15 px-2 py-0.5 text-[11.5px] font-semibold text-saffron">{act.unseen} new</span>}
            </span>
            {act.unseen > 0 && <Button variant="ghost" className="h-7 text-[12.5px]" onClick={markRead}><Check size={13} />Mark all read</Button>}
          </div>
          <ul className="max-h-60 divide-y divide-line overflow-y-auto">
            {act.items.slice(0, 12).map(ev => (
              <li key={ev.id} className={cx('flex items-center gap-3 px-4 py-2.5 text-[13px]', !ev.seen && 'bg-saffron/5')}>
                <span className="shrink-0 rounded-full bg-wash px-2 py-0.5 text-[11px] font-medium text-slate">{ev.platform}</span>
                <span className="min-w-0 flex-1">
                  <span className={cx('block truncate', !ev.seen && 'font-medium')}>{ev.title}</span>
                  {ev.detail && <span className="block truncate text-[12px] text-slate">{ev.detail}</span>}
                </span>
                <span className="shrink-0 text-[12px] text-slate">{ago(ev.createdAt)}</span>
                {ev.url && <a href={ev.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${ev.title}`} className="text-slate hover:text-pine"><ExternalLink size={14} /></a>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {data.accounts.length > 0 && (
        <ul className="mb-5 divide-y divide-line rounded-lg border border-line bg-paper">
          {data.accounts.map(a => <LiveRow key={a.connectionId + a.ref} a={a} onAdd={async () => {
            try { const r = await api<{ id: string }>('/social/add-to-list', 'POST', { connectionId: a.connectionId, ref: a.ref }); refresh(); nav(`/items?open=${r.id}`); } catch (e) { alert(errMsg(e)); } }}
            onOpen={id => nav(`/items?open=${id}`)} />)}
        </ul>)}

      <div className="divide-y divide-line rounded-lg border border-line bg-paper">
        {data.providers.map(p => <ProviderRow key={p.id} p={p} conns={data.connections.filter(c => c.provider === p.id)} redirectUri={data.redirectUri} onChange={refresh} />)}
      </div>
      <p className="mt-2 text-[13px] text-slate">Read-only. Shivam-CRM never posts, comments or changes anything on these accounts. Data refreshes every hour.</p>
    </section>
  );
}

function LiveRow({ a, onAdd, onOpen }: { a: Account; onAdd: () => void; onOpen: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <div className="flex items-start gap-4 px-4 py-3">
        <button className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 text-left disabled:cursor-default" aria-expanded={open} onClick={() => setOpen(!open)} disabled={!a.recent.length}>
          <ChevronDown size={16} className={cx('mt-1 shrink-0 text-slate transition-transform', open && 'rotate-180', !a.recent.length && 'opacity-0')} />
          <span className="min-w-0">
            <span className="block truncate font-medium">{a.name}</span>
            <span className="block truncate text-[13px] text-slate">
              {[a.platform, a.handle && `@${a.handle}`, a.posts != null && `${num(a.posts)} ${a.platform === 'YouTube' ? 'videos' : 'posts'}`, a.views != null && `${num(a.views)} views`].filter(Boolean).join(' · ')}
            </span>
          </span>
        </button>
        <div className="shrink-0 text-right">
          {a.followers == null ? <span className="text-[13px] text-slate">Followers hidden</span> : <>
            <div className="serif text-[24px] leading-none">{num(a.followers)}</div>
            <div className="mt-0.5 whitespace-nowrap text-[12.5px] text-slate">{a.platform === 'YouTube' ? 'subscribers' : 'followers'}
              {a.change7d != null && a.change7d !== 0 && <span className={a.change7d > 0 ? 'text-pine' : 'text-brick'}> · {a.change7d > 0 ? '+' : ''}{num(a.change7d)} this week</span>}</div></>}
        </div>
        <div className="flex w-32 shrink-0 items-center justify-end gap-3 pt-0.5 text-[13px]">
          {a.linkedItem ? <button className="cursor-pointer text-pine hover:underline" onClick={() => onOpen(a.linkedItem!.id)}>In your list</button>
            : <button className="cursor-pointer text-slate underline hover:text-ink" onClick={onAdd}>Add to list</button>}
          {a.url ? <a href={a.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${a.name}`} className="text-slate hover:text-pine"><ExternalLink size={15} /></a> : <span className="w-[15px]" />}
        </div>
      </div>
      {open && (
        <ol className="border-t border-line bg-chalk px-12 py-3">
          {a.recent.map((r, i) => (
            <li key={i} className="flex gap-4 py-1.5">
              <span className="w-24 shrink-0 text-[13px] text-slate">{r.date ? fmtDate(r.date.slice(0, 10)) : ''}</span>
              {r.url ? <a href={r.url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate hover:text-pine hover:underline">{r.title}</a> : <span className="min-w-0 flex-1 truncate">{r.title}</span>}
              <span className="shrink-0 text-[13px] text-slate">{r.metric}</span>
            </li>))}
        </ol>)}
    </li>
  );
}

function ProviderRow({ p, conns, redirectUri, onChange }: { p: Provider; conns: Conn[]; redirectUri: string; onChange: () => void }) {
  const [setup, setSetup] = useState(false), [id, setId] = useState(''), [secret, setSecret] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const saveApp = async (e: React.FormEvent) => { e.preventDefault(); setErr('');
    try { await api(`/social/${p.id}/app`, 'PUT', { clientId: id, clientSecret: secret }); setId(''); setSecret(''); setSetup(false); onChange(); } catch (x) { setErr(errMsg(x)); } };
  const connect = async () => { setBusy(true); setErr(''); try { window.location.href = (await api<{ url: string }>(`/social/${p.id}/start`, 'POST')).url; } catch (x) { setErr(errMsg(x)); setBusy(false); } };
  const disconnect = async (c: Conn) => { if (confirm(`Disconnect ${c.label}? Its synced numbers and history are removed from the CRM. Nothing changes on ${p.name}.`)) { await api(`/social/connections/${c.id}`, 'DELETE'); onChange(); } };
  const localhostWarn = !/^http:\/\/localhost:3100\//.test(redirectUri);

  return (
    <div className="px-5 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[200px] flex-1"><div className="font-semibold">{p.name}</div><div className="text-[13px] text-slate">{p.covers}</div></div>
        {p.configured && <Button variant="ghost" onClick={() => setSetup(!setup)}>App settings</Button>}
        {p.configured ? <Button variant="primary" onClick={connect} disabled={busy}>{conns.length ? 'Connect another account' : 'Connect account'}</Button>
          : <Button variant="primary" onClick={() => setSetup(!setup)}>Set up</Button>}
      </div>
      {conns.length > 0 && (
        <ul className="mt-3 space-y-1.5">{conns.map(c => (
          <li key={c.id} className="flex flex-wrap items-center gap-x-3 text-[13px]">
            <span className="font-medium">{c.label}</span>
            <span className="text-slate">{c.syncing ? 'Syncing…' : `synced ${ago(c.lastSyncAt)}`}{c.expiresAt && ` · access until ${fmtDate(c.expiresAt.slice(0, 10))}`}</span>
            {c.lastError && <span className="text-brick">{c.lastError}</span>}
            <button className="ml-auto cursor-pointer text-slate underline hover:text-brick" onClick={() => disconnect(c)}>Disconnect</button>
          </li>))}</ul>)}
      {err && <p role="alert" className="mt-2 text-[13px] text-brick">{err}</p>}
      {setup && (
        <form onSubmit={saveApp} className="mt-4 max-w-2xl space-y-3 border-t border-line pt-4">
          <p className="text-[13px] leading-relaxed text-slate">{p.setup} <a href={p.consoleUrl} target="_blank" rel="noopener noreferrer" className="text-pine underline">Open the {p.name} developer console</a>.</p>
          <Label text="Redirect address to register">
            <div className="flex gap-2"><Input readOnly value={redirectUri} onFocus={e => e.target.select()} /><Button type="button" onClick={() => navigator.clipboard.writeText(redirectUri)}><Copy size={14} />Copy</Button></div>
          </Label>
          {localhostWarn && <p className="text-[13px] text-saffron">Open Shivam-CRM at http://localhost:3100 before connecting, so this address matches the one you register.</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Label text={p.id === 'meta' ? 'App ID' : 'Client ID'}><Input required autoComplete="off" placeholder={p.clientIdHint} value={id} onChange={e => setId(e.target.value)} /></Label>
            <Label text={p.id === 'meta' ? 'App secret' : 'Client secret'}><Input required type="password" autoComplete="off" value={secret} onChange={e => setSecret(e.target.value)} /></Label>
          </div>
          <p className="text-[12.5px] text-slate">The secret is encrypted on this computer and is never shown again or shared with Claude.</p>
          <div className="flex gap-2"><Button variant="primary">Save app</Button><Button type="button" onClick={() => setSetup(false)}>Cancel</Button></div>
        </form>)}
    </div>
  );
}
