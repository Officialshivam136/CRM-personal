import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api, money, type Item, type ItemType, type Service } from '../api';
import { Button, Empty, Input, Label, Modal, PageTitle, Select, StageDot, Textarea, errMsg } from '../ui';
import ItemDrawer from './ItemDrawer';
import { FollowUp } from './Items';

const blank = { name: '', phone: '', email: '', source: '', service: '', value: '', nextFollowUp: '', notes: '' };

export default function Leads() {
  const qc = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const [adding, setAdding] = useState(false);
  const types = useQuery({ queryKey: ['types'], queryFn: () => api<ItemType[]>('/types') });
  const items = useQuery({ queryKey: ['items'], queryFn: () => api<Item[]>('/items') });
  const currency = useQuery({ queryKey: ['settings'], queryFn: () => api<{ currency: string }>('/settings') }).data?.currency ?? 'INR';
  const t = types.data?.find(x => x.id === 'lead');
  const leads = (items.data ?? []).filter(i => i.typeId === 'lead');
  const open = (id: string | null) => { const n = new URLSearchParams(sp); id ? n.set('open', id) : n.delete('open'); setSp(n, { replace: true }); };
  const move = useMutation({ mutationFn: ({ id, status }: { id: string; status: string }) => api(`/items/${id}`, 'PATCH', { status }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['items'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); }, onError: e => alert(errMsg(e)) });
  const sum = (l: Item[]) => l.reduce((s, i) => s + (Number(i.custom.value) || 0), 0);
  const openId = sp.get('open');

  if (types.data && !t) return <Empty>The Lead type was deleted. Add it again on the Types screen.</Empty>;
  const openValue = sum(leads.filter(i => !['Won', 'Lost'].includes(i.status)));
  return (
    <div>
      <PageTitle title="Leads" sub={leads.length ? `${money(openValue, currency)} still open, ${money(sum(leads.filter(i => i.status === 'Won')), currency)} won.` : 'People and businesses who might buy from you.'}
        action={<Button variant="primary" onClick={() => setAdding(true)}><Plus size={15} />Add lead</Button>} />
      {items.data && !leads.length ? <Empty>No leads yet. Add one as soon as someone asks about your work.</Empty> : (
        <div className="-mx-1 flex items-start gap-4 overflow-x-auto px-1 pb-4">
          {t?.stages.map(s => { const col = leads.filter(i => i.status === s); return (
            <section key={s} aria-label={s} className="min-w-[180px] flex-1 rounded-lg bg-wash/70 p-2" onDragOver={e => e.preventDefault()}
              onDrop={e => { const id = e.dataTransfer.getData('text/plain'); if (leads.some(l => l.id === id && l.status !== s)) move.mutate({ id, status: s }); }}>
              <h3 className="flex items-center gap-2 px-2 pb-2 pt-1 text-[13px] font-semibold"><StageDot stage={s} />{s}<span className="font-normal text-slate">{col.length}</span></h3>
              <ul className="space-y-2">{col.map(i => (
                <li key={i.id} draggable onDragStart={e => e.dataTransfer.setData('text/plain', i.id)} className="rounded-md border border-line bg-paper p-3">
                  <button onClick={() => open(i.id)} className="cursor-pointer text-left font-medium hover:text-pine">{i.name}</button>
                  <div className="text-[13px] text-slate">{i.custom.service || i.custom.source || 'No service noted'}</div>
                  {i.custom.value && <div className="serif text-[20px]">{money(Number(i.custom.value) || 0, currency)}</div>}
                  {i.nextFollowUp && <div className="mt-1"><FollowUp d={i.nextFollowUp} /></div>}
                  <Select aria-label={`Stage of ${i.name}`} className="mt-2 h-7 text-[13px]" value={i.status} onChange={e => move.mutate({ id: i.id, status: e.target.value })}>
                    {t.stages.map(x => <option key={x}>{x}</option>)}</Select>
                </li>))}</ul>
            </section>); })}
        </div>)}
      <AddLead open={adding} onClose={() => setAdding(false)} />
      {openId && <ItemDrawer key={openId} id={openId} types={types.data ?? []} onClose={() => open(null)} />}
    </div>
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
