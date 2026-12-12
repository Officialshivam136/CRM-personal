import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Compose, { waNumber, type Channel } from './Outreach';
import { Link } from 'react-router-dom';
import { api, fmtDate, money, type Dashboard, type Ev, type Item } from '../api';
import { Empty, StageDot, cx } from '../ui';
import { Approvals } from '../Approvals';

const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

function Row({ e, today, lead, onMessage }: { e: Ev; today: string; lead?: Item; onMessage?: (lead: Item, channel: Channel) => void }) {
  const ways = lead && e.kind === 'follow-up' ? (['WhatsApp', 'Email'] as const).filter(x => (x === 'WhatsApp' ? waNumber(lead.custom.phone) : lead.custom.email)) : [];
  const label = e.date === today ? 'Today' : e.overdue ? `Overdue since ${fmtDate(e.date)}` : fmtDate(e.date);
  return (
    <li>
      <Link to={e.link ?? `/items?open=${e.itemId}`} className="group flex items-start gap-3 border-b border-line py-3 last:border-0 hover:bg-wash/60 -mx-2 px-2 rounded">
        <span className={cx('mt-1.5 size-2 shrink-0 rounded-full', e.overdue ? 'bg-brick' : e.date === today ? 'bg-saffron' : 'bg-slate/40')} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{e.title}</span>
          <span className="block truncate text-[13px] text-slate">{e.kind === 'invoice' ? 'Invoice due' : e.kind === 'reminder' ? 'Reminder' : 'Follow up'} · {e.subtitle}</span>
        </span>
        <span className={cx('shrink-0 text-[13px]', e.overdue ? 'text-brick' : 'text-slate')}>{label}</span>
      </Link>
      {ways.length > 0 && <div className="flex gap-1.5 pb-2 pl-5">{ways.map(x => <button key={x} onClick={() => onMessage!(lead!, x)} aria-label={`${x} ${lead!.name}`}
        className="h-7 cursor-pointer rounded-md border border-line bg-paper px-2 text-[12.5px] font-medium text-pine hover:border-pine">{x}</button>)}</div>}
    </li>
  );
}

export default function Today() {
  const { data, isLoading, error } = useQuery({ queryKey: ['dashboard'], queryFn: () => api<Dashboard>('/dashboard') });
  const items = useQuery({ queryKey: ['items'], queryFn: () => api<Item[]>('/items') });
  const [writing, setWriting] = useState<{ lead: Item; channel: Channel } | null>(null);
  const leadOf = (id: string) => items.data?.find(i => i.id === id && i.typeId === 'lead');
  const message = (lead: Item, channel: Channel) => setWriting({ lead, channel });
  if (isLoading) return <p className="text-slate">Loading…</p>;
  if (error || !data) return <p className="text-brick">Couldn’t load the dashboard. Refresh to try again.</p>;
  const n = data.needs.length, overdue = data.needs.filter(e => e.overdue).length;
  const headline = n === 0 ? 'Nothing needs you today.' : `${n} ${n === 1 ? 'thing needs' : 'things need'} you today.`;
  const sub = n === 0 ? (data.week.length ? `${data.week.length} coming up this week.` : 'No follow-ups or invoices are due this week.')
    : `${overdue ? `${overdue} overdue. ` : ''}${data.week.length} more coming up this week.`;
  const out = Object.entries(data.outstanding);
  const days = [...new Set(data.week.map(e => e.date))];

  return (
    <div>
      <p className="text-slate">{greet()}, Shivam.</p>
      <h1 className="serif mt-1 text-[52px] leading-[1.05]">{headline}</h1>
      <p className="mt-2 text-[15px] text-slate">{sub}</p>

      <div className="mt-8"><Approvals items={data.approvals} /></div>
      <div className="mt-2 grid gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <section aria-labelledby="needs">
          <h2 id="needs" className="mb-1 text-[15px] font-semibold">Due now</h2>
          {n ? <ul>{data.needs.map((e, i) => <Row key={i} e={e} today={data.today} lead={leadOf(e.itemId)} onMessage={message} />)}</ul>
            : <Empty>You’re clear. Set a follow-up date on any item and it will show up here.</Empty>}
        </section>
        <section aria-labelledby="week">
          <h2 id="week" className="mb-3 text-[15px] font-semibold">Next 7 days</h2>
          {days.length ? days.map(d => (
            <div key={d} className="mb-4 grid grid-cols-[56px_minmax(0,1fr)] gap-3">
              <div><div className="serif text-[28px] leading-none">{new Date(d + 'T00:00:00').getDate()}</div>
                <div className="text-[12.5px] text-slate">{new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short' })} {new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { month: 'short' })}</div></div>
              <ul>{data.week.filter(e => e.date === d).map((e, i) => <Row key={i} e={e} today={data.today} />)}</ul>
            </div>)) : <p className="text-slate">Nothing scheduled.</p>}
        </section>
      </div>
      <Compose target={writing} onClose={() => setWriting(null)} />

      <section className="mt-12 border-t border-line pt-8" aria-labelledby="health">
        <h2 id="health" className="mb-5 text-[15px] font-semibold">Portfolio</h2>
        {data.totalItems === 0 ? <Empty>No items yet. <Link to="/items" className="font-medium text-pine underline">Add your first item</Link>.</Empty> : (
          <div className="grid gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <div className="space-y-5">
              {data.byType.filter(t => t.stages.some(s => s.count)).map(t => (
                <div key={t.typeId}>
                  <div className="mb-1.5 text-[13px] font-medium">{t.name}</div>
                  <ul className="flex flex-wrap gap-x-6 gap-y-1">
                    {t.stages.map(s => <li key={s.stage} className="flex items-center gap-2 text-[14px]"><StageDot stage={s.stage} />
                      <span className="text-slate">{s.stage}</span><span className="font-semibold">{s.count}</span></li>)}
                  </ul>
                </div>))}
            </div>
            <div className="space-y-5">
              <div>
                <div className="mb-1 text-[13px] font-medium">Unpaid invoices</div>
                {out.length ? out.map(([c, v]) => <div key={c} className="serif text-[34px] leading-tight">{money(v, c)}</div>)
                  : <p className="text-slate">All invoices are paid.</p>}
              </div>
              {(data.attention.length > 0 || data.hosting.length > 0) && (
                <div>
                  <div className="mb-1 text-[13px] font-medium">Needs attention</div>
                  <ul>{data.attention.map(a => <li key={a.id}><Link className="flex items-center gap-2 py-1 hover:underline" to={`/items?open=${a.id}`}><StageDot stage="Attention" />{a.name}<span className="text-slate">· {a.type}</span></Link></li>)}{data.hosting.map(h => <li key={h.provider + h.ref}><Link className="flex items-center gap-2 py-1 hover:underline" to="/hosting"><StageDot stage="Attention" />{h.name}<span className="text-slate">· {h.detail}</span></Link></li>)}</ul>
                </div>)}
            </div>
          </div>)}
      </section>
    </div>
  );
}
