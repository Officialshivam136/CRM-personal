import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, X } from 'lucide-react';
import { api, fmtDate, invoiceTotal, money, todayStr, type Currency, type InvLine, type Invoice, type ItemDetail, type ItemType, type Quote, type Service } from '../api';
import { Button, Input, Label, Modal, Select, Textarea, errMsg } from '../ui';

export default function ItemDrawer({ id, types, onClose }: { id: string; types: ItemType[]; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: it, error } = useQuery({ queryKey: ['item', id], queryFn: () => api<ItemDetail>(`/items/${id}`) });
  const [invOpen, setInvOpen] = useState<Invoice | 'new' | null>(null);
  const refresh = () => { ['item', 'items', 'dashboard'].forEach(k => qc.invalidateQueries({ queryKey: [k] })); };
  const patch = useMutation({ mutationFn: (b: object) => api(`/items/${id}`, 'PATCH', b), onSuccess: refresh, onError: e => alert(errMsg(e)) });
  useEffect(() => { const h = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('dialog[open]') && onClose(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, [onClose]);

  const t = types.find(x => x.id === it?.typeId);
  const save = (k: string, cur: unknown, parse?: (v: string) => unknown) => (e: React.FocusEvent<any>) => {
    const v = parse ? parse(e.target.value) : e.target.value; if (JSON.stringify(v) !== JSON.stringify(cur)) patch.mutate({ [k]: v });
  };
  const setCustom = (c: Record<string, string>) => patch.mutate({ custom: c });

  return (
    <>
      <div className="fixed inset-0 z-20 bg-pine-deep/25" onClick={onClose} aria-hidden />
      <aside className="drawer fixed bottom-0 right-0 top-0 z-30 w-full max-w-[540px] overflow-y-auto border-l border-line bg-paper shadow-2xl" aria-label="Item details">
        {error ? <div className="p-6 text-brick">Couldn’t load this item. <Button onClick={onClose}>Close</Button></div> : !it ? <div className="p-6 text-slate">Loading…</div> : (
          <div className="space-y-6 p-6">
            <div className="flex items-start gap-2">
              <input key={it.updatedAt + 'n'} defaultValue={it.name} aria-label="Name" className="serif min-w-0 flex-1 rounded border border-transparent px-1 text-[30px] leading-tight hover:border-line focus:border-pine focus:outline-none"
                onBlur={e => e.target.value.trim() ? save('name', it.name)(e) : (e.target.value = it.name)} />
              <Button variant="ghost" onClick={onClose} aria-label="Close"><X size={18} /></Button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Label text="Type"><Select value={it.typeId} onChange={e => patch.mutate({ typeId: e.target.value })}>{types.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Label>
              <Label text="Status"><Select value={it.status} onChange={e => patch.mutate({ status: e.target.value })}>{t?.stages.map(s => <option key={s}>{s}</option>)}</Select></Label>
              <Label text="Client"><Input key={it.updatedAt + 'c'} defaultValue={it.client} onBlur={save('client', it.client)} /></Label>
              <Label text="Priority"><Select value={it.priority} onChange={e => patch.mutate({ priority: e.target.value })}><option>Low</option><option>Medium</option><option>High</option></Select></Label>
              <Label text="Next follow-up"><Input type="date" key={it.updatedAt + 'f'} defaultValue={it.nextFollowUp} onBlur={save('nextFollowUp', it.nextFollowUp)} /></Label>
              <Label text="Tags"><Input key={it.updatedAt + 't'} defaultValue={it.tags.join(', ')} placeholder="comma separated" onBlur={save('tags', it.tags, v => v.split(',').map(s => s.trim()).filter(Boolean))} /></Label>
            </div>
            <Label text="Link">
              <div className="flex gap-2"><Input type="url" key={it.updatedAt + 'l'} defaultValue={it.link} placeholder="https://" onBlur={save('link', it.link)} />
                {it.link && <a href={it.link} target="_blank" rel="noopener noreferrer"><Button type="button">Open</Button></a>}</div>
            </Label>
            <Label text="Notes"><Textarea rows={5} key={it.updatedAt + 'o'} defaultValue={it.notes} onBlur={save('notes', it.notes)} /></Label>

            <Custom it={it} t={t} onChange={setCustom} />
            <CommLog it={it} onChange={refresh} />
            {t?.invoiceable !== false && (
              <section>
                <div className="mb-2 flex items-center justify-between"><h3 className="text-[15px] font-semibold">Invoices</h3>
                  <Button onClick={() => it.client ? setInvOpen('new') : alert('Add a client to this item first.')}><Plus size={14} />New invoice</Button></div>
                {!it.client && <p className="text-[13px] text-slate">Add a client to start invoicing.</p>}
                <ul>{it.invoices.map(v => (
                  <li key={v.id} className="flex items-center gap-3 border-b border-line py-2.5 last:border-0">
                    <div className="flex-1"><div className="font-medium">{v.number} <span className="font-normal text-slate">· {v.status}</span></div>
                      <div className="text-[13px] text-slate">{money(invoiceTotal(v.lines), v.currency)}{v.dueDate && ` · due ${fmtDate(v.dueDate)}`}</div></div>
                    <Button variant="ghost" onClick={() => setInvOpen(v)}>Edit</Button>
                    <a href={`/invoice/${v.id}`} target="_blank" rel="noopener noreferrer"><Button>View and print</Button></a>
                  </li>))}</ul>
              </section>)}

            <div className="flex items-center justify-between border-t border-line pt-4 text-[13px] text-slate">
              <span>Added {fmtDate(it.createdAt.slice(0, 10))}</span>
              <Button variant="danger" onClick={async () => { if (!confirm(`Delete “${it.name}” with its log and invoices? This can’t be undone.`)) return;
                await api(`/items/${id}`, 'DELETE'); refresh(); onClose(); }}><Trash2 size={14} />Delete item</Button>
            </div>
          </div>)}
      </aside>
      {it && <InvoiceDialog item={it} inv={invOpen} onClose={() => setInvOpen(null)} onSaved={() => { setInvOpen(null); refresh(); }} />}
    </>
  );
}

function Custom({ it, t, onChange }: { it: ItemDetail; t?: ItemType; onChange: (c: Record<string, string>) => void }) {
  const defined = t?.fields ?? [], defKeys = new Set(defined.map(f => f.key));
  const extra = Object.entries(it.custom).filter(([k]) => !defKeys.has(k));
  const [k, setK] = useState(''), [v, setV] = useState('');
  const set = (key: string, val: string) => { const c = { ...it.custom }; if (val === '') delete c[key]; else c[key] = val; onChange(c); };
  return (
    <section>
      <h3 className="mb-2 text-[15px] font-semibold">Custom fields</h3>
      <div className="space-y-2.5">
        {defined.map(f => <Label key={f.key} text={f.label}>
          <Input type={f.kind === 'number' ? 'number' : f.kind === 'date' ? 'date' : f.kind === 'url' ? 'url' : 'text'} key={it.updatedAt + f.key}
            defaultValue={it.custom[f.key] ?? ''} onBlur={e => e.target.value !== (it.custom[f.key] ?? '') && set(f.key, e.target.value)} /></Label>)}
        {extra.map(([key, val]) => (
          <div key={key} className="flex items-end gap-2">
            <Label text={key} className="flex-1"><Input key={it.updatedAt + key} defaultValue={val} onBlur={e => e.target.value !== val && set(key, e.target.value)} /></Label>
            <Button variant="ghost" aria-label={`Remove ${key}`} onClick={() => set(key, '')}><X size={16} /></Button>
          </div>))}
        <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (k.trim()) { set(k.trim(), v || ' '); setK(''); setV(''); } }}>
          <Input aria-label="New field name" placeholder="Field, e.g. Deadline" value={k} onChange={e => setK(e.target.value)} />
          <Input aria-label="New field value" placeholder="Value" value={v} onChange={e => setV(e.target.value)} />
          <Button>Add</Button>
        </form>
      </div>
    </section>
  );
}

function CommLog({ it, onChange }: { it: ItemDetail; onChange: () => void }) {
  const [kind, setKind] = useState('Call'), [date, setDate] = useState(todayStr()), [text, setText] = useState('');
  const add = async (e: React.FormEvent) => { e.preventDefault(); if (!text.trim()) return;
    try { await api(`/items/${it.id}/comms`, 'POST', { kind, date, text }); setText(''); onChange(); } catch (x) { alert(errMsg(x)); } };
  return (
    <section>
      <h3 className="mb-2 text-[15px] font-semibold">Communication log</h3>
      <form onSubmit={add} className="mb-3 grid grid-cols-[110px_1fr] gap-2">
        <Select aria-label="Kind" value={kind} onChange={e => setKind(e.target.value)}><option>Call</option><option>Email</option><option>WhatsApp</option><option>Meeting</option></Select>
        <Input type="date" aria-label="Date" value={date} onChange={e => setDate(e.target.value)} />
        <Input className="col-span-2" aria-label="What was discussed" placeholder="What was discussed?" value={text} onChange={e => setText(e.target.value)} />
        <Button className="col-span-2 justify-self-start" disabled={!text.trim()}>Log entry</Button>
      </form>
      {!it.comms.length && <p className="text-[13px] text-slate">No calls, emails or meetings logged yet.</p>}
      <ul>{it.comms.map(c => (
        <li key={c.id} className="group flex gap-3 border-l-2 border-line py-1.5 pl-3">
          <div className="flex-1"><div className="text-[12.5px] text-slate">{fmtDate(c.date)} · {c.kind}</div><div className="whitespace-pre-wrap">{c.text}</div></div>
          <button aria-label="Delete entry" className="cursor-pointer text-slate opacity-0 hover:text-brick focus:opacity-100 group-hover:opacity-100"
            onClick={async () => { await api(`/items/${it.id}/comms/${c.id}`, 'DELETE'); onChange(); }}><X size={15} /></button>
        </li>))}</ul>
    </section>
  );
}

export function InvoiceDialog({ item, inv, quote, onClose, onSaved }: { item: { id: string; client: string }; inv: Invoice | Quote | 'new' | null; quote?: boolean; onClose: () => void; onSaved: () => void }) {
  const noun = quote ? 'quotation' : 'invoice', base = quote ? 'quotes' : 'invoices';
  const editing = inv && inv !== 'new' ? inv : null;
  const defCur = useQuery({ queryKey: ['settings'], queryFn: () => api<{ currency: Currency }>('/settings') }).data?.currency ?? 'INR';
  const [lines, setLines] = useState<InvLine[]>([]), [cur, setCur] = useState<Currency>('INR'), [due, setDue] = useState('');
  const [status, setStatus] = useState<string>('Draft'), [notes, setNotes] = useState(''), [err, setErr] = useState('');
  useEffect(() => {
    if (!inv) return;
    setLines(editing ? editing.lines.map(l => ({ ...l })) : [{ description: '', qty: 1, rate: 0 }]);
    setCur(editing?.currency ?? defCur); setDue(editing?.dueDate ?? ''); setStatus(editing?.status ?? 'Draft'); setNotes(editing?.notes ?? ''); setErr('');
  }, [inv, defCur]); // eslint-disable-line
  const services = (useQuery({ queryKey: ['services'], queryFn: () => api<Service[]>('/services'), enabled: !!inv }).data ?? []).filter(s => s.active && s.currency === cur);
  const addService = (id: string) => { const s = services.find(x => x.id === id); if (s) setLines([...lines.filter(l => l.description.trim() || +l.rate), { description: s.name, qty: 1, rate: s.price }]); };
  const upd = (n: number, p: Partial<InvLine>) => setLines(lines.map((l, i) => i === n ? { ...l, ...p } : l));
  const save = async () => {
    const body = { currency: cur, dueDate: due, status, notes, lines: lines.filter(l => l.description.trim() || l.rate).map(l => ({ ...l, qty: +l.qty || 0, rate: +l.rate || 0 })) };
    if (!body.lines.length) return setErr('Add at least one line.');
    try { editing ? await api(`/${base}/${editing.id}`, 'PUT', body) : await api(`/items/${item.id}/${base}`, 'POST', body); onSaved(); } catch (e) { setErr(errMsg(e)); }
  };
  return (
    <Modal open={!!inv} onClose={onClose} wide title={editing ? `Edit ${editing.number}` : `New ${noun} for ${item.client}`}>
      <div className="space-y-3">
        <div className="space-y-2">{lines.map((l, n) => (
          <div key={n} className="grid grid-cols-[1fr_64px_100px_32px] gap-2">
            <Input aria-label="Description" placeholder="Description" value={l.description} onChange={e => upd(n, { description: e.target.value })} />
            <Input aria-label="Quantity" type="number" min={0} step="any" value={l.qty} onChange={e => upd(n, { qty: e.target.value as any })} />
            <Input aria-label="Rate" type="number" min={0} step="any" value={l.rate} onChange={e => upd(n, { rate: e.target.value as any })} />
            <Button variant="ghost" aria-label="Remove line" onClick={() => setLines(lines.filter((_, i) => i !== n))}><X size={15} /></Button>
          </div>))}
          <div className="flex items-center justify-between"><Button onClick={() => setLines([...lines, { description: '', qty: 1, rate: 0 }])}><Plus size={14} />Add line</Button>
            {services.length > 0 && <Select aria-label="Add a service" className="mr-auto ml-2 h-8 w-auto text-[13px]" value="" onChange={e => addService(e.target.value)}><option value="">Add a service…</option>{services.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>}
            <div className="serif text-[28px]">{money(invoiceTotal(lines.map(l => ({ ...l, qty: +l.qty || 0, rate: +l.rate || 0 }))), cur)}</div></div>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Label text="Currency"><Select value={cur} onChange={e => setCur(e.target.value as Currency)}><option value="INR">INR (₹)</option><option value="USD">USD ($)</option></Select></Label>
          <Label text={quote ? 'Valid until' : 'Due date'}><Input type="date" value={due} onChange={e => setDue(e.target.value)} /></Label>
          <Label text="Status"><Select value={status} onChange={e => setStatus(e.target.value)}>{(quote ? ['Draft', 'Sent', 'Accepted', 'Declined'] : ['Draft', 'Sent', 'Paid']).map(x => <option key={x}>{x}</option>)}</Select></Label>
        </div>
        <Label text={`Notes shown on the ${noun}`}><Textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} /></Label>
        {err && <p role="alert" className="text-brick">{err}</p>}
        <div className="flex justify-between pt-1">
          {editing ? <Button variant="danger" onClick={async () => { if (confirm(`Delete ${editing.number}?`)) { await api(`/${base}/${editing.id}`, 'DELETE'); onSaved(); } }}>Delete</Button> : <span />}
          <div className="flex gap-2"><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save}>Save {noun}</Button></div>
        </div>
      </div>
    </Modal>
  );
}
