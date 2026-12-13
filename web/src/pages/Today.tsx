import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import Compose, { waNumber, type Channel } from './Outreach';
import { Link } from 'react-router-dom';
import { api, fmtDate, money, type Dashboard, type Ev, type Item } from '../api';
import { Empty, StageDot, cx } from '../ui';
import { Approvals } from '../Approvals';
import { CountUp, DayArt, EmptyArt } from '../fx';
import { Bell, CalendarDays, FileText, Plus, Search, Sparkles, Target, TrendingUp, Trophy } from 'lucide-react';
import { useProfile } from '../shell';

const QUICK = [['/leads', 'Add or open leads', Plus], ['/leads?find=1', 'Find new leads', Search], ['/quotations', 'Quotations', FileText], ['/gemini', 'Ask Gemini', Sparkles]] as const;
const Panel = ({ icon: Icon, tone, title, id, children }: { icon: typeof Bell; tone: string; title: string; id: string; children: ReactNode }) => (
  <section aria-labelledby={id} className="flex flex-col rounded-2xl border border-line bg-paper">
    <h2 id={id} className="flex items-center gap-2.5 border-b border-line px-5 py-3.5 text-[15px] font-semibold"><Icon size={18} className={tone} />{title}</h2>
    <div className="flex-1 px-5 py-3">{children}</div>
  </section>
);
const BARS = ['#4a6fa5', '#8b5cf6', '#d9901a', '#22c55e', '#94a3b8'];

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
  const me = useProfile();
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
  const leadStages = data.byType.find(t => t.typeId === 'lead')?.stages ?? [];
  const total = leadStages.reduce((s, x) => s + x.count, 0), won = leadStages.find(s => s.stage === 'Won')?.count ?? 0, lost = leadStages.find(s => s.stage === 'Lost')?.count ?? 0;
  const days = [...new Set(data.week.map(e => e.date))];

  return (
    <div>
      <div className="hero flex items-center justify-between gap-6 rounded-3xl px-6 py-7 md:px-9">
        <div>
          <p className="font-medium text-amber-300">{greet()}, {me.name || 'Shivam'} <span className="wave">👋</span></p>
          <h1 className="serif mt-1 text-[40px] leading-[1.05] md:text-[50px]">{headline}</h1>
          <p className="mt-2 text-[15px] text-white/75">{sub}</p>
          <div className="mt-5 flex flex-wrap gap-2">{QUICK.map(([to, label, Icon]) => <Link key={label} to={to} className="jitter flex h-10 items-center gap-2 rounded-lg border border-white/15 bg-white/10 px-4 text-[13.5px] font-medium transition hover:-translate-y-0.5 hover:border-amber-300/60 hover:bg-white/20"><Icon size={15} />{label}</Link>)}</div>
        </div>
        <DayArt />
      </div>
      <ul className="mt-5 grid grid-cols-2 gap-4 lg:grid-cols-4">{([
        ['Due now', n, Bell, 'text-saffron', '#d9901a', n ? (overdue ? `${overdue} overdue` : 'Due today') : 'All caught up', '/'],
        ['Next 7 days', data.week.length, CalendarDays, 'text-pine', '#2aa183', data.week.length ? 'Coming up' : 'Nothing pending', '/'],
        ['Leads', total, Target, 'text-violet-400', '#8b5cf6', `${total - won - lost} still open`, '/leads'],
        ['Won', won, Trophy, 'text-saffron', '#d9901a', total ? `${Math.round(won / total * 100)}% of all leads` : 'No leads yet', '/leads'],
      ] as const).map(([label, value, Icon, tone, glow, note, to]) => (
        <li key={label} className="rounded-2xl border border-line bg-paper" style={{ boxShadow: `inset -40px -40px 60px -50px ${glow}66` }}>
          <Link to={to} className="jitter block p-5">
            <span className="flex items-start justify-between text-[14px] text-slate">{label}
              <span className={cx('grid size-10 place-items-center rounded-xl border border-line', tone, label === 'Due now' && value > 0 && 'ring-now')} style={{ background: `${glow}22` }}><Icon size={19} /></span></span>
            <span className="serif block text-[46px] leading-none"><CountUp value={value} /></span>
            <span className="mt-2 flex items-center gap-1.5 text-[13px] text-slate">{label === 'Due now' && !n && <TrendingUp size={14} className="text-pine" />}{note}</span>
          </Link>
        </li>))}</ul>
      {leadStages.some(s => s.count) && (
        <div className="mt-3 rounded-2xl border border-line bg-paper p-4">
          <div className="mb-2 text-[13px] font-medium">Lead pipeline</div>
          <div className="flex h-3 overflow-hidden rounded-full bg-wash">{leadStages.map((s, i) => s.count > 0 && <span key={s.stage} title={`${s.stage}: ${s.count}`} className="bar h-full" style={{ flexGrow: s.count, background: BARS[i % BARS.length], animationDelay: `${i * .12}s` }} />)}</div>
          <div className="mt-2 flex flex-wrap gap-x-5 text-[12.5px] text-slate">{leadStages.map((s, i) => <span key={s.stage} className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: BARS[i % BARS.length] }} />{s.stage} <b className="text-ink">{s.count}</b></span>)}</div>
        </div>)}

      <div className="mt-8"><Approvals items={data.approvals} /></div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel icon={Bell} tone="text-saffron" title="Due now" id="needs">
          {n ? <ul>{data.needs.map((e, i) => <Row key={i} e={e} today={data.today} lead={leadOf(e.itemId)} onMessage={message} />)}</ul>
            : <div className="py-4 text-center text-slate"><EmptyArt /><p className="mx-auto max-w-[42ch]">🎉 You’re clear. Set a follow-up date on any item and it will show up here.</p></div>}
        </Panel>
        <Panel icon={CalendarDays} tone="text-slate" title="Next 7 days" id="week">
          {days.length ? days.map(d => (
            <div key={d} className="mb-4 grid grid-cols-[56px_minmax(0,1fr)] gap-3">
              <div><div className="serif text-[28px] leading-none">{new Date(d + 'T00:00:00').getDate()}</div>
                <div className="text-[12.5px] text-slate">{new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short' })} {new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { month: 'short' })}</div></div>
              <ul>{data.week.filter(e => e.date === d).map((e, i) => <Row key={i} e={e} today={data.today} />)}</ul>
            </div>)) : <>
              <p className="border-b border-line pb-4 text-slate">Nothing scheduled.</p>
              <p className="mt-4 text-slate">Upcoming timeline</p>
              <div aria-hidden className="mt-3 space-y-5 opacity-70">{[0, 1].map(i => <div key={i} className="flex gap-4">
                <span className="mt-0.5 size-3.5 shrink-0 rounded-full border-2 border-line" />
                <span className="flex-1 space-y-2"><span className="block h-3 w-3/4 rounded-full bg-wash" /><span className="block h-2 w-1/2 rounded-full bg-wash" /></span></div>)}</div></>}
        </Panel>
      </div>
      <Compose target={writing} onClose={() => setWriting(null)} />

      <section className="mt-12 border-t border-line pt-8" aria-labelledby="health">
        <h2 id="health" className="mb-5 text-[15px] font-semibold">📊 Portfolio</h2>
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
