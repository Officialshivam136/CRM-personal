import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileSpreadsheet, Mail, MessageCircle, Plus, Search } from 'lucide-react';
import { api, money, type Item, type ItemType, type Service } from '../api';
import { Button, Empty, Input, Label, Modal, PageTitle, Select, StageDot, Textarea, cx, errMsg } from '../ui';
import ItemDrawer from './ItemDrawer';
import { FollowUp } from './Items';
import LeadFinder, { ImportSheet } from './LeadFinder';
import Compose, { waNumber, type Channel } from './Outreach';
import { confetti } from '../fx';

const MOOD: Record<string, string> = { New: '🌱', Contacted: '💬', Proposal: '📄', Won: '🏆', Lost: '💤' };
const TINTS = ['from-emerald-400 to-teal-600', 'from-amber-300 to-orange-500', 'from-sky-400 to-indigo-500', 'from-fuchsia-400 to-purple-600', 'from-rose-400 to-red-500'];
const Face = ({ name }: { name: string }) => <span aria-hidden className={cx('grid size-8 shrink-0 place-items-center rounded-full bg-gradient-to-br text-[13px] font-semibold text-white shadow', TINTS[(name.charCodeAt(0) + name.length) % TINTS.length])}>{name.trim().charAt(0).toUpperCase()}</span>;

const blank = { name: '', phone: '', email: '', source: '', service: '', value: '', nextFollowUp: '', notes: '' };
const LINKS = [['website', 'Website'], ['linkedin', 'LinkedIn'], ['instagram', 'Instagram'], ['facebook', 'Facebook']] as const;

function Contact({ i, onMessage, onCheck }: { i: Item; onMessage: (lead: Item, channel: Channel) => void; onCheck: (lead: Item) => void }) {
  const c = i.custom;
  const send = (['WhatsApp', 'Email'] as const).filter(x => (x === 'WhatsApp' ? waNumber(c.phone) : c.email));
  return (
    <div className="space-y-0.5 text-[12.5px]">
      {c.phone && <a className="block truncate text-ink hover:text-pine" href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}>{c.phone}</a>}
      {c.email && <a className="block truncate text-ink hover:text-pine" href={`mailto:${c.email}`}>{c.email}</a>}
      <div className="flex flex-wrap gap-x-2">{LINKS.map(([k, l]) => /^https?:\/\//i.test(c[k] ?? '') &&
        <a key={k} className="text-pine underline" href={c[k]} target="_blank" rel="noopener noreferrer">{l}</a>)}</div>
      {/^https?:\/\//i.test(c.website ?? '') && <button onClick={() => onCheck(i)} className="block cursor-pointer text-pine underline">Check website</button>}
      {send.length > 0 && <div className="flex flex-wrap gap-1 pt-1">{send.map(x =>
        <button key={x} onClick={() => onMessage(i, x)} aria-label={`${x} ${i.name}`} className="flex h-7 cursor-pointer items-center gap-1 rounded-md border border-line bg-paper px-2 text-[12.5px] font-medium text-pine hover:border-pine">
          {x === 'WhatsApp' ? <MessageCircle size={13} /> : <Mail size={13} />}{x}</button>)}</div>}
    </div>
  );
}

export default function Leads() {
  const qc = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const [adding, setAdding] = useState(false), [importing, setImporting] = useState(false);
  const [writing, setWriting] = useState<{ lead: Item; channel: Channel; extra?: string } | null>(null), [checking, setChecking] = useState<Item | null>(null);
  const message = (lead: Item, channel: Channel) => setWriting({ lead, channel });
  const [tab, setTab] = useState<'pipeline' | 'list' | 'finder'>(sp.has('connected') || sp.has('error') ? 'finder' : 'pipeline');
  // The Create menu and Today link here with what to open.
  useEffect(() => {
    if (!['new', 'import', 'find'].some(k => sp.has(k))) return;
    if (sp.has('new')) setAdding(true);
    if (sp.has('import')) setImporting(true);
    if (sp.has('find')) setTab('finder');
    const n = new URLSearchParams(sp); ['new', 'import', 'find'].forEach(k => n.delete(k)); setSp(n, { replace: true });
  }, [sp, setSp]);
  const types = useQuery({ queryKey: ['types'], queryFn: () => api<ItemType[]>('/types') });
  const items = useQuery({ queryKey: ['items'], queryFn: () => api<Item[]>('/items') });
  const currency = useQuery({ queryKey: ['settings'], queryFn: () => api<{ currency: string }>('/settings') }).data?.currency ?? 'INR';
  const t = types.data?.find(x => x.id === 'lead');
  const leads = (items.data ?? []).filter(i => i.typeId === 'lead');
  const open = (id: string | null) => { const n = new URLSearchParams(sp); id ? n.set('open', id) : n.delete('open'); setSp(n, { replace: true }); };
  const move = useMutation({ mutationFn: ({ id, status }: { id: string; status: string }) => api(`/items/${id}`, 'PATCH', { status }),
    onSuccess: (_, v) => { if (v.status === 'Won') confetti(); qc.invalidateQueries({ queryKey: ['items'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); }, onError: e => alert(errMsg(e)) });
  const sum = (l: Item[]) => l.reduce((s, i) => s + (Number(i.custom.value) || 0), 0);
  const openId = sp.get('open');

  if (types.data && !t) return <Empty>The Lead type was deleted. Add it again on the Types screen.</Empty>;
  const openValue = sum(leads.filter(i => !['Won', 'Lost'].includes(i.status)));
  const stagePick = (i: Item, cls: string) => <Select aria-label={`Stage of ${i.name}`} className={cx('h-7 text-[13px]', cls)} value={i.status} onChange={e => move.mutate({ id: i.id, status: e.target.value })}>
    {t?.stages.map(x => <option key={x} value={x}>{MOOD[x] ? `${MOOD[x]} ${x}` : x}</option>)}</Select>;

  return (
    <div>
      <PageTitle title="Leads" sub={leads.length ? `${leads.length} leads. ${money(openValue, currency)} still open, ${money(sum(leads.filter(i => i.status === 'Won')), currency)} won.` : 'People and businesses who might buy from you.'}
        action={<div className="flex flex-wrap justify-end gap-2">
          {leads.length > 0 && <a href="/api/leads/export/pdf" download className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-paper px-3 text-[13px] font-medium hover:border-slate/50"><Download size={15} />Download PDF</a>}
          <Button onClick={() => setImporting(true)}><FileSpreadsheet size={15} />Import Google Sheet</Button>
          <Button variant="primary" onClick={() => setAdding(true)}><Plus size={15} />Add lead</Button></div>} />

      <div className="mb-4 flex gap-1 border-b border-line">
        {([['pipeline', 'Pipeline'], ['list', 'List'], ['finder', 'Find new leads']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} aria-pressed={tab === k} className={cx('-mb-px flex cursor-pointer items-center gap-1.5 border-b-2 px-3 py-2 text-[14px]', tab === k ? 'border-pine font-medium text-pine' : 'border-transparent text-slate')}>
            {k === 'finder' && <Search size={14} />}{l}</button>))}
      </div>

      {tab === 'finder' ? <LeadFinder />
        : items.data && !leads.length ? <Empty>No leads yet. Add one, import a Google Sheet, or use “Find new leads”.</Empty>
        : tab === 'list' ? (
          <div className="overflow-x-auto rounded-lg border border-line bg-paper">
            <table className="w-full min-w-[760px] text-left">
              <thead><tr className="border-b border-line text-[12.5px] text-slate">{['Business', 'Contact', 'Source', 'Stage', 'Follow-up'].map(h => <th key={h} className="px-3 py-2.5 font-medium">{h}</th>)}</tr></thead>
              <tbody>{leads.map(i => (
                <tr key={i.id} className="border-b border-line align-top last:border-0">
                  <td className="px-3 py-2"><button onClick={() => open(i.id)} className="cursor-pointer text-left font-medium hover:text-pine">{i.name}</button>
                    <div className="text-[12.5px] text-slate">{i.custom.city}</div></td>
                  <td className="max-w-[320px] px-3 py-2"><Contact i={i} onMessage={message} onCheck={setChecking} /></td>
                  <td className="px-3 py-2 text-[13px] text-slate">{i.custom.source}</td>
                  <td className="px-3 py-2">{stagePick(i, 'w-auto')}</td>
                  <td className="px-3 py-2"><FollowUp d={i.nextFollowUp} /></td>
                </tr>))}</tbody>
            </table>
          </div>)
        : (
          <div className="-mx-1 flex items-start gap-4 overflow-x-auto px-1 pb-4">
            {t?.stages.map(s => { const col = leads.filter(i => i.status === s); return (
              <section key={s} aria-label={s} className="min-w-[180px] flex-1 rounded-lg bg-wash/70 p-2" onDragOver={e => e.preventDefault()}
                onDrop={e => { const id = e.dataTransfer.getData('text/plain'); if (leads.some(l => l.id === id && l.status !== s)) move.mutate({ id, status: s }); }}>
                <h3 className="flex items-center gap-2 px-2 pb-2 pt-1 text-[13px] font-semibold">{MOOD[s] ? <span aria-hidden>{MOOD[s]}</span> : <StageDot stage={s} />}{s}<span className="ml-auto rounded-full bg-paper px-2 text-[12px] font-medium text-slate shadow-sm">{col.length}</span></h3>
                <ul className="space-y-2">{col.map(i => (
                  <li key={i.id} draggable onDragStart={e => e.dataTransfer.setData('text/plain', i.id)} className="cursor-grab rounded-xl border border-line bg-paper p-3 active:cursor-grabbing">
                    <div className="mb-1 flex items-center gap-2"><Face name={i.name} /><button onClick={() => open(i.id)} className="cursor-pointer text-left font-medium leading-tight hover:text-pine">{i.name}</button></div>
                    <div className="text-[13px] text-slate">{i.custom.service || i.custom.city || i.custom.source || 'No service noted'}</div>
                    {i.custom.value && <div className="serif text-[20px]">{money(Number(i.custom.value) || 0, currency)}</div>}
                    <div className="mt-1"><Contact i={i} onMessage={message} onCheck={setChecking} /></div>
                    {i.nextFollowUp && <div className="mt-1"><FollowUp d={i.nextFollowUp} /></div>}
                    {stagePick(i, 'mt-2')}
                  </li>))}</ul>
              </section>); })}
          </div>)}

      <AddLead open={adding} onClose={() => setAdding(false)} />
      <ImportSheet open={importing} onClose={() => setImporting(false)} />
      <Compose target={writing} onClose={() => setWriting(null)} />
      <SiteCheck key={checking?.id ?? ''} lead={checking} onClose={() => setChecking(null)} onWrite={(lead, channel, extra) => { setChecking(null); setWriting({ lead, channel, extra }); }} />
      {openId && <ItemDrawer key={openId} id={openId} types={types.data ?? []} onClose={() => open(null)} />}
    </div>
  );
}

type Check = { opened: boolean; seconds: number; points: { label: string; say: string }[] };
function SiteCheck({ lead, onClose, onWrite }: { lead: Item | null; onClose: () => void; onWrite: (lead: Item, channel: Channel, extra: string) => void }) {
  const q = useQuery({ queryKey: ['checkup', lead?.id], queryFn: () => api<Check>(`/leads/${lead!.id}/checkup`, 'POST'), enabled: !!lead, retry: false, staleTime: 5 * 60_000, refetchOnWindowFocus: false });
  const [off, setOff] = useState<string[]>([]);
  const chosen = q.data?.points.filter(p => !off.includes(p.label)) ?? [];
  const extra = chosen.length ? `A few things I noticed:\n${chosen.map(p => `- ${p.say[0].toUpperCase()}${p.say.slice(1)}.`).join('\n')}` : '';
  return (
    <Modal open={!!lead} onClose={onClose} title={lead ? `Website of ${lead.name}` : ''} wide>
      {lead && <div className="space-y-3">
        {q.isFetching ? <p className="text-slate">Opening the website…</p> : q.error ? <p role="alert" className="text-brick">{errMsg(q.error)}</p>
          : q.data && !q.data.points.length ? <p>Nothing obvious found. It answered in {q.data.seconds} seconds.</p>
          : <ul className="space-y-1.5">{q.data?.points.map(p => <li key={p.label}><label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" checked={!off.includes(p.label)} onChange={() => setOff(off.includes(p.label) ? off.filter(x => x !== p.label) : [...off, p.label])} />{p.label}</label></li>)}</ul>}
        <p className="text-[13px] text-slate">A quick automatic read of the home page’s code, not a full test. Open the site and confirm a point before you tell them about it.</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={onClose}>Close</Button>
          {extra && !q.isFetching && (['WhatsApp', 'Email'] as const).filter(x => (x === 'WhatsApp' ? waNumber(lead.custom.phone) : lead.custom.email)).map(x =>
            <Button key={x} variant="primary" onClick={() => onWrite(lead, x, extra)}>Write {x} with these</Button>)}
        </div>
      </div>}
    </Modal>
  );
}

function AddLead({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState(blank), [err, setErr] = useState('');
  const services = useQuery({ queryKey: ['services'], queryFn: () => api<Service[]>('/services'), enabled: open });
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    const custom = Object.fromEntries((['phone', 'email', 'source', 'service', 'value'] as const).filter(k => f[k].trim()).map(k => [k, f[k].trim()]));
    try {
      await api('/items', 'POST', { typeId: 'lead', name: f.name, client: f.name.slice(0, 200), custom, nextFollowUp: f.nextFollowUp, notes: f.notes });
      setF(blank); qc.invalidateQueries({ queryKey: ['items'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); onClose();
    } catch (x) { setErr(errMsg(x)); }
  };
  return (
    <Modal open={open} onClose={onClose} title="Add lead">
      <form onSubmit={save} className="space-y-3">
        <Label text="Name or business"><Input autoFocus required value={f.name} onChange={set('name')} /></Label>
        <div className="grid grid-cols-2 gap-3">
          <Label text="Phone"><Input type="tel" value={f.phone} onChange={set('phone')} /></Label>
          <Label text="Email"><Input type="email" value={f.email} onChange={set('email')} /></Label>
          <Label text="Service wanted"><Input list="service-names" value={f.service} onChange={set('service')} />
            <datalist id="service-names">{services.data?.map(s => <option key={s.id} value={s.name} />)}</datalist></Label>
          <Label text="Expected value"><Input type="number" min={0} step="any" value={f.value} onChange={set('value')} /></Label>
          <Label text="Where they came from"><Input placeholder="Referral, LinkedIn…" value={f.source} onChange={set('source')} /></Label>
          <Label text="Follow up on"><Input type="date" value={f.nextFollowUp} onChange={set('nextFollowUp')} /></Label>
        </div>
        <Label text="Notes"><Textarea rows={2} value={f.notes} onChange={set('notes')} /></Label>
        {err && <p role="alert" className="text-brick">{err}</p>}
        <div className="flex justify-end gap-2"><Button type="button" onClick={onClose}>Cancel</Button><Button variant="primary">Add lead</Button></div>
      </form>
    </Modal>
  );
}
