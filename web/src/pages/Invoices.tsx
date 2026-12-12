import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Printer } from 'lucide-react';
import { api, fmtDate, invoiceTotal, money, todayStr, type Invoice, type Item } from '../api';
import { Button, Empty, Label, Modal, PageTitle, Select, cx } from '../ui';
import { InvoiceDialog } from './ItemDrawer';

export default function Invoices() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['invoices'], queryFn: () => api<Invoice[]>('/invoices') });
  const items = useQuery({ queryKey: ['items'], queryFn: () => api<Item[]>('/items') });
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
      {dialog && <InvoiceDialog item={dialog.item} inv={dialog.inv} onClose={() => setDialog(null)} onSaved={done} />}
    </div>
  );
}
