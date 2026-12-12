import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, invoiceTotal, money, todayStr, type Currency, type Invoice } from '../api';
import { Empty, PageTitle, Select } from '../ui';

// Money counts in the month the invoice was marked paid; older ones without that date use the issue date.
const paidOn = (v: Invoice) => v.paidAt || v.issueDate;

export default function Reports() {
  const list = useQuery({ queryKey: ['invoices'], queryFn: () => api<Invoice[]>('/invoices') });
  const [cur, setCur] = useState<Currency>('INR');
  if (!list.data) return <p className="text-slate">Loading…</p>;
  const mine = list.data.filter(v => v.currency === cur), paid = mine.filter(v => v.status === 'Paid'), due = mine.filter(v => v.status !== 'Paid');
  const total = (l: Invoice[]) => l.reduce((s, v) => s + invoiceTotal(v.lines), 0);
  const now = new Date();
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1), key = d.toLocaleDateString('en-CA').slice(0, 7);
    return { key, label: d.toLocaleDateString('en-GB', { month: 'short' }), full: d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }), amount: total(paid.filter(v => paidOn(v).startsWith(key))) };
  });
  const max = Math.max(...months.map(m => m.amount), 1);
  const by = new Map<string, number>();
  for (const v of paid) for (const l of v.lines) by.set(l.description || 'No description', (by.get(l.description || 'No description') ?? 0) + l.qty * l.rate);
  const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const overdue = due.filter(v => v.dueDate && v.dueDate < todayStr());
  const stat = (label: string, n: number, cls = '') => <div><div className="text-[13px] text-slate">{label}</div><div className={'serif text-[34px] leading-tight ' + cls}>{money(n, cur)}</div></div>;

  return (
    <div>
      <PageTitle title="Income" sub="From the invoices you’ve marked paid."
        action={<Select aria-label="Currency" className="w-auto" value={cur} onChange={e => setCur(e.target.value as Currency)}><option value="INR">INR (₹)</option><option value="USD">USD ($)</option></Select>} />
      <div className="flex flex-wrap gap-x-14 gap-y-4">
        {stat('This month', months[11].amount)}{stat('Last 12 months', months.reduce((s, m) => s + m.amount, 0))}
        {stat('Waiting to be paid', total(due))}{stat('Of that, overdue', total(overdue), overdue.length ? 'text-brick' : '')}
      </div>
      <section className="mt-10"><h2 className="mb-3 text-[15px] font-semibold">Received each month</h2>
        <ul className="flex h-52 items-end gap-1.5 rounded-lg border border-line bg-paper px-3 pb-2 pt-4">{months.map(m => (
          <li key={m.key} title={`${m.full}: ${money(m.amount, cur)}`} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
            <span className="truncate text-[11px] text-slate">{m.amount ? new Intl.NumberFormat('en-IN', { notation: 'compact' }).format(m.amount) : ''}</span>
            <span className="w-full max-w-9 rounded-t bg-pine" style={{ height: `${(m.amount / max) * 75}%` }} />
            <span className="text-[11.5px] text-slate">{m.label}</span><span className="sr-only">{money(m.amount, cur)}</span>
          </li>))}</ul></section>
      <section className="mt-10 max-w-xl"><h2 className="mb-3 text-[15px] font-semibold">What earns the most</h2>
        {top.length ? <ul className="divide-y divide-line rounded-lg border border-line bg-paper">{top.map(([name, n]) => (
          <li key={name} className="flex justify-between gap-4 px-4 py-2.5"><span className="min-w-0 truncate">{name}</span><span className="font-medium">{money(n, cur)}</span></li>))}</ul>
          : <Empty>Mark an invoice paid and it shows up here.</Empty>}</section>
    </div>
  );
}
