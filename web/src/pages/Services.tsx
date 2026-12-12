import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api, money, type Currency, type Service } from '../api';
import { Button, Empty, Input, Label, Modal, PageTitle, Select, Textarea, cx, errMsg } from '../ui';

type Draft = Omit<Service, 'id' | 'price'> & { id?: string; price: string };
const blank: Draft = { name: '', description: '', price: '', currency: 'INR', unit: 'per project', active: true };

export default function Services() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['services'], queryFn: () => api<Service[]>('/services') });
  const [d, setD] = useState<Draft | null>(null), [err, setErr] = useState('');
  const done = () => { setD(null); qc.invalidateQueries({ queryKey: ['services'] }); };
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); if (!d) return; setErr('');
    const { id, ...rest } = d, body = { ...rest, price: Number(d.price) || 0 };
    try { id ? await api(`/services/${id}`, 'PUT', body) : await api('/services', 'POST', body); done(); } catch (x) { setErr(errMsg(x)); }
  };
  return (
    <div>
      <PageTitle title="Services" sub="What you sell and what it costs. Pick these when you write an invoice."
        action={<Button variant="primary" onClick={() => { setErr(''); setD(blank); }}><Plus size={15} />Add service</Button>} />
      {list.data && !list.data.length ? <Empty>No services yet. Add one, such as “Business website” or “AI agent setup”.</Empty> : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-paper">{list.data?.map(s => (
          <li key={s.id} className={cx('flex items-center gap-4 px-4 py-3', !s.active && 'text-slate')}>
            <div className="min-w-0 flex-1"><div className="font-medium">{s.name}{!s.active && ' (not offered now)'}</div><div className="truncate text-[13px] text-slate">{s.description}</div></div>
            <div className="text-right"><div className="serif text-[22px]">{money(s.price, s.currency)}</div><div className="text-[12.5px] text-slate">{s.unit}</div></div>
            <Button variant="ghost" onClick={() => { setErr(''); setD({ ...s, price: String(s.price) }); }}>Edit</Button>
          </li>))}</ul>)}
      <Modal open={!!d} onClose={() => setD(null)} title={d?.id ? 'Edit service' : 'Add service'}>
        {d && <form onSubmit={save} className="space-y-3">
          <Label text="Name"><Input autoFocus required value={d.name} onChange={e => setD({ ...d, name: e.target.value })} /></Label>
          <Label text="Description"><Textarea rows={2} value={d.description} onChange={e => setD({ ...d, description: e.target.value })} /></Label>
          <div className="grid grid-cols-3 gap-3">
            <Label text="Price"><Input type="number" min={0} step="any" required value={d.price} onChange={e => setD({ ...d, price: e.target.value })} /></Label>
            <Label text="Currency"><Select value={d.currency} onChange={e => setD({ ...d, currency: e.target.value as Currency })}><option value="INR">INR (₹)</option><option value="USD">USD ($)</option></Select></Label>
            <Label text="Charged"><Input value={d.unit} onChange={e => setD({ ...d, unit: e.target.value })} /></Label>
          </div>
          <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-[#0f4c45]" checked={d.active} onChange={e => setD({ ...d, active: e.target.checked })} />Offered now</label>
          {err && <p role="alert" className="text-brick">{err}</p>}
          <div className="flex justify-between">{d.id ? <Button type="button" variant="danger" onClick={async () => { if (confirm(`Delete “${d.name}”? Existing invoices keep their lines.`)) { await api(`/services/${d.id}`, 'DELETE'); done(); } }}>Delete</Button> : <span />}
            <div className="flex gap-2"><Button type="button" onClick={() => setD(null)}>Cancel</Button><Button variant="primary">Save</Button></div></div>
        </form>}
      </Modal>
    </div>
  );
}
