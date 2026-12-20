import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { BriefcaseBusiness, Plus, RefreshCw } from 'lucide-react';
import { api } from '../api';
import { Button, Empty, PageTitle, Select, cx, errMsg } from '../ui';

type AppHint = '' | 'Offer' | 'Interview' | 'Rejected' | 'Applied';
type Mail = { id: string; account: string; from: string; fromEmail?: string; subject: string; snippet: string; date: number; unread: boolean; url: string; hint?: AppHint };
type Data = { configured: boolean; redirectUri: string; important: Mail[]; linkedin: Mail[]; instagram: Mail[]; applications: Mail[];
  accounts: { id: string; email: string; lastSyncAt: string | null; lastError: string }[] };

const HINT_STYLE: Record<Exclude<AppHint, ''>, string> = {
  Offer: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  Interview: 'bg-saffron/15 text-saffron',
  Rejected: 'bg-brick/15 text-brick',
  Applied: 'bg-pine-soft text-pine',
};

const when = (ms: number) => { const d = new Date(ms); return d.toDateString() === new Date().toDateString()
  ? d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };

export default function MailPage() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<'important' | 'applications' | 'linkedin' | 'instagram'>('important');
  const [err, setErr] = useState(''), [only, setOnly] = useState('');
  const q = useQuery({ queryKey: ['mail'], queryFn: () => api<Data>('/mail'), refetchInterval: 5 * 60_000 });
  const refresh = useMutation({ mutationFn: () => api<Data>('/mail?fresh=1'), onSuccess: d => { qc.setQueryData(['mail'], d); qc.invalidateQueries({ queryKey: ['job-mail'] }); }, onError: e => setErr(errMsg(e)) });
  const connect = async () => { setErr(''); try { location.href = (await api<{ url: string }>('/mail/connect', 'POST')).url; } catch (e) { setErr(errMsg(e)); } };
  const disconnect = async (id: string, email: string) => {
    if (!confirm(`Stop showing mail from ${email}?`)) return;
    await api(`/mail/accounts/${id}`, 'DELETE'); qc.invalidateQueries({ queryKey: ['mail'] }); qc.invalidateQueries({ queryKey: ['job-mail'] });
  };

  if (q.error) return <p role="alert" className="text-brick">Couldn’t load mail: {errMsg(q.error)}</p>;
  if (!q.data) return <p className="text-slate">Fetching your mail…</p>;
  const d = q.data, pickd = d.accounts.some(a => a.email === only) ? only : '';
  const from = (l: Mail[]) => (pickd ? l.filter(m => m.account === pickd) : l), list = from(d[tab]), banner = err || params.get('error');
  const many = d.accounts.length > 1;

  return (
    <div>
      <PageTitle title="Mail" sub="Important mail, job applications and LinkedIn alerts. Read-only: nothing is sent, changed or saved here."
        action={d.accounts.length > 0 && <div className="flex gap-2">
          <Button onClick={() => refresh.mutate()} disabled={refresh.isPending}><RefreshCw size={14} className={cx(refresh.isPending && 'animate-spin')} />Refresh</Button>
          <Button onClick={connect}><Plus size={15} />Add another Gmail</Button></div>} />

      {banner && <p role="alert" className="mb-4 rounded-lg border border-brick/40 bg-paper px-4 py-3 text-brick">{banner} <button className="cursor-pointer underline" onClick={() => { setErr(''); setParams({}); }}>Dismiss</button></p>}

      {!d.accounts.length ? (
        <div className="max-w-xl space-y-3">
          <p>Connect your Gmail to see what matters without opening your inbox. You’ll sign in on Google and allow read-only access.</p>
          <p className="text-slate">{d.configured ? 'LinkedIn alerts and job application emails show up here automatically.' : 'First add your Google app credentials on the Social page.'}</p>
          <Button variant="primary" disabled={!d.configured} onClick={connect}>Connect Gmail</Button>
        </div>
      ) : (
        <>
          <ul className="mb-5 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-slate">
            {d.accounts.map(a => <li key={a.id}>{a.email} <button className="cursor-pointer text-pine underline" onClick={() => disconnect(a.id, a.email)}>Disconnect</button>
              {a.lastError && <span className="block text-brick">{a.lastError}</span>}</li>)}
          </ul>
          {many && <Select aria-label="Which account" className="mb-4 w-auto" value={pickd} onChange={e => setOnly(e.target.value)}>
            <option value="">All {d.accounts.length} accounts</option>{d.accounts.map(a => <option key={a.id}>{a.email}</option>)}</Select>}
          <div className="mb-4 flex flex-wrap items-center gap-1 border-b border-line" role="tablist">
            {([['important', 'Important'], ['applications', 'Applications'], ['linkedin', 'LinkedIn'], ['instagram', 'Instagram']] as const).map(([k, label]) => (
              <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                className={cx('-mb-px cursor-pointer border-b-2 px-3 py-2 text-[14px]', tab === k ? 'border-pine font-medium text-pine' : 'border-transparent text-slate hover:text-ink')}>
                {label} <span className="text-slate">{from(d[k]).length}</span></button>))}
            {tab === 'applications' && (
              <Link to="/jobs?tab=emails" className="mb-1 ml-auto inline-flex items-center gap-1.5 rounded-md border border-line bg-paper px-2.5 py-1 text-[12.5px] font-medium text-pine hover:border-pine">
                <BriefcaseBusiness size={13} />Open Job applications
              </Link>
            )}
          </div>
          {!list.length ? <Empty>{tab === 'linkedin' ? 'No LinkedIn emails in the last 14 days. Check that LinkedIn email notifications are on.'
            : tab === 'instagram' ? 'No Instagram emails in the last 14 days. Check that Instagram email notifications are on.'
            : tab === 'applications' ? 'No job application, interview or recruiter emails found in the last 30 days.'
            : 'Nothing marked important in the last 14 days.'}</Empty> : (
            <ul className="divide-y divide-line rounded-lg border border-line bg-paper">
              {list.map(m => (
                <li key={m.account + m.id}>
                  <a href={m.url} target="_blank" rel="noreferrer" className="grid gap-x-4 px-4 py-3 hover:bg-wash sm:grid-cols-[190px_1fr_auto]">
                    <span className={cx('truncate', m.unread ? 'font-semibold' : 'text-slate')}>{m.unread && <span className="mr-2 inline-block size-2 rounded-full bg-saffron" aria-label="Unread" />}{m.from}</span>
                    <span className="min-w-0">
                      <span className="flex items-center gap-2">
                        <span className={cx('truncate', m.unread && 'font-semibold')}>{m.subject}</span>
                        {m.hint && <span className={cx('shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium', HINT_STYLE[m.hint])}>{m.hint}</span>}
                      </span>
                      <span className="block truncate text-[13px] text-slate">{m.snippet}{many && ` (${m.account})`}</span></span>
                    <span className="text-[13px] text-slate">{when(m.date)}</span>
                  </a>
                </li>))}
            </ul>)}
        </>
      )}
    </div>);
}
