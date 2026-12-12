import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Printer } from 'lucide-react';
import { api, fmtDate, invoiceTotal, money, type Item, type Quote } from '../api';
import { Button, Empty, Label, Modal, PageTitle, Select, errMsg } from '../ui';
import { InvoiceDialog } from './ItemDrawer';

export default function Quotes() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['quotes'], queryFn: () => api<Quote[]>('/quotes') });
  const items = useQuery({ queryKey: ['items'], queryFn: () => api<Item[]>('/items') });
  const [picking, setPicking] = useState(false), [pick, setPick] = useState(''), [note, setNote] = useState('');
  const [dialog, setDialog] = useState<{ item: { id: string; client: string }; inv: Quote | 'new' } | null>(null);
  const refresh = () => ['quotes', 'invoices', 'items', 'item', 'dashboard'].forEach(k => qc.invalidateQueries({ queryKey: [k] }));
  const billable = (items.data ?? []).filter(i => i.client);
  const invoice = async (q: Quote) => {
    setNote('');
    try { const r = await api<{ number: string }>(`/quotes/${q.id}/invoice`, 'POST'); setNote(`${r.number} created from ${q.number}. Find it under Invoices.`); refresh(); } catch (x) { setNote(errMsg(x)); }
  };

  return (
    <div>
      <PageTitle title="Quotations" sub="Send a price. When the client says yes, turn it into an invoice."
        action={<Button variant="primary" onClick={() => { setPick(billable[0]?.id ?? ''); setPicking(true); }}><Plus size={15} />New quotation</Button>} />
      {note && <p role="status" className="mb-3 text-[13px] text-slate">{note}</p>}
      {list.data && !list.data.length ? <Empty>No quotations yet. Make one for a lead and print it or save it as a PDF.</Empty> : (
        <div className="overflow-x-auto rounded-lg border border-line bg-paper">
          <table className="w-full min-w-[720px] text-left">
            <thead><tr className="border-b border-line text-[12.5px] text-slate">{['Number', 'Client', 'Date', 'Valid until', 'Status', 'Amount', ''].map(h => <th key={h} className="px-3 py-2.5 font-medium">{h}</th>)}</tr></thead>
            <tbody>{list.data?.map(q => (
              <tr key={q.id} className="border-b border-line last:border-0">
                <td className="px-3 py-2 font-medium">{q.number}</td>
                <td className="px-3 py-2">{q.client}</td>
                <td className="px-3 py-2 text-slate">{fmtDate(q.issueDate)}</td>
                <td className="px-3 py-2 text-slate">{fmtDate(q.dueDate)}</td>
                <td className="px-3 py-2">{q.status}{q.invoiceNumber && <div className="text-[12.5px] text-slate">{q.invoiceNumber}</div>}</td>
                <td className="px-3 py-2">{money(invoiceTotal(q.lines), q.currency)}</td>
                <td className="px-3 py-2"><div className="flex justify-end gap-1.5">
                  {!q.invoiceId && q.status !== 'Declined' && <Button onClick={() => invoice(q)}>Make invoice</Button>}
                  <Button variant="ghost" onClick={() => setDialog({ item: { id: q.itemId, client: q.client }, inv: q })}>Edit</Button>
                  <a href={`/quote/${q.id}`} target="_blank" rel="noopener noreferrer"><Button><Printer size={14} />Print</Button></a></div></td>
              </tr>))}</tbody>
          </table>
        </div>)}
      <Modal open={picking} onClose={() => setPicking(false)} title="Who is this quotation for?">
        {!billable.length ? <p className="text-slate">Add a lead, or put a client name on an item, first.</p> : (
          <form className="space-y-3" onSubmit={e => { e.preventDefault(); const it = billable.find(i => i.id === pick); if (it) { setPicking(false); setDialog({ item: it, inv: 'new' }); } }}>
            <Label text="Lead or project"><Select value={pick} onChange={e => setPick(e.target.value)}>{billable.map(i => <option key={i.id} value={i.id}>{i.client === i.name ? i.name : `${i.client}: ${i.name}`}</option>)}</Select></Label>
            <Button variant="primary">Continue</Button>
          </form>)}
      </Modal>
      {dialog && <InvoiceDialog quote item={dialog.item} inv={dialog.inv} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); refresh(); }} />}
    </div>
  );
}
