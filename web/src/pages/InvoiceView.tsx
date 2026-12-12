import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { useQuery } from '@tanstack/react-query';
import { api, fmtDate, invoiceTotal, money, type Business, type Invoice } from '../api';
import { Button } from '../ui';

export default function InvoiceView({ quote }: { quote?: boolean }) {
  const { id } = useParams();
  const { data: inv, error } = useQuery({ queryKey: [quote ? 'quote' : 'invoice', id], queryFn: () => api<Invoice>(`/${quote ? 'quotes' : 'invoices'}/${id}`) });
  const biz = useQuery({ queryKey: ['business'], queryFn: () => api<Business>('/business') }).data;
  const total = inv ? invoiceTotal(inv.lines) : 0;
  const [qr, setQr] = useState('');
  // A UPI payment link as a QR code. UPI is rupees only, and a paid invoice needs none.
  const pay = !quote && inv && biz?.upi && inv.currency === 'INR' && inv.status !== 'Paid' && total > 0
    ? `upi://pay?pa=${encodeURIComponent(biz.upi)}&pn=${encodeURIComponent(biz.name || biz.upi)}&am=${total.toFixed(2)}&cu=INR&tn=${encodeURIComponent(inv.number)}` : '';
  useEffect(() => { setQr(''); if (pay) QRCode.toDataURL(pay, { width: 320, margin: 1 }).then(setQr); }, [pay]);
  if (error) return <p className="p-10 text-brick">{quote ? 'Quotation' : 'Invoice'} not found.</p>;
  if (!inv) return <p className="p-10 text-slate">Loading…</p>;
  return (
    <div className="mx-auto min-h-full max-w-[780px] bg-paper px-10 py-10 print:p-0">
      <div className="no-print mb-8 flex justify-end"><Button variant="primary" onClick={() => window.print()}>Print or save as PDF</Button></div>
      {biz && !biz.name && <p className="no-print mb-5 rounded-lg border border-saffron bg-saffron-soft px-4 py-3">Add your business name and payment details under Settings so they print on invoices.</p>}
      {biz?.name && <div className="mb-7"><div className="text-[20px] font-semibold">{biz.name}</div>
        <div className="whitespace-pre-line text-slate">{[biz.address, [biz.phone, biz.email].filter(Boolean).join(', '), biz.taxId && `Tax ID: ${biz.taxId}`].filter(Boolean).join('\n')}</div></div>}
      <header className="flex items-start justify-between border-b-2 border-ink pb-5">
        <h1 className="serif text-[44px] leading-none">{quote ? 'Quotation' : 'Invoice'}</h1>
        <dl className="text-right leading-relaxed"><dt className="sr-only">Number</dt><dd className="text-[18px] font-semibold">{inv.number}</dd>
          <dd className="text-slate">Issued {fmtDate(inv.issueDate)}</dd>{inv.dueDate && <dd className="text-slate">{quote ? 'Valid until' : 'Due'} {fmtDate(inv.dueDate)}</dd>}
          <dd className="mt-1 inline-block rounded border border-ink px-2 text-[12px] font-semibold uppercase">{inv.status}</dd></dl>
      </header>
      <section className="my-7"><div className="text-[13px] text-slate">{quote ? 'Prepared for' : 'Billed to'}</div><div className="text-[18px] font-semibold">{inv.client}</div>{inv.itemName !== inv.client && <div className="text-slate">{inv.itemName}</div>}</section>
      <table className="w-full text-left"><thead><tr className="border-b border-line text-[13px] text-slate">
        <th className="py-2 font-medium">Description</th><th className="py-2 text-right font-medium">Qty</th><th className="py-2 text-right font-medium">Rate</th><th className="py-2 text-right font-medium">Amount</th></tr></thead>
        <tbody>{inv.lines.map((l, i) => <tr key={i} className="border-b border-line"><td className="py-2.5">{l.description}</td><td className="py-2.5 text-right">{l.qty}</td>
          <td className="py-2.5 text-right">{money(l.rate, inv.currency)}</td><td className="py-2.5 text-right">{money(l.qty * l.rate, inv.currency)}</td></tr>)}</tbody>
        <tfoot><tr><td colSpan={3} className="pt-4 text-right font-semibold">Total</td><td className="serif pt-3 text-right text-[30px]">{money(total, inv.currency)}</td></tr></tfoot></table>
      {qr && <section className="mt-8 flex break-inside-avoid items-center gap-4"><img src={qr} alt="UPI payment QR code" width={132} height={132} />
        <div><div className="font-semibold">Scan to pay {money(total, inv.currency)}</div><div className="text-slate">Any UPI app. UPI ID: {biz?.upi}</div></div></section>}
      {!quote && biz?.payment && <section className="mt-8"><div className="text-[13px] text-slate">How to pay</div><div className="whitespace-pre-wrap">{biz.payment}</div></section>}
      {inv.notes && <p className="mt-8 whitespace-pre-wrap text-slate">{inv.notes}</p>}
    </div>
  );
}
