import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, ExternalLink, Mail, Plus, UserRound } from 'lucide-react';
import { api, fmtDate, todayStr, type Item, type ItemType } from '../api';
import { Button, Empty, Input, Label, Modal, PageTitle, Select, Textarea, cx, errMsg } from '../ui';
import { CountUp, confetti } from '../fx';
import ItemDrawer from './ItemDrawer';
import { FollowUp } from './Items';

const MOOD: Record<string, string> = { Saved: '🔖', Applied: '📨', Interview: '🎤', Offer: '🎉', Rejected: '💤' };
const role = (i: Item) => i.name.split(' — ')[0];
type About = { about: string; gemini: boolean; claude: boolean };
const useAbout = () => useQuery({ queryKey: ['job-about'], queryFn: () => api<About>('/jobs/about') }).data;

export default function Jobs() {
  const qc = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const [adding, setAdding] = useState(false), [about, setAbout] = useState(false), [writing, setWriting] = useState<Item | null>(null);
  const [tab, setTab] = useState<'pipeline' | 'list'>('pipeline'), [q, setQ] = useState('');
  useEffect(() => { if (!sp.has('new')) return; setAdding(true); const n = new URLSearchParams(sp); n.delete('new'); setSp(n, { replace: true }); }, [sp, setSp]);
  const types = useQuery({ queryKey: ['types'], queryFn: () => api<ItemType[]>('/types') });
  const items = useQuery({ queryKey: ['items'], queryFn: () => api<Item[]>('/items') });
  const t = types.data?.find(x => x.id === 'job');
  const all = (items.data ?? []).filter(i => i.typeId === 'job');
  const want = q.trim().toLowerCase();
  const jobs = want ? all.filter(i => [i.name, i.custom.location, i.custom.source, i.status].some(x => x?.toLowerCase().includes(want))) : all;
  const refresh = () => ['items', 'dashboard'].forEach(k => qc.invalidateQueries({ queryKey: [k] }));
  const move = useMutation({ mutationFn: ({ id, status }: { id: string; status: string }) => api(`/items/${id}`, 'PATCH', { status }),
    onSuccess: (_, v) => { if (v.status === 'Offer') confetti(); refresh(); }, onError: e => alert(errMsg(e)) });
  const open = (id: string | null) => { const n = new URLSearchParams(sp); id ? n.set('open', id) : n.delete('open'); setSp(n, { replace: true }); };
  if (types.data && !t) return <Empty>The Job application type was deleted. Add it again on the Types screen.</Empty>;

  const count = (...s: string[]) => all.filter(i => s.includes(i.status)).length;
  const applied = all.length - count('Saved'), replies = count('Interview', 'Offer', 'Rejected');
  const stage = (i: Item, cls: string) => <Select aria-label={`Stage of ${i.name}`} className={cx('h-7 text-[13px]', cls)} value={i.status} onChange={e => move.mutate({ id: i.id, status: e.target.value })}>
    {t?.stages.map(s => <option key={s} value={s}>{MOOD[s] ? `${MOOD[s]} ${s}` : s}</option>)}</Select>;
  const small = 'flex h-7 cursor-pointer items-center gap-1 rounded-md border border-line bg-paper px-2 text-[12.5px] font-medium text-pine hover:border-pine';
  const actions = (i: Item) => <div className="flex flex-wrap gap-1.5">
    <button onClick={() => setWriting(i)} aria-label={`Write for ${i.name}`} className={small}><Mail size={13} />Write</button>
    {/^https?:\/\//i.test(i.link) && <a href={i.link} target="_blank" rel="noopener noreferrer" className={small}><ExternalLink size={13} />Posting</a>}</div>;

  return (
    <div>
      <PageTitle title="Job applications" sub={all.length ? `${applied} sent. ${count('Interview')} in interviews.` : 'Every job you want, from saved to offer.'}
        action={<div className="flex flex-wrap justify-end gap-2">
          {all.length > 0 && <a href="/api/jobs/export/csv" download className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-paper px-3 text-[13px] font-medium hover:border-slate/50"><Download size={15} />Download CSV</a>}
          <Button onClick={() => setAbout(true)}><UserRound size={15} />About me</Button>
          <Button variant="primary" onClick={() => setAdding(true)}><Plus size={15} />Add application</Button></div>} />

      <ul className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">{([['📨', 'Sent', applied, ''], ['🎤', 'Interviews', count('Interview'), ''], ['🎉', 'Offers', count('Offer'), ''], ['📊', 'Heard back', applied ? Math.round(replies / applied * 100) : 0, '%']] as const).map(([icon, label, value, unit]) => (
        <li key={label} className="flex items-center gap-3 rounded-2xl border border-line bg-paper p-4"><span className="title-ico bg-wash" aria-hidden>{icon}</span>
          <span><span className="serif block text-[32px] leading-none"><CountUp value={value} />{unit}</span><span className="text-[12.5px] text-slate">{label}</span></span></li>))}</ul>

      <div className="mb-4 flex flex-wrap items-center gap-2 border-b border-line">
        {(['pipeline', 'list'] as const).map(k => <button key={k} onClick={() => setTab(k)} aria-pressed={tab === k} className={cx('-mb-px cursor-pointer border-b-2 px-3 py-2 capitalize', tab === k ? 'border-pine font-medium text-pine' : 'border-transparent text-slate')}>{k}</button>)}
        <Input aria-label="Filter applications" placeholder="Filter by role, company, city" value={q} onChange={e => setQ(e.target.value)} className="mb-2 ml-auto w-64" />
      </div>

      {items.data && !all.length ? <Empty>No applications yet. Add the first job you want to apply for.</Empty>
        : tab === 'list' ? (
          <div className="overflow-x-auto rounded-lg border border-line bg-paper"><table className="w-full min-w-[720px] text-left">
            <thead><tr className="border-b border-line text-[12.5px] text-slate">{['Role', 'Stage', 'Applied on', 'Follow-up', ''].map(h => <th key={h} className="px-3 py-2.5 font-medium">{h}</th>)}</tr></thead>
            <tbody>{jobs.map(i => <tr key={i.id} className="border-b border-line align-top last:border-0">
              <td className="px-3 py-2"><button onClick={() => open(i.id)} className="cursor-pointer text-left font-medium hover:text-pine">{role(i)}</button>
                <div className="text-[12.5px] text-slate">{[i.client, i.custom.location].filter(Boolean).join(' · ')}</div></td>
              <td className="px-3 py-2">{stage(i, 'w-auto')}</td><td className="px-3 py-2 text-[13px] text-slate">{i.custom.appliedOn ? fmtDate(i.custom.appliedOn) : ''}</td>
              <td className="px-3 py-2"><FollowUp d={i.nextFollowUp} /></td><td className="px-3 py-2">{actions(i)}</td></tr>)}</tbody></table></div>)
        : (
          <div className="-mx-1 flex items-start gap-3 overflow-x-auto px-1 pb-4">
            {t?.stages.map(s => { const col = jobs.filter(i => i.status === s); return (
              <section key={s} aria-label={s} className="min-w-[170px] flex-1 rounded-lg bg-wash/70 p-2" onDragOver={e => e.preventDefault()}
                onDrop={e => { const id = e.dataTransfer.getData('text/plain'); if (all.some(j => j.id === id && j.status !== s)) move.mutate({ id, status: s }); }}>
                <h3 className="flex items-center gap-2 px-2 pb-2 pt-1 text-[13px] font-semibold"><span aria-hidden>{MOOD[s]}</span>{s}<span className="ml-auto rounded-full bg-paper px-2 text-[12px] font-medium text-slate">{col.length}</span></h3>
                <ul className="space-y-2">{col.map(i => (
                  <li key={i.id} draggable onDragStart={e => e.dataTransfer.setData('text/plain', i.id)} className="cursor-grab space-y-1.5 rounded-xl border border-line bg-paper p-3 active:cursor-grabbing">
                    <button onClick={() => open(i.id)} className="cursor-pointer text-left font-medium leading-tight hover:text-pine">{role(i)}</button>
                    <div className="text-[13px] text-slate">{[i.client, i.custom.location].filter(Boolean).join(' · ')}</div>
                    {i.custom.salary && <div className="text-[13px]">{i.custom.salary}</div>}
                    {i.custom.appliedOn && <div className="text-[12px] text-slate">Applied {fmtDate(i.custom.appliedOn)}</div>}
                    {i.nextFollowUp && <div><FollowUp d={i.nextFollowUp} /></div>}
                    {actions(i)}{stage(i, '')}
                  </li>))}</ul>
              </section>); })}
          </div>)}

      <AddJob open={adding} onClose={() => setAdding(false)} onAdded={refresh} />
      <AboutMe open={about} onClose={() => setAbout(false)} />
      <Letter key={writing?.id ?? ''} job={writing} onClose={() => setWriting(null)} onSent={() => { setWriting(null); refresh(); }} />
      {sp.get('open') && <ItemDrawer key={sp.get('open')!} id={sp.get('open')!} types={types.data ?? []} onClose={() => open(null)} />}
    </div>
  );
}

const blank = { role: '', company: '', status: 'Saved', link: '', location: '', salary: '', contact: '', email: '', source: '', nextFollowUp: '', notes: '' };
function AddJob({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: () => void }) {
  const [f, setF] = useState(blank), [err, setErr] = useState('');
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    const custom = Object.fromEntries((['company', 'location', 'salary', 'contact', 'email', 'source'] as const).filter(k => f[k].trim()).map(k => [k, f[k].trim()]));
    try {
      await api('/items', 'POST', { typeId: 'job', name: `${f.role.trim()} — ${f.company.trim()}`.slice(0, 200), client: f.company.trim().slice(0, 200), status: f.status,
        link: f.link.trim(), notes: f.notes, custom, nextFollowUp: f.nextFollowUp });
      setF(blank); onAdded(); onClose();
    } catch (x) { setErr(errMsg(x)); }
  };
  return (
    <Modal open={open} onClose={onClose} title="Add application" wide>
      <form onSubmit={save} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Label text="Role"><Input autoFocus required value={f.role} onChange={set('role')} /></Label>
          <Label text="Company"><Input required value={f.company} onChange={set('company')} /></Label>
          <Label text="Stage"><Select value={f.status} onChange={set('status')}>{Object.keys(MOOD).map(s => <option key={s}>{s}</option>)}</Select></Label>
          <Label text="Job posting link"><Input type="url" placeholder="https://" value={f.link} onChange={set('link')} /></Label>
          <Label text="Location"><Input placeholder="Jaipur, Remote…" value={f.location} onChange={set('location')} /></Label>
          <Label text="Salary"><Input value={f.salary} onChange={set('salary')} /></Label>
          <Label text="Contact person"><Input value={f.contact} onChange={set('contact')} /></Label>
          <Label text="Contact email"><Input type="email" value={f.email} onChange={set('email')} /></Label>
          <Label text="Found on"><Input placeholder="LinkedIn, Naukri, referral…" value={f.source} onChange={set('source')} /></Label>
          <Label text="Follow up or deadline"><Input type="date" min={todayStr()} value={f.nextFollowUp} onChange={set('nextFollowUp')} /></Label>
        </div>
        <Label text="Job description and notes"><Textarea rows={4} placeholder="Paste the job description here. Cover letters are written from it." value={f.notes} onChange={set('notes')} /></Label>
        {err && <p role="alert" className="text-brick">{err}</p>}
        <div className="flex justify-end gap-2"><Button type="button" onClick={onClose}>Cancel</Button><Button variant="primary">Add application</Button></div>
      </form>
    </Modal>
  );
}

function AboutMe({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient(), saved = useAbout()?.about ?? '';
  const [text, setText] = useState<string | null>(null), [err, setErr] = useState('');
  const close = () => { setText(null); setErr(''); onClose(); };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await api('/jobs/about', 'PUT', { about: text ?? saved }); await qc.invalidateQueries({ queryKey: ['job-about'] }); close(); } catch (x) { setErr(errMsg(x)); }
  };
  return (
    <Modal open={open} onClose={close} title="About me" wide>
      <form onSubmit={save} className="space-y-3">
        <Textarea aria-label="About me" rows={9} maxLength={3000} placeholder={'I am a web developer with 2 years of experience in React and Node…\n\nSkills, projects, achievements'} value={text ?? saved} onChange={e => setText(e.target.value)} />
        <p className="text-[13px] text-slate">Cover letters use this. The first paragraph goes into the simple template. If you write with AI, all of it is sent to Gemini or Claude, so leave out anything private.</p>
        {err && <p role="alert" className="text-brick">{err}</p>}
        <div className="flex justify-end gap-2"><Button type="button" onClick={close}>Cancel</Button><Button variant="primary">Save</Button></div>
      </form>
    </Modal>
  );
}

function Letter({ job, onClose, onSent }: { job: Item | null; onClose: () => void; onSent: () => void }) {
  const about = useAbout();
  const [kind, setKind] = useState<'letter' | 'follow-up'>(job && job.status !== 'Saved' ? 'follow-up' : 'letter');
  const [subject, setSubject] = useState(''), [text, setText] = useState(''), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const write = async (provider: 'template' | 'gemini' | 'claude', what = kind) => {
    if (!job) return;
    setBusy(true); setMsg('');
    try { const r = await api<{ subject: string; message: string }>(`/jobs/${job.id}/letter`, 'POST', { kind: what, provider }); setSubject(r.subject); setText(r.message); }
    catch (e) { setMsg(errMsg(e)); }
    setBusy(false);
  };
  useEffect(() => { write('template'); }, []); // eslint-disable-line
  const to = job?.custom.email ?? '';
  const href = `mailto:${encodeURIComponent(to).replace('%40', '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
  const sent = async () => { try { await api(`/jobs/${job!.id}/sent`, 'POST', { kind, text }); onSent(); } catch (e) { setMsg(errMsg(e)); } };
  return (
    <Modal open={!!job} onClose={onClose} title={job ? `${role(job)}, ${job.client}` : ''} wide>
      {job && <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Select aria-label="What to write" className="w-auto" value={kind} onChange={e => { const k = e.target.value as 'letter' | 'follow-up'; setKind(k); write('template', k); }}>
            <option value="letter">Cover letter</option><option value="follow-up">Follow-up</option></Select>
          {about?.gemini && <Button disabled={busy} onClick={() => write('gemini')}>{busy ? 'Writing…' : 'Write with Gemini'}</Button>}
          {about?.claude && <Button disabled={busy} onClick={() => write('claude')}>{busy ? 'Writing…' : 'Write with Claude'}</Button>}
          {about && !about.gemini && !about.claude && <span className="text-[12.5px] text-slate">This is a simple template. Add a Gemini or Claude key to have AI write it.</span>}
        </div>
        <Label text="Subject"><Input value={subject} onChange={e => setSubject(e.target.value)} /></Label>
        <Label text="Message"><Textarea rows={11} value={text} onChange={e => setText(e.target.value)} /></Label>
        {msg && <p role="status" className="text-[13px] text-slate">{msg}</p>}
        <p className="text-[13px] text-slate">The CRM doesn’t send it. Copy it or open your mail app, attach your resume there, then press “I sent it” to log it and get a reminder in 7 days.</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={() => navigator.clipboard.writeText(text).then(() => setMsg('Copied.'), () => setMsg('Couldn’t copy. Select the text and copy it.'))}>Copy</Button>
          <a href={href} className="inline-flex h-8 items-center rounded-md border border-line bg-paper px-3 text-[13px] font-medium hover:border-pine">Open in mail app</a>
          <Button variant="primary" disabled={!text.trim()} onClick={sent}>I sent it</Button>
        </div>
      </div>}
    </Modal>
  );
}
