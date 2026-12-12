import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Printer } from 'lucide-react';
import { api, fmtDate, invoiceTotal, money, todayStr, type Business, type Invoice, type Item } from '../api';
import { Button, Empty, Label, Modal, PageTitle, Select, Textarea, cx } from '../ui';
import { InvoiceDialog } from './ItemDrawer';
import { sendHref, waNumber, type Channel } from './Outreach';

// Opens a polite reminder in WhatsApp or Gmail and notes it on the client's log. You press send yourself.
function Remind({ v, upi, onClose }: { v: Invoice; upi: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState(`Hi ${v.client},\n\nA gentle reminder that invoice ${v.number} for ${money(invoiceTotal(v.lines), v.currency)}${v.dueDate ? `, due ${fmtDate(v.dueDate)},` : ''} is still open.${upi && v.currency === 'INR' ? `\nYou can pay by UPI to ${upi}.` : ''}\n\nThank you`);
  const log = async (channel: Channel) => { await api(`/items/${v.itemId}/comms`, 'POST', { kind: channel, text }).catch(() => {}); qc.invalidateQueries({ queryKey: ['item', v.itemId] }); onClose(); };
  const ways = (['WhatsApp', 'Email'] as const).filter(x => (x === 'WhatsApp' ? waNumber(v.phone) : v.email));
  return (
    <div className="space-y-3">
      <Label text="Message"><Textarea rows={7} value={text} onChange={e => setText(e.target.value)} /></Label>
      {!ways.length && <p className="text-[13px] text-slate">No mobile number or email is saved for this client. Add one on their record, or copy the message.</p>}
      <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button>
        {ways.map(x => <a key={x} href={sendHref(x, v.phone ?? '', v.email ?? '', `Payment reminder: ${v.number}`, text)} target="_blank" rel="noopener noreferrer" onClick={() => log(x)}
          className="inline-flex h-8 items-center rounded-md bg-pine px-3 text-[13px] font-medium text-white">Open in {x === 'Email' ? 'Gmail' : x}</a>)}</div>
    </div>
  );
}

export default function Invoices() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['invoices'], queryFn: () => api<Invoice[]>('/invoices') });
  const items = useQuery({ queryKey: ['items'], queryFn: () => api<Item[]>('/items') });
  const biz = useQuery({ queryKey: ['business'], queryFn: () => api<Business>('/business') }).data;
  const [remind, setRemind] = useState<Invoice | null>(null);
  const [status, setStatus] = useState(''), [picking, setPicking] = useState(false), [pick, setPick] = useState('');
  const [dialog, setDialog] = useState<{ item: { id: string; client: string }; inv: Invoice | 'new' } | null>(null);
  const done = () => { setDialog(null); ['invoices', 'item', 'dashboard'].forEach(k => qc.invalidateQueries({ queryKey: [k] })); };
  const billable = (items.data ?? []).filter(i => i.client);
  const rows = (list.data ?? []).filter(v => !status || v.status === status);
  const unpaid: Record<string, number> = {};
  for (const v of list.data ?? []) if (v.status !== 'Paid') unpaid[v.currency] = (unpaid[v.currency] ?? 0) + invoiceTotal(v.lines);
  const owed = Object.entries(unpaid).map(([c, n]) => money(n, c)).join(' and ');

  return (
    <div>
      <PageTitle title="Invoices" sub={owed ? `${owed} not paid yet.` : 'Nothing waiting to be paid.'}
        action={<Button variant="primary" onClick={() => { setPick(billable[0]?.id ?? ''); setPicking(true); }}><Plus size={15} />New invoice</Button>} />
      <Select aria-label="Status" className="mb-4 w-auto" value={status} onChange={e => setStatus(e.target.value)}>
        <option value="">All invoices</option><option>Draft</option><option>Sent</option><option>Paid</option></Select>
      {list.data && !rows.length ? <Empty>No invoices to show.</Empty> : (
        <div className="overflow-x-auto rounded-lg border border-line bg-paper">
          <table className="w-full min-w-[720px] text-left">
            <thead><tr className="border-b border-line text-[12.5px] text-slate">{['Number', 'Client', 'Issued', 'Due', 'Status', 'Amount', ''].map(h => <th key={h} className="px-3 py-2.5 font-medium">{h}</th>)}</tr></thead>
            <tbody>{rows.map(v => (
              <tr key={v.id} className="border-b border-line last:border-0">
                <td className="px-3 py-2 font-medium">{v.number}</td>
                <td className="px-3 py-2">{v.client}<div className="text-[12.5px] text-slate">{v.itemName !== v.client && v.itemName}</div></td>
                <td className="px-3 py-2 text-slate">{fmtDate(v.issueDate)}</td>
                <td className={cx('px-3 py-2', v.dueDate && v.dueDate < todayStr() && v.status !== 'Paid' ? 'text-brick' : 'text-slate')}>{fmtDate(v.dueDate)}</td>
                <td className="px-3 py-2">{v.status}</td>
                <td className="px-3 py-2">{money(invoiceTotal(v.lines), v.currency)}</td>
                <td className="px-3 py-2"><div className="flex justify-end gap-1.5">
                  {v.status !== 'Paid' && <Button onClick={() => setRemind(v)}>Remind</Button>}
                  <Button variant="ghost" onClick={() => setDialog({ item: { id: v.itemId, client: v.client! }, inv: v })}>Edit</Button>
                  <a href={`/invoice/${v.id}`} target="_blank" rel="noopener noreferrer"><Button><Printer size={14} />Print</Button></a></div></td>
              </tr>))}</tbody>
          </table>
        </div>)}
      <Modal open={picking} onClose={() => setPicking(false)} title="Who is this invoice for?">
        {!billable.length ? <p className="text-slate">Add a lead, or put a client name on an item, first.</p> : (
          <form className="space-y-3" onSubmit={e => { e.preventDefault(); const it = billable.find(i => i.id === pick); if (it) { setPicking(false); setDialog({ item: it, inv: 'new' }); } }}>
            <Label text="Lead or project"><Select value={pick} onChange={e => setPick(e.target.value)}>{billable.map(i => <option key={i.id} value={i.id}>{i.client === i.name ? i.name : `${i.client}: ${i.name}`}</option>)}</Select></Label>
            <Button variant="primary">Continue</Button>
          </form>)}
      </Modal>
      <Modal open={!!remind} onClose={() => setRemind(null)} title={remind ? `Remind ${remind.client}` : ''}>
        {remind && <Remind key={remind.id} v={remind} upi={biz?.upi ?? ''} onClose={() => setRemind(null)} />}
      </Modal>
      {dialog && <InvoiceDialog item={dialog.item} inv={dialog.inv} onClose={() => setDialog(null)} onSaved={done} />}
    </div>
  );
}
