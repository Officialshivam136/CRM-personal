import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy } from 'lucide-react';
import { api, fmtDate, type Business, type Currency, type Key } from '../api';
import { Button, Empty, Input, Label, PageTitle, Select, Textarea, errMsg } from '../ui';

export default function Settings({ tab }: { tab: 'general' | 'access' }) {
  return tab === 'general' ? <General /> : <Access />;
}

function General() {
  const qc = useQueryClient();
  const s = useQuery({ queryKey: ['settings'], queryFn: () => api<{ currency: Currency }>('/settings') });
  const cur = useState(''), nxt = useState(''), [msg, setMsg] = useState('');
  const setCurrency = async (c: string) => { await api('/settings', 'PATCH', { currency: c }); qc.invalidateQueries({ queryKey: ['settings'] }); };
  const changePw = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg('');
    try { await api('/auth/password', 'POST', { current: cur[0], next: nxt[0] }); cur[1](''); nxt[1](''); setMsg('Password changed.'); } catch (x) { setMsg(errMsg(x)); }
  };
  return (
    <div className="max-w-xl">
      <PageTitle title="Settings" />
      <section className="mb-10"><h2 className="mb-3 text-[15px] font-semibold">Currency</h2>
        <Label text="Default for new invoices"><Select value={s.data?.currency ?? 'INR'} onChange={e => setCurrency(e.target.value)} className="max-w-[220px]"><option value="INR">INR (₹)</option><option value="USD">USD ($)</option></Select></Label>
        <p className="mt-2 text-[13px] text-slate">You can still choose INR or USD on each invoice. Totals are never mixed across currencies.</p></section>
      <BusinessDetails />
      <section><h2 className="mb-3 text-[15px] font-semibold">Password</h2>
        <form onSubmit={changePw} className="space-y-3">
          <Label text="Current password"><Input type="password" autoComplete="current-password" value={cur[0]} onChange={e => cur[1](e.target.value)} required /></Label>
          <Label text="New password (10 characters or more)"><Input type="password" autoComplete="new-password" minLength={10} value={nxt[0]} onChange={e => nxt[1](e.target.value)} required /></Label>
          {msg && <p role="status" className="text-[13px] text-slate">{msg}</p>}
          <Button variant="primary">Change password</Button>
        </form></section>
      <TwoFactor />
      <Backups />
      <Calendar />
      <Phone />
    </div>
  );
}

function BusinessDetails() {
  const qc = useQueryClient();
  const saved = useQuery({ queryKey: ['business'], queryFn: () => api<Business>('/business') }).data;
  const [draft, setDraft] = useState<Business | null>(null), [msg, setMsg] = useState('');
  const d = draft ?? saved;
  if (!d) return null;
  const set = (k: keyof Business) => (e: { target: { value: string } }) => { setDraft({ ...d, [k]: e.target.value }); setMsg(''); };
  const save = async (e: React.FormEvent) => { e.preventDefault();
    try { await api('/business', 'PUT', d); await qc.invalidateQueries({ queryKey: ['business'] }); setDraft(null); setMsg('Saved.'); } catch (x) { setMsg(errMsg(x)); } };
  return (
    <section className="mb-10"><h2 className="mb-1 text-[15px] font-semibold">Your business, as printed on invoices</h2>
      <form onSubmit={save} className="space-y-3">
        <Label text="Business or your name"><Input value={d.name} onChange={set('name')} /></Label>
        <Label text="Address"><Textarea rows={2} value={d.address} onChange={set('address')} /></Label>
        <div className="grid grid-cols-2 gap-3"><Label text="Email"><Input value={d.email} onChange={set('email')} /></Label><Label text="Phone"><Input value={d.phone} onChange={set('phone')} /></Label></div>
        <Label text="GSTIN or tax ID"><Input value={d.taxId} onChange={set('taxId')} /></Label>
        <Label text="UPI ID, for a QR code on rupee invoices"><Input placeholder="name@bank" value={d.upi} onChange={set('upi')} /></Label>
        <Label text="Other payment details (bank account)"><Textarea rows={3} value={d.payment} onChange={set('payment')} /></Label>
        <div className="flex items-center gap-3"><Button variant="primary">Save details</Button>{msg && <span role="status" className="text-[13px] text-slate">{msg}</span>}</div>
      </form></section>);
}

type Backup = { folder: string; second: string; last: string; count: number; error: string };
function Backups() {
  const qc = useQueryClient();
  const b = useQuery({ queryKey: ['backups'], queryFn: () => api<Backup>('/backups') }).data;
  const [draft, setDraft] = useState<string | null>(null), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false);
  if (!b) return null;
  const act = async (fn: () => Promise<Backup>, ok: string) => { setBusy(true); setMsg('');
    try { const r = await fn(); qc.setQueryData(['backups'], r); setDraft(null); setMsg(r.error || ok); } catch (x) { setMsg(errMsg(x)); } setBusy(false); };
  return (
    <section className="mt-10"><h2 className="mb-1 text-[15px] font-semibold">Backups</h2>
      <p className="mb-3 text-[13px] text-slate">A copy of your data is saved every day the CRM runs, and the last 14 are kept in <code className="break-all">{b.folder}</code>. {b.last ? `Last backup: ${new Date(b.last).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}.` : 'No backup yet.'}</p>
      {b.error && <p role="alert" className="mb-3 text-[13px] text-brick">{b.error}</p>}
      <form onSubmit={e => { e.preventDefault(); act(() => api<Backup>('/backups/folder', 'PUT', { folder: draft ?? b.second }), 'Saved.'); }} className="space-y-3">
        <Label text="Second folder (another drive or a synced folder), optional"><Input placeholder="E:\\CRM-backups" value={draft ?? b.second} onChange={e => setDraft(e.target.value)} /></Label>
        <p className="text-[13px] text-slate">The first folder is on the same disk as the CRM, so a second place protects you if that disk fails. It gets the database only, not the key file that unlocks connected accounts.</p>
        <div className="flex flex-wrap items-center gap-2"><Button variant="primary" disabled={busy}>Save folder</Button>
          <Button type="button" disabled={busy} onClick={() => act(() => api<Backup>('/backups', 'POST'), 'Backed up.')}>Back up now</Button>
          {msg && <span role="status" className="text-[13px] text-slate">{msg}</span>}</div>
      </form></section>);
}

function Calendar() {
  const qc = useQueryClient();
  const st = useQuery({ queryKey: ['calendar'], queryFn: () => api<{ connected: boolean; googleReady: boolean; at: string; events: number; error: string }>('/calendar'), retry: false }).data;
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  if (!st) return null;
  const act = async (fn: () => Promise<unknown>) => { setBusy(true); setErr(''); try { await fn(); await qc.invalidateQueries({ queryKey: ['calendar'] }); } catch (x) { setErr(errMsg(x)); } setBusy(false); };
  const back = new URLSearchParams(location.search).get('error');
  return (
    <section className="mt-10"><h2 className="mb-1 text-[15px] font-semibold">Google Calendar</h2>
      <p className="mb-3 text-[13px] text-slate">Puts each follow-up in a calendar called “Shivam-CRM” at 10:00, with a reminder on your phone. The CRM can only use calendars it created. Needs the Google Calendar API enabled in your Google project.</p>
      {st.connected ? <div className="flex flex-wrap items-center gap-3">
          <Button disabled={busy} onClick={() => act(() => api('/calendar/sync', 'POST'))}>{busy ? 'Working…' : 'Update now'}</Button>
          <Button disabled={busy} onClick={() => act(() => api('/calendar', 'DELETE'))}>Disconnect</Button>
          <span className="text-[13px] text-slate">{st.events} follow-ups in the calendar. Updates every 5 minutes.</span></div>
        : st.googleReady ? <Button disabled={busy} onClick={() => act(async () => { location.href = (await api<{ url: string }>('/calendar/connect', 'POST')).url; })}>Connect Google Calendar</Button>
        : <p className="text-[13px] text-slate">Add your Google app under Social first.</p>}
      {(err || st.error || back) && <p role="alert" className="mt-2 text-brick">{err || st.error || back}</p>}
    </section>);
}

function Phone() {
  const qc = useQueryClient();
  // Refetched with the two-factor status, which this depends on.
  const st = useQuery({ queryKey: ['2fa', 'phone'], queryFn: () => api<{ on: boolean; twoFactor: boolean }>('/phone'), retry: false }).data;
  const [err, setErr] = useState('');
  if (!st) return null;
  const set = async (on: boolean) => { setErr(''); try { qc.setQueryData(['2fa', 'phone'], await api('/phone', 'PUT', { on })); } catch (x) { setErr(errMsg(x)); } };
  return (
    <section className="mt-10"><h2 className="mb-1 text-[15px] font-semibold">Use on your phone</h2>
      <p className="mb-3 text-[13px] text-slate">Through Tailscale, a private network between your own devices. The vault, mail, access keys and security settings stay on this computer.</p>
      <label className="flex items-center gap-2"><input type="checkbox" checked={st.on} disabled={!st.twoFactor} onChange={e => set(e.target.checked)} />Allow my phone to open the CRM</label>
      {!st.twoFactor && <p className="mt-2 text-[13px] text-slate">Turn on two-factor login above first.</p>}
      {err && <p role="alert" className="mt-2 text-brick">{err}</p>}
      <ol className="mt-3 list-decimal space-y-1 pl-5 text-[13px] text-slate">
        <li>Install Tailscale on this computer and on your phone, and sign in with the same account on both.</li>
        <li>On this computer run <code>tailscale serve --bg 3100</code> and follow its link to allow HTTPS.</li>
        <li>Open the https address it prints on your phone. This computer must be on.</li>
        <li>Never use “tailscale funnel”: that would put the CRM on the public internet.</li>
      </ol></section>);
}

function TwoFactor() {
  const qc = useQueryClient();
  const st = useQuery({ queryKey: ['2fa'], queryFn: () => api<{ enabled: boolean; recoveryLeft: number }>('/2fa') });
  const [setup, setSetup] = useState<{ secret: string; uri: string; qr: string } | null>(null), [codes, setCodes] = useState<string[]>([]);
  const [code, setCode] = useState(''), [pw, setPw] = useState(''), [err, setErr] = useState(''), [off, setOff] = useState(false);
  const done = () => qc.invalidateQueries({ queryKey: ['2fa'] });
  const start = async () => { setErr(''); try { setSetup(await api('/2fa/start', 'POST')); } catch (x) { setErr(errMsg(x)); } };
  const enable = async (e: React.FormEvent) => { e.preventDefault(); setErr('');
    try { const r = await api<{ recoveryCodes: string[] }>('/2fa/enable', 'POST', { code }); setCodes(r.recoveryCodes); setSetup(null); setCode(''); done(); } catch (x) { setErr(errMsg(x)); } };
  const disable = async (e: React.FormEvent) => { e.preventDefault(); setErr('');
    try { await api('/2fa/disable', 'POST', { password: pw, code }); setOff(false); setPw(''); setCode(''); done(); } catch (x) { setErr(errMsg(x)); } };
  return (
    <section className="mt-10"><h2 className="mb-1 text-[15px] font-semibold">Two-factor login</h2>
      <p className="mb-3 text-[13px] text-slate">{st.data?.enabled ? `On. Signing in needs your password and a 6-digit code from your authenticator app. ${st.data.recoveryLeft} recovery codes left.` : 'Off. Turn this on before putting Shivam-CRM on the internet.'}</p>
      {codes.length > 0 && <div role="status" className="mb-4 rounded-lg border border-saffron bg-saffron-soft p-4"><p className="mb-2 font-medium">Save these recovery codes now. Each works once, and they won’t be shown again.</p>
        <code className="grid grid-cols-2 gap-1 text-[14px]">{codes.map(c => <span key={c}>{c}</span>)}</code><Button className="mt-3" onClick={() => setCodes([])}>I’ve saved them</Button></div>}
      {!st.data?.enabled && !setup && <Button variant="primary" onClick={start}>Set up two-factor login</Button>}
      {setup && <form onSubmit={enable} className="space-y-3">
        <p className="text-[13px] text-slate">Scan this with Google Authenticator, Authy or 1Password. Or type the key in by hand.</p>
        <div className="flex flex-wrap items-center gap-4"><div className="size-48 rounded bg-white p-1" dangerouslySetInnerHTML={{ __html: setup.qr }} /><code className="break-all text-[13px]">{setup.secret}</code></div>
        <Label text="6-digit code from the app"><Input inputMode="numeric" autoComplete="one-time-code" className="max-w-[200px]" value={code} onChange={e => setCode(e.target.value)} required /></Label>
        <div className="flex gap-2"><Button variant="primary">Turn on</Button><Button type="button" onClick={() => { setSetup(null); setCode(''); }}>Cancel</Button></div></form>}
      {st.data?.enabled && !off && <Button onClick={() => setOff(true)}>Turn off…</Button>}
      {st.data?.enabled && off && <form onSubmit={disable} className="max-w-sm space-y-3">
        <Label text="Password"><Input type="password" value={pw} onChange={e => setPw(e.target.value)} required /></Label>
        <Label text="Authenticator or recovery code"><Input value={code} onChange={e => setCode(e.target.value)} required /></Label>
        <div className="flex gap-2"><Button variant="danger">Turn off</Button><Button type="button" onClick={() => setOff(false)}>Cancel</Button></div></form>}
      {err && <p role="alert" className="mt-2 text-brick">{err}</p>}
    </section>
  );
}

function Access() {
  const qc = useQueryClient();
  const keys = useQuery({ queryKey: ['keys'], queryFn: () => api<Key[]>('/keys') });
  const log = useQuery({ queryKey: ['audit'], queryFn: () => api<{ id: number; at: string; actor: string; action: string; target: string; detail: string }[]>('/audit') });
  const [name, setName] = useState(''), [scope, setScope] = useState('read'), [fresh, setFresh] = useState('');
  const create = async (e: React.FormEvent) => { e.preventDefault();
    try { const r = await api<{ key: string }>('/keys', 'POST', { name, scope }); setFresh(r.key); setName(''); qc.invalidateQueries({ queryKey: ['keys'] }); } catch (x) { alert(errMsg(x)); } };
  return (
    <div className="max-w-3xl">
      <PageTitle title="Claude access" sub="Give a Claude session its own key to read, or read and update, this CRM. Cards and bank details are never reachable with a key." />
      <form onSubmit={create} className="mb-4 flex flex-wrap items-end gap-2">
        <Label text="Key name" className="min-w-[200px] flex-1"><Input required placeholder="e.g. Claude Code on this laptop" value={name} onChange={e => setName(e.target.value)} /></Label>
        <Label text="Access"><Select value={scope} onChange={e => setScope(e.target.value)}><option value="read">Read only</option><option value="write">Read and update</option></Select></Label>
        <Button variant="primary" className="h-9">Create key</Button>
      </form>
      {fresh && (
        <div role="status" className="mb-6 rounded-lg border border-saffron bg-saffron-soft p-4">
          <p className="mb-2 font-medium">Copy this key now. It won’t be shown again.</p>
          <div className="flex gap-2"><code className="flex-1 overflow-x-auto rounded bg-paper px-3 py-2 text-[13px]">{fresh}</code>
            <Button onClick={() => navigator.clipboard.writeText(fresh)}><Copy size={14} />Copy</Button><Button onClick={() => setFresh('')}>Done</Button></div>
        </div>)}
      {!keys.data?.length ? <Empty>No keys yet.</Empty> : (
        <ul className="mb-10 divide-y divide-line rounded-lg border border-line bg-paper">{keys.data.map(k => (
          <li key={k.id} className="flex items-center gap-4 px-4 py-3">
            <div className="flex-1"><div className="font-medium">{k.name} {k.revoked && <span className="text-brick">· revoked</span>}</div>
              <div className="text-[13px] text-slate">{k.prefix}… · {k.scope === 'read' ? 'Read only' : 'Read and update'} · {k.lastUsedAt ? `last used ${fmtDate(k.lastUsedAt.slice(0, 10))}` : 'never used'}</div></div>
            {!k.revoked && <Button variant="danger" onClick={async () => { if (confirm(`Revoke “${k.name}”? Sessions using it lose access immediately.`)) { await api(`/keys/${k.id}`, 'DELETE'); qc.invalidateQueries({ queryKey: ['keys'] }); } }}>Revoke</Button>}
          </li>))}</ul>)}
      <h2 className="mb-3 text-[15px] font-semibold">Activity log</h2>
      {!log.data?.length ? <p className="text-slate">Nothing yet.</p> : (
        <ul className="max-h-[420px] overflow-y-auto rounded-lg border border-line bg-paper text-[13px]">{log.data.map(l => (
          <li key={l.id} className="grid grid-cols-[150px_120px_1fr] gap-3 border-b border-line px-4 py-2 last:border-0">
            <span className="text-slate">{new Date(l.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</span>
            <span className="truncate">{l.actor}</span><span className="truncate">{l.action}{l.detail && <span className="text-slate"> · {l.detail}</span>}</span></li>))}</ul>)}
    </div>
  );
}
