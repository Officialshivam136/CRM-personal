import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { api, type FieldDef, type ItemType } from '../api';
import { Button, Empty, Input, Label, Modal, PageTitle, Select, errMsg } from '../ui';

type Draft = { id?: string; name: string; stages: string[]; fields: FieldDef[]; invoiceable: boolean };
const blank: Draft = { name: '', stages: ['To do', 'In progress', 'Done'], fields: [], invoiceable: true };
const keyOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

export default function Types() {
  const qc = useQueryClient();
  const { data: types } = useQuery({ queryKey: ['types'], queryFn: () => api<ItemType[]>('/types') });
  const [d, setD] = useState<Draft | null>(null), [err, setErr] = useState('');
  const save = useMutation({
    mutationFn: (x: Draft) => x.id ? api(`/types/${x.id}`, 'PUT', x) : api('/types', 'POST', x),
    onSuccess: () => { ['types', 'items', 'dashboard'].forEach(k => qc.invalidateQueries({ queryKey: [k] })); setD(null); setErr(''); },
    onError: e => setErr(errMsg(e)),
  });
  const del = async (t: ItemType) => {
    if (!confirm(`Delete the type “${t.name}”?`)) return;
    try { await api(`/types/${t.id}`, 'DELETE'); qc.invalidateQueries({ queryKey: ['types'] }); } catch (e) { alert(errMsg(e)); }
  };
  const mv = (i: number, by: number) => { const s = [...d!.stages]; [s[i], s[i + by]] = [s[i + by], s[i]]; setD({ ...d!, stages: s }); };

  return (
    <div>
      <PageTitle title="Types" sub="Each type has its own stages and extra fields. Add one for anything new you want to track."
        action={<Button variant="primary" onClick={() => { setD(blank); setErr(''); }}><Plus size={15} />New type</Button>} />
      {!types?.length ? <Empty>No types yet.</Empty> : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-paper">
          {types.map(t => (
            <li key={t.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4">
              <div className="min-w-[180px]"><div className="font-semibold">{t.name}</div>
                <div className="text-[13px] text-slate">{t.fields.length} custom {t.fields.length === 1 ? 'field' : 'fields'}{t.invoiceable ? ' · invoices on' : ''}</div></div>
              <div className="flex flex-1 flex-wrap items-center gap-1.5">
                {t.stages.map((s, i) => <span key={s} className="rounded-full bg-wash px-2.5 py-0.5 text-[13px]">{i + 1}. {s}</span>)}</div>
              <div className="flex gap-2"><Button onClick={() => { setD({ ...t }); setErr(''); }}>Edit</Button><Button variant="danger" onClick={() => del(t)}>Delete</Button></div>
            </li>))}
        </ul>)}

      <Modal open={!!d} onClose={() => setD(null)} wide title={d?.id ? `Edit ${d.name || 'type'}` : 'New type'}>
        {d && (
          <form className="space-y-5" onSubmit={e => { e.preventDefault(); save.mutate(d); }}>
            <Label text="Name"><Input autoFocus required value={d.name} onChange={e => setD({ ...d, name: e.target.value })} /></Label>
            <fieldset><legend className="mb-1.5 text-[12.5px] font-medium text-slate">Stages, in order</legend>
              <div className="space-y-1.5">{d.stages.map((s, i) => (
                <div key={i} className="flex gap-1.5">
                  <Input aria-label={`Stage ${i + 1}`} required value={s} onChange={e => setD({ ...d, stages: d.stages.map((x, n) => n === i ? e.target.value : x) })} />
                  <Button type="button" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => mv(i, -1)}><ArrowUp size={15} /></Button>
                  <Button type="button" variant="ghost" aria-label="Move down" disabled={i === d.stages.length - 1} onClick={() => mv(i, 1)}><ArrowDown size={15} /></Button>
                  <Button type="button" variant="ghost" aria-label="Remove stage" disabled={d.stages.length === 1} onClick={() => setD({ ...d, stages: d.stages.filter((_, n) => n !== i) })}><X size={15} /></Button>
                </div>))}</div>
              <Button type="button" className="mt-2" onClick={() => setD({ ...d, stages: [...d.stages, ''] })}><Plus size={14} />Add stage</Button>
            </fieldset>
            <fieldset><legend className="mb-1.5 text-[12.5px] font-medium text-slate">Extra fields on every item of this type</legend>
              <div className="space-y-1.5">{d.fields.map((f, i) => (
                <div key={i} className="grid grid-cols-[1fr_110px_32px] gap-1.5">
                  <Input aria-label="Field label" required placeholder="Label, e.g. Deadline" value={f.label}
                    onChange={e => setD({ ...d, fields: d.fields.map((x, n) => n === i ? { ...x, label: e.target.value, key: x.key && n < (types?.find(t => t.id === d.id)?.fields.length ?? 0) ? x.key : keyOf(e.target.value) } : x) })} />
                  <Select aria-label="Field kind" value={f.kind} onChange={e => setD({ ...d, fields: d.fields.map((x, n) => n === i ? { ...x, kind: e.target.value as FieldDef['kind'] } : x) })}>
                    <option value="text">Text</option><option value="number">Number</option><option value="date">Date</option><option value="url">Link</option></Select>
                  <Button type="button" variant="ghost" aria-label="Remove field" onClick={() => setD({ ...d, fields: d.fields.filter((_, n) => n !== i) })}><X size={15} /></Button>
                </div>))}</div>
              <Button type="button" className="mt-2" onClick={() => setD({ ...d, fields: [...d.fields, { key: '', label: '', kind: 'text' }] })}><Plus size={14} />Add field</Button>
            </fieldset>
            <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-[#0f4c45]" checked={d.invoiceable} onChange={e => setD({ ...d, invoiceable: e.target.checked })} />Allow invoices for this type</label>
            {err && <p role="alert" className="text-brick">{err}</p>}
            <div className="flex justify-end gap-2"><Button type="button" onClick={() => setD(null)}>Cancel</Button><Button variant="primary" disabled={save.isPending}>Save type</Button></div>
          </form>)}
      </Modal>
    </div>
  );
}
