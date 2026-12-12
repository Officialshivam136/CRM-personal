import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, LayoutGrid, List, Plus, Search } from 'lucide-react';
import { api, fmtDate, todayStr, type Item, type ItemType, type Priority } from '../api';
import { Button, Empty, Input, Label, Modal, PageTitle, Select, StageDot, Textarea, cx, errMsg } from '../ui';
import ItemDrawer from './ItemDrawer';

const rank: Record<Priority, number> = { High: 0, Medium: 1, Low: 2 };

export function FollowUp({ d }: { d: string }) {
  if (!d) return null;
  const t = todayStr(), over = d < t, now = d === t;
  return <span className={cx('rounded px-1.5 py-0.5 text-[12px] font-medium', over ? 'bg-brick-soft text-brick' : now ? 'bg-saffron-soft text-[#8a5a0a]' : 'bg-wash text-slate')}>
    {over ? 'Overdue ' : now ? 'Today ' : ''}{fmtDate(d)}</span>;
}
const Prio = ({ p }: { p: Priority }) => p === 'High' ? <span className="text-[12px] font-semibold text-brick">High</span> : p === 'Low' ? <span className="text-[12px] text-slate">Low</span> : null;

export default function Items() {
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [sp, setSp] = useSearchParams();
  useEffect(() => { if (!sp.has('new')) return; setAdding(true); const n = new URLSearchParams(sp); n.delete('new'); setSp(n, { replace: true }); }, [sp, setSp]);
  const [q, setQ] = useState(''), [type, setType] = useState(''), [status, setStatus] = useState('');
  const [view, setView] = useState<'board' | 'list'>((localStorage.getItem('view') as any) || 'board');
  const types = useQuery({ queryKey: ['types'], queryFn: () => api<ItemType[]>('/types') });
  const items = useQuery({ queryKey: ['items'], queryFn: () => api<Item[]>('/items') });
  const tmap = useMemo(() => Object.fromEntries((types.data ?? []).map(t => [t.id, t])), [types.data]);
  const openId = sp.get('open');

  const stages = useMemo(() => {
    if (type) return tmap[type]?.stages ?? [];
    // All types: only the stages of types that have items, so empty columns don't push real ones off screen.
    const used = new Set((items.data ?? []).map(i => i.typeId));
    const all: string[] = [];
    (types.data ?? []).filter(t => used.has(t.id)).forEach(t => t.stages.forEach(s => !all.includes(s) && all.push(s)));
    return all;
  }, [type, types.data, tmap, items.data]);

  const shown = useMemo(() => {
    const l = q.trim().toLowerCase();
    return (items.data ?? []).filter(i => (!type || i.typeId === type) && (!status || i.status === status) &&
      (!l || [i.name, i.client, ...i.tags].some(s => s.toLowerCase().includes(l))))
      .sort((a, b) => rank[a.priority] - rank[b.priority] || a.name.localeCompare(b.name));
  }, [items.data, q, type, status]);

  const move = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api(`/items/${id}`, 'PATCH', { status }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['items'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); },
    onError: e => alert(errMsg(e)),
  });
  const open = (id: string | null) => { const n = new URLSearchParams(sp); id ? n.set('open', id) : n.delete('open'); setSp(n, { replace: true }); };
  const setV = (v: 'board' | 'list') => { setView(v); localStorage.setItem('view', v); };
  const StatusPick = ({ i }: { i: Item }) => (
    <Select aria-label={`Status of ${i.name}`} className="h-7 w-auto text-[13px]" value={i.status} onChange={e => move.mutate({ id: i.id, status: e.target.value })}>
      {(tmap[i.typeId]?.stages ?? [i.status]).map(s => <option key={s}>{s}</option>)}
    </Select>);
  const Link = ({ i }: { i: Item }) => i.link ? <a href={i.link} target="_blank" rel="noopener noreferrer" aria-label={`Open ${i.name}`} title={i.link}
    className="text-slate hover:text-pine"><ExternalLink size={15} /></a> : null;

  return (
    <div>
      <PageTitle title="Items" sub="Sites, builds and agents in one list." action={<Button variant="primary" onClick={() => setAdding(true)}><Plus size={15} />Add item</Button>} />
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72"><Search size={15} className="absolute left-2.5 top-3 text-slate" />
          <Input className="pl-8" placeholder="Search name, client or tag" aria-label="Search" value={q} onChange={e => setQ(e.target.value)} /></div>
        <Select aria-label="Type" className="w-auto" value={type} onChange={e => { setType(e.target.value); setStatus(''); }}>
          <option value="">All types</option>{types.data?.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>
        <Select aria-label="Status" className="w-auto" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">All statuses</option>{stages.map(s => <option key={s}>{s}</option>)}</Select>
        <div className="ml-auto flex rounded-md border border-line bg-paper p-0.5" role="group" aria-label="View">
          {([['board', LayoutGrid, 'Board'], ['list', List, 'List']] as const).map(([v, I, l]) => (
            <button key={v} onClick={() => setV(v)} aria-pressed={view === v} className={cx('flex h-7 cursor-pointer items-center gap-1.5 rounded px-2.5 text-[13px]', view === v ? 'bg-pine-soft text-pine' : 'text-slate')}><I size={14} />{l}</button>))}
        </div>
      </div>

      {items.isLoading ? <p className="text-slate">Loading…</p> : !items.data?.length
        ? <Empty>No items yet. Add a website build, a deployed site or an agent to start tracking it.</Empty>
        : !shown.length ? <Empty>No items match these filters.</Empty>
        : view === 'board' ? (
          <div className="-mx-1 flex items-start gap-4 overflow-x-auto px-1 pb-4">
            {stages.filter(s => !status || s === status).map(s => {
              const col = shown.filter(i => i.status === s);
              return (
                <section key={s} aria-label={s} className="w-[272px] shrink-0 rounded-lg bg-wash/70 p-2"
                  onDragOver={e => e.preventDefault()}
                  onDrop={e => { const id = e.dataTransfer.getData('text/plain'); const it = items.data!.find(x => x.id === id);
                    if (!it || it.status === s) return;
                    if (!tmap[it.typeId].stages.includes(s)) return alert(`${tmap[it.typeId].name} has no “${s}” stage.`);
                    move.mutate({ id, status: s }); }}>
                  <h3 className="flex items-center gap-2 px-2 pb-2 pt-1 text-[13px] font-semibold"><StageDot stage={s} />{s}<span className="font-normal text-slate">{col.length}</span></h3>
                  <ul className="space-y-2">
                    {col.map(i => (
                      <li key={i.id} draggable onDragStart={e => e.dataTransfer.setData('text/plain', i.id)}
                        className="cursor-grab rounded-md border border-line bg-paper p-3 hover:border-slate/50">
                        <div className="flex items-start justify-between gap-2">
                          <button onClick={() => open(i.id)} className="cursor-pointer text-left font-medium hover:text-pine">{i.name}</button><Link i={i} />
                        </div>
                        <div className="mt-0.5 text-[13px] text-slate">{[tmap[i.typeId]?.name, i.client].filter(Boolean).join(' · ')}</div>
                        {(i.nextFollowUp || i.priority !== 'Medium') && <div className="mt-2 flex items-center gap-2"><Prio p={i.priority} /><FollowUp d={i.nextFollowUp} /></div>}
                      </li>))}
                  </ul>
                </section>);
            })}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-line bg-paper">
            <table className="w-full min-w-[760px] text-left">
              <thead><tr className="border-b border-line text-[12.5px] text-slate">
                {['Name', 'Type', 'Status', 'Client', 'Priority', 'Follow-up', ''].map(h => <th key={h} className="px-3 py-2.5 font-medium">{h}</th>)}</tr></thead>
              <tbody>{shown.map(i => (
                <tr key={i.id} className="border-b border-line last:border-0 hover:bg-chalk">
                  <td className="px-3 py-2"><button onClick={() => open(i.id)} className="cursor-pointer font-medium hover:text-pine">{i.name}</button></td>
                  <td className="px-3 py-2 text-slate">{tmap[i.typeId]?.name}</td>
                  <td className="px-3 py-2"><StatusPick i={i} /></td>
                  <td className="px-3 py-2">{i.client || <span className="text-slate">None</span>}</td>
                  <td className="px-3 py-2"><Prio p={i.priority} />{i.priority === 'Medium' && <span className="text-[12px] text-slate">Medium</span>}</td>
                  <td className="px-3 py-2"><FollowUp d={i.nextFollowUp} /></td>
                  <td className="px-3 py-2 text-right"><Link i={i} /></td>
                </tr>))}</tbody>
            </table>
          </div>)}

      <AddItem open={adding} onClose={() => setAdding(false)} types={types.data ?? []} onAdded={id => { setAdding(false); open(id); }} />
      {openId && <ItemDrawer key={openId} id={openId} types={types.data ?? []} onClose={() => open(null)} />}
    </div>
  );
}

function AddItem({ open, onClose, types, onAdded }: { open: boolean; onClose: () => void; types: ItemType[]; onAdded: (id: string) => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ name: '', typeId: '', status: '', link: '', client: '', priority: 'Medium', tags: '', notes: '' });
  const [err, setErr] = useState('');
  const typeId = f.typeId || types[0]?.id || '', t = types.find(x => x.id === typeId);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value, ...(k === 'typeId' ? { status: '' } : {}) });
  const add = useMutation({
    mutationFn: () => api<Item>('/items', 'POST', { name: f.name, typeId, status: f.status || t?.stages[0], link: f.link, client: f.client, priority: f.priority,
      tags: f.tags.split(',').map(s => s.trim()).filter(Boolean), notes: f.notes }),
    onSuccess: it => { qc.invalidateQueries({ queryKey: ['items'] }); qc.invalidateQueries({ queryKey: ['dashboard'] });
      setF({ name: '', typeId: '', status: '', link: '', client: '', priority: 'Medium', tags: '', notes: '' }); setErr(''); onAdded(it.id); },
    onError: e => setErr(errMsg(e)),
  });
  return (
    <Modal open={open} onClose={onClose} title="Add item">
      <form onSubmit={e => { e.preventDefault(); add.mutate(); }} className="space-y-3.5">
        <Label text="Name"><Input autoFocus required value={f.name} onChange={set('name')} /></Label>
        <div className="grid grid-cols-2 gap-3">
          <Label text="Type"><Select value={typeId} onChange={set('typeId')}>{types.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Label>
          <Label text="Status"><Select value={f.status || t?.stages[0]} onChange={set('status')}>{t?.stages.map(s => <option key={s}>{s}</option>)}</Select></Label>
        </div>
        <Label text="Link"><Input type="url" placeholder="https://" value={f.link} onChange={set('link')} /></Label>
        <div className="grid grid-cols-2 gap-3">
          <Label text="Client (optional)"><Input value={f.client} onChange={set('client')} /></Label>
          <Label text="Priority"><Select value={f.priority} onChange={set('priority')}><option>Low</option><option>Medium</option><option>High</option></Select></Label>
        </div>
        <Label text="Tags, separated by commas"><Input value={f.tags} onChange={set('tags')} /></Label>
        <Label text="Notes"><Textarea rows={3} value={f.notes} onChange={set('notes')} /></Label>
        {err && <p role="alert" className="text-brick">{err}</p>}
        <div className="flex justify-end gap-2 pt-1"><Button type="button" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={add.isPending}>Add item</Button></div>
      </form>
    </Modal>
  );
}
