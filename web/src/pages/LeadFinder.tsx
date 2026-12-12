import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, fmtDate } from '../api';
import { Button, Input, Label, Modal, Select, errMsg } from '../ui';

type Config = { city: string; category: string; count: number; website: 'any' | 'without' | 'with'; daily: boolean; hour: number };
type Run = { id: string; day: string; status: 'running' | 'done' | 'failed'; source: string; query: string; added: number; sheetUrl: string; note: string };
type Auto = { on: boolean; url: string; at: string; added: number; error: string };
type Finder = { auto: Auto; config: Config; categories: { id: string; label: string }[]; running: boolean; gemini: boolean;
  sheets: { connected: boolean; googleReady: boolean; redirectUri: string }; lastLink: string; runs: Run[] };

const useFinder = (enabled = true) => useQuery({ queryKey: ['lead-finder'], queryFn: () => api<Finder>('/leads/finder'), enabled,
  refetchInterval: q => (q.state.data?.running ? 3000 : false) });

export default function LeadFinder() {
  const qc = useQueryClient();
  const [sp] = useSearchParams();
  const q = useFinder();
  const [draft, setDraft] = useState<Config | null>(null), [busy, setBusy] = useState(false), [msg, setMsg] = useState(''), [key, setKey] = useState('');
  if (!q.data) return <p className="text-slate">{q.error ? errMsg(q.error) : 'Loading…'}</p>;
  const d = q.data, c = draft ?? d.config;
  const set = <K extends keyof Config>(k: K, v: Config[K]) => { setDraft({ ...c, [k]: v }); setMsg(''); };
  const reload = () => qc.invalidateQueries({ queryKey: ['lead-finder'] });
  const save = () => api('/leads/finder', 'PUT', c).then(async () => { await reload(); setDraft(null); });
  const act = async (fn: () => Promise<unknown>) => { setMsg(''); try { await fn(); } catch (e) { setMsg(errMsg(e)); } };
  const find = (e: React.FormEvent) => { e.preventDefault(); setBusy(true); setMsg('');
    act(async () => { await save(); await api('/leads/finder/run', 'POST'); }).finally(() => { setBusy(false); reload(); qc.invalidateQueries({ queryKey: ['items'] }); }); };

  return (
    <div className="max-w-3xl space-y-8">
      {sp.get('error') && <p role="alert" className="rounded-lg border border-brick bg-brick-soft px-4 py-3 text-brick">{sp.get('error')}</p>}

      <form onSubmit={find} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Label text="City"><Input required placeholder="e.g. Jaipur" value={c.city} onChange={e => set('city', e.target.value)} /></Label>
          <Label text="Kind of business"><Select value={c.category} onChange={e => set('category', e.target.value)}>{d.categories.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</Select></Label>
          <Label text="How many each time"><Input type="number" min={1} max={50} required value={c.count} onChange={e => set('count', Number(e.target.value))} /></Label>
          <Label text="Website"><Select value={c.website} onChange={e => set('website', e.target.value as Config['website'])}>
            <option value="any">Any business</option><option value="without">Only without a website</option><option value="with">Only with a website (more emails)</option></Select></Label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-[#0f4c45]" checked={c.daily} onChange={e => set('daily', e.target.checked)} />Find new leads every day after</label>
          <Select aria-label="Hour" className="w-auto" value={c.hour} onChange={e => set('hour', Number(e.target.value))}>
            {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{`${String(h).padStart(2, '0')}:00`}</option>)}</Select>
        </div>
        <p className="text-[13px] text-slate">The daily search runs while this computer is on. Details come from public map listings and each business’s own website; anything not published stays blank.</p>
        <div className="flex gap-2">
          <Button variant="primary" disabled={busy || d.running || !c.city.trim()}>{busy || d.running ? 'Searching, up to a few minutes…' : 'Find leads now'}</Button>
          <Button type="button" onClick={() => act(save).then(() => setMsg(m => m || 'Saved.'))}>Save settings</Button>
        </div>
        {msg && <p role="status" className="text-[13px] text-slate">{msg}</p>}
      </form>

      <section>
        <h2 className="mb-2 text-[15px] font-semibold">Recent searches</h2>
        {!d.runs.length ? <p className="text-slate">No searches yet.</p> : (
          <ul className="divide-y divide-line rounded-lg border border-line bg-paper">{d.runs.map(r => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
              <div className="min-w-[220px] flex-1">
                <div className="font-medium">{r.status === 'running' ? 'Searching…' : r.status === 'failed' ? 'Search failed' : `${r.added} new leads`} <span className="font-normal text-slate">· {r.query}</span></div>
                <div className="text-[12.5px] text-slate">{fmtDate(r.day)}{r.source && ` · ${r.source === 'OpenStreetMap' ? 'Map data © OpenStreetMap contributors' : r.source}`}</div>
                {r.note && <div className="text-[12.5px] text-slate">{r.note}</div>}
              </div>
              {r.added > 0 && <div className="flex gap-3 text-[13px] text-pine underline">
                {r.sheetUrl && <a href={r.sheetUrl} target="_blank" rel="noopener noreferrer">Google Sheet</a>}
                <a href={`/api/leads/export/pdf?run=${r.id}`} download>PDF</a>
                <a href={`/api/leads/export/csv?run=${r.id}`} download>CSV</a>
              </div>}
            </li>))}</ul>)}
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="mb-1 text-[15px] font-semibold">Daily Google Sheet</h2>
          {d.sheets.connected
            ? <p>Connected. Each search creates a new sheet in your Drive. <button className="cursor-pointer text-slate underline" onClick={() => act(async () => { await api('/leads/sheets', 'DELETE'); await reload(); })}>Disconnect</button></p>
            : <><p className="mb-2 text-[13px] text-slate">Connect once to get a new Google Sheet for every search. The CRM can only open sheets it created. Needs the Google Sheets API enabled in your Google project.</p>
              <Button onClick={() => act(async () => { location.href = (await api<{ url: string }>('/leads/sheets/connect', 'POST')).url; })}>Connect Google Sheets</Button></>}
        </div>
        <div>
          <h2 className="mb-1 text-[15px] font-semibold">Gemini web search (optional)</h2>
          {d.gemini
            ? <p>Key saved. <button className="cursor-pointer text-slate underline" onClick={() => act(async () => { await api('/leads/gemini-key', 'DELETE'); await reload(); })}>Remove key</button></p>
            : <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); act(async () => { await api('/leads/gemini-key', 'PUT', { apiKey: key }); setKey(''); await reload(); }); }}>
              <Label text="Gemini API key from aistudio.google.com" className="min-w-[280px] flex-1"><Input type="password" autoComplete="off" required value={key} onChange={e => setKey(e.target.value)} /></Label>
              <Button className="h-9">Save key</Button></form>}
          <p className="mt-1 text-[13px] text-slate">Without it the free OpenStreetMap listings are used. Gemini’s web search needs billing turned on for your Google API key.</p>
        </div>
      </section>
    </div>
  );
}

export function ImportSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const finder = useFinder(open).data, saved = finder?.lastLink ?? '', auto = finder?.auto;
  const [url, setUrl] = useState<string | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [done, setDone] = useState('');
  const [preview, setPreview] = useState<{ total: number; fresh: number; preview: { name: string; phone: string; email: string }[] } | null>(null);
  const link = url ?? saved;
  const close = () => { setPreview(null); setErr(''); setDone(''); setUrl(null); onClose(); };
  const go = async (save: boolean) => {
    setBusy(true); setErr(''); setDone('');
    try {
      const r = await api('/leads/import', 'POST', { url: link, save });
      if (save) { setPreview(null); setDone(`${r.fresh} leads added.`); ['items', 'dashboard', 'lead-finder'].forEach(k => qc.invalidateQueries({ queryKey: [k] })); }
      else setPreview(r);
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  const setAuto = async (on: boolean) => {
    setBusy(true); setErr(''); setDone(''); setPreview(null);
    try { await api('/leads/sheet-auto', 'PUT', { on, url: link }); ['items', 'dashboard', 'lead-finder'].forEach(k => qc.invalidateQueries({ queryKey: [k] })); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={close} title="Import from Google Sheet" wide>
      <form onSubmit={e => { e.preventDefault(); go(false); }} className="space-y-3">
        <Label text="Sheet link"><Input autoFocus required placeholder="https://docs.google.com/spreadsheets/d/…" value={link} onChange={e => { setUrl(e.target.value); setPreview(null); setDone(''); }} /></Label>
        <p className="text-[13px] text-slate">Share the sheet as “Anyone with the link” (Viewer). The first row needs headings, including Name or Business; Phone, Email, Website, City and others are picked up too. Leads you already have are skipped, so you can import the same sheet again.</p>
        <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-[#0f4c45]" checked={!!auto?.on} disabled={busy || !auto || (!auto.on && !link.trim())} onChange={e => setAuto(e.target.checked)} />Check this sheet every hour and add new rows</label>
        {auto?.on && <p className="text-[13px] text-slate">{auto.url !== link && <>Checking {auto.url.slice(0, 60)}… Untick and tick again to use this link. </>}
          {auto.error ? <span className="text-brick">Last check failed: {auto.error}</span> : auto.at && `Last checked ${new Date(auto.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}, ${auto.added} added. New ones show on Today.`}</p>}
        {err && <p role="alert" className="text-brick">{err}</p>}
        {done && <p role="status" className="font-medium text-pine">{done}</p>}
        {preview && <div className="rounded-lg border border-line p-3">
          <p className="mb-2 font-medium">{preview.fresh} new of {preview.total} rows</p>
          <ul className="text-[13px]">{preview.preview.map((l, i) => <li key={i} className="truncate">{[l.name, l.phone, l.email].filter(Boolean).join(' · ')}</li>)}</ul></div>}
        <div className="flex justify-end gap-2"><Button type="button" onClick={close}>Close</Button>
          {preview && preview.fresh > 0 ? <Button type="button" variant="primary" disabled={busy} onClick={() => go(true)}>Add {preview.fresh} leads</Button>
            : <Button variant="primary" disabled={busy || !link.trim()}>{busy ? 'Reading…' : 'Read sheet'}</Button>}</div>
      </form>
    </Modal>
  );
}
