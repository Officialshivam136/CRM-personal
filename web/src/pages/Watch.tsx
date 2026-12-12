// Your own and clients' sites: is each one up, and when do its certificate and domain run out.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, fmtDate } from '../api';
import { Button, cx, errMsg } from '../ui';

type Site = { host: string; name: string; url: string; sslExpires: string; domainExpires: string; checkedAt: string; problems: string[] };
type State = { sites: Site[]; watching: number };

export default function Watch() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['watch'], queryFn: () => api<State>('/watch') });
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const check = async () => { setBusy(true); setErr('');
    try { qc.setQueryData(['watch'], await api<State>('/watch', 'POST')); qc.invalidateQueries({ queryKey: ['dashboard'] }); } catch (x) { setErr(errMsg(x)); } setBusy(false); };
  if (!q.data) return null;
  const sites = [...q.data.sites].sort((a, b) => b.problems.length - a.problems.length);
  return (
    <section className="mb-10">
      <div className="mb-2 flex items-center justify-between gap-3"><h2 className="text-[15px] font-semibold">Site watch</h2>
        <Button onClick={check} disabled={busy || !q.data.watching}>{busy ? 'Checking…' : 'Check now'}</Button></div>
      <p className="mb-3 text-[13px] text-slate">Every 6 hours while the CRM is running. It watches the {q.data.watching} site{q.data.watching === 1 ? '' : 's'} found in your item links and hosting accounts. Problems also show on Today.</p>
      {err && <p role="alert" className="mb-2 text-brick">{err}</p>}
      {sites.length > 0 && <div className="overflow-x-auto rounded-lg border border-line bg-paper">
        <table className="w-full min-w-[640px] text-left">
          <thead><tr className="border-b border-line text-[12.5px] text-slate">{['Site', 'Now', 'SSL until', 'Domain until'].map(h => <th key={h} className="px-3 py-2.5 font-medium">{h}</th>)}</tr></thead>
          <tbody>{sites.map(s => (
            <tr key={s.host} className="border-b border-line last:border-0">
              <td className="px-3 py-2"><a className="font-medium hover:text-pine" href={s.url} target="_blank" rel="noopener noreferrer">{s.name}</a><div className="text-[12.5px] text-slate">{s.host}</div></td>
              <td className={cx('px-3 py-2', s.problems.length ? 'text-brick' : 'text-pine')}>{s.problems.join(', ') || 'Working'}</td>
              <td className="px-3 py-2 text-slate">{fmtDate(s.sslExpires) || 'Unknown'}</td>
              <td className="px-3 py-2 text-slate">{fmtDate(s.domainExpires) || 'Unknown'}</td>
            </tr>))}</tbody>
        </table></div>}
    </section>
  );
}
