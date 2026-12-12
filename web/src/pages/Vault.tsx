import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, Copy, Eye, EyeOff, Lock, Plus } from 'lucide-react';
import { ApiError, api, fmtDate, money, todayStr } from '../api';
import { Button, Empty, Input, Label, Modal, PageTitle, Select, cx, errMsg } from '../ui';

type FieldDef = { key: string; label: string; secret?: boolean; kind?: 'text' | 'number' };
type Schema = Record<string, { label: string; plural: string; fields: FieldDef[] }>;
type Entry = { id: string; kind: string; title: string; fields: Record<string, string>; has: Record<string, boolean>; remindOn: string; remindLabel: string; remindRepeat: string };
type Status = { initialized: boolean; unlocked: boolean; idleMinutes: number };

export default function Vault() {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ['vault-status'], queryFn: () => api<Status>('/vault/status'), refetchInterval: 20_000, staleTime: 0 });
  const refresh = () => qc.invalidateQueries({ queryKey: ['vault-status'] }).then(() => qc.invalidateQueries({ queryKey: ['vault-entries'] }));
  if (status.isLoading) return <p className="text-slate">Opening…</p>;
  if (!status.data) return <div><p role="alert" className="mb-3 text-brick">Couldn’t open the vault: {errMsg(status.error)}</p><Button onClick={() => status.refetch()}>Try again</Button></div>;
  const s = status.data;
  return (
    <div>
      {!s.initialized ? <Setup onDone={refresh} /> : !s.unlocked ? <Unlock onDone={refresh} /> : <Unlocked idle={s.idleMinutes} onLocked={refresh} />}
    </div>
  );
}

function Setup({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState(''), [pw2, setPw2] = useState(''), [err, setErr] = useState(''), [rk, setRk] = useState(''), [saved, setSaved] = useState(false);
  const submit = async (e: React.FormEvent) => { e.preventDefault(); setErr('');
    if (pw !== pw2) return setErr('The two passwords don’t match.');
    try { setRk((await api<{ recoveryKey: string }>('/vault/setup', 'POST', { password: pw })).recoveryKey); } catch (x) { setErr(errMsg(x)); } };
  if (rk) return (
    <div className="max-w-xl">
      <PageTitle title="Save your recovery key" sub="This is the only way back in if you forget the vault password. It is shown once and not stored anywhere." />
      <div className="mb-4 rounded-lg border border-saffron bg-saffron-soft p-5"><code className="serif block text-[28px] leading-snug tracking-wide">{rk}</code></div>
      <div className="mb-5 flex gap-2"><Button onClick={() => navigator.clipboard.writeText(rk)}><Copy size={14} />Copy</Button>
        <Button onClick={() => window.print()}>Print</Button></div>
      <p className="mb-4 text-slate">Keep it offline: on paper in a safe place, not in this computer’s notes or in a message to yourself.</p>
      <label className="mb-5 flex items-center gap-2"><input type="checkbox" className="size-4 accent-[#0f4c45]" checked={saved} onChange={e => setSaved(e.target.checked)} />I’ve stored the recovery key safely</label>
      <Button variant="primary" disabled={!saved} onClick={onDone}>Open the vault</Button>
    </div>);
  return (
    <div className="max-w-md">
      <PageTitle title="Finance vault" sub="Cards, bank accounts, subscriptions and notes, encrypted on this computer." />
      <form onSubmit={submit} className="space-y-3.5">
        <p className="text-slate">Choose a vault password, separate from your login password. At least 12 characters. If you forget it, only the recovery key can reopen the vault.</p>
        <Label text="Vault password"><Input type="password" autoComplete="new-password" required minLength={12} value={pw} onChange={e => setPw(e.target.value)} /></Label>
        <Label text="Confirm vault password"><Input type="password" autoComplete="new-password" required value={pw2} onChange={e => setPw2(e.target.value)} /></Label>
        {err && <p role="alert" className="text-brick">{err}</p>}
        <Button variant="primary">Create vault</Button>
      </form>
    </div>);
}

function Unlock({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState(''), [rk, setRk] = useState(''), [np, setNp] = useState(''), [err, setErr] = useState(''), [rec, setRec] = useState(false);
  const submit = async (e: React.FormEvent) => { e.preventDefault(); setErr('');
    try { rec ? await api('/vault/recover', 'POST', { recoveryKey: rk, password: np }) : await api('/vault/unlock', 'POST', { password: pw }); onDone(); } catch (x) { setErr(errMsg(x)); } };
  return (
    <div className="max-w-md">
      <PageTitle title="Finance vault" sub="Locked. Enter the vault password to continue." />
      <form onSubmit={submit} className="space-y-3.5">
        {rec ? <>
          <Label text="Recovery key"><Input autoFocus autoComplete="off" required placeholder="XXXX-XXXX-XXXX-…" value={rk} onChange={e => setRk(e.target.value)} /></Label>
          <Label text="New vault password (12 characters or more)"><Input type="password" autoComplete="new-password" minLength={12} required value={np} onChange={e => setNp(e.target.value)} /></Label>
        </> : <Label text="Vault password"><Input type="password" autoFocus autoComplete="off" required value={pw} onChange={e => setPw(e.target.value)} /></Label>}
        {err && <p role="alert" className="text-brick">{err}</p>}
        <div className="flex items-center gap-3"><Button variant="primary">{rec ? 'Reset password and unlock' : 'Unlock'}</Button>
          <button type="button" className="cursor-pointer text-[13px] text-pine underline" onClick={() => { setRec(!rec); setErr(''); }}>{rec ? 'Use the password instead' : 'Forgot the password?'}</button></div>
      </form>
    </div>);
}

const summary = (e: Entry) => {
  const f = e.fields;
  if (e.kind === 'card') return [f.bank, f.number, f.expiry && `exp ${f.expiry}`].filter(Boolean).join(' · ');
  if (e.kind === 'bank') return [f.bank, f.accountNumber, f.type].filter(Boolean).join(' · ');
  if (e.kind === 'subscription') return [f.amount && `${f.currency || 'INR'} ${f.amount}`, f.cycle, f.paidWith].filter(Boolean).join(' · ');
  return '';
};

function Unlocked({ idle, onLocked }: { idle: number; onLocked: () => void }) {
  const qc = useQueryClient();
  const schema = useQuery({ queryKey: ['vault-schema'], queryFn: () => api<Schema>('/vault/schema'), staleTime: Infinity });
  const entries = useQuery({ queryKey: ['vault-entries'], queryFn: () => api<Entry[]>('/vault/entries'), retry: false, staleTime: 0 });
  const [kind, setKind] = useState('card'), [edit, setEdit] = useState<Entry | 'new' | null>(null);
  useEffect(() => { if (entries.error instanceof ApiError && entries.error.status === 423) onLocked(); }, [entries.error]); // eslint-disable-line
  const lock = async () => { await api('/vault/lock', 'POST'); qc.removeQueries({ queryKey: ['vault-entries'] }); onLocked(); };
  if (!schema.data || !entries.data) return <p className="text-slate">Opening…</p>;
  const list = entries.data.filter(e => e.kind === kind);
  const subs = entries.data.filter(e => e.kind === 'subscription'), perMonth: Record<string, number> = {};
  for (const s of subs) { const a = parseFloat(s.fields.amount); if (!isNaN(a)) { const c = (s.fields.currency || 'INR').toUpperCase(); perMonth[c] = (perMonth[c] ?? 0) + (/year/i.test(s.fields.cycle) ? a / 12 : a); } }
  const done = (id: string) => api(`/vault/entries/${id}/done`, 'POST').then(() => { qc.invalidateQueries({ queryKey: ['vault-entries'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); });

  return (
    <div>
      <PageTitle title="Finance vault" sub={`Unlocked. It locks itself after ${idle} minutes without use.`}
        action={<div className="flex gap-2"><Button onClick={lock}><Lock size={14} />Lock now</Button>
          <Button variant="primary" onClick={() => setEdit('new')}><Plus size={15} />Add {schema.data[kind].label.toLowerCase()}</Button></div>} />
      <div className="mb-5 flex gap-1 border-b border-line" role="tablist">
        {Object.entries(schema.data).map(([k, d]) => (
          <button key={k} role="tab" aria-selected={kind === k} onClick={() => setKind(k)}
            className={cx('-mb-px cursor-pointer border-b-2 px-3 py-2 text-[14px]', kind === k ? 'border-pine font-medium text-pine' : 'border-transparent text-slate hover:text-ink')}>
            {d.plural} <span className="text-slate">{entries.data.filter(e => e.kind === k).length}</span></button>))}
      </div>
      {kind === 'subscription' && Object.keys(perMonth).length > 0 && (
        <p className="mb-4 text-slate">About <strong className="serif text-[24px] font-normal text-ink">{Object.entries(perMonth).map(([c, v]) => money(v, c)).join(' + ')}</strong> a month across {subs.length} subscriptions.</p>)}
      {!list.length ? <Empty>Nothing here yet. Add {/^[aeiou]/i.test(schema.data[kind].label) ? 'an' : 'a'} {schema.data[kind].label.toLowerCase()} to keep it safe and get reminders.</Empty> : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-paper">
          {list.map(e => <Row key={e.id} e={e} def={schema.data[e.kind]} onEdit={() => setEdit(e)} onDone={() => done(e.id)} />)}
        </ul>)}
      <p className="mt-8 max-w-xl text-[13px] text-slate">Everything here is encrypted with AES-256. Reminder labels are the one exception: they appear on Today even when the vault is locked, so keep them generic. Claude and access keys can never read the vault.</p>
      <EntryForm entry={edit} kind={kind} schema={schema.data} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); qc.invalidateQueries({ queryKey: ['vault-entries'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); }} />
    </div>);
}

function Row({ e, def, onEdit, onDone }: { e: Entry; def: Schema[string]; onEdit: () => void; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const due = e.remindOn && e.remindOn <= todayStr();
  return (
    <li>
      <div className="flex items-center gap-3 px-4 py-3">
        <button className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
          <ChevronDown size={16} className={cx('shrink-0 text-slate transition-transform', open && 'rotate-180')} />
          <span className="min-w-0"><span className="block truncate font-medium">{e.title}</span><span className="block truncate text-[13px] text-slate">{summary(e) || def.label}</span></span>
        </button>
        {e.remindOn && <span className={cx('hidden shrink-0 rounded px-1.5 py-0.5 text-[12px] font-medium sm:block', due ? 'bg-saffron-soft text-[#8a5a0a]' : 'bg-wash text-slate')}>{e.remindLabel || 'Reminder'} · {fmtDate(e.remindOn)}</span>}
        {due && <Button variant="ghost" onClick={onDone}><Check size={14} />Done</Button>}
        <Button variant="ghost" onClick={onEdit}>Edit</Button>
      </div>
      {open && (
        <dl className="grid gap-x-8 gap-y-2.5 border-t border-line bg-chalk px-12 py-4 sm:grid-cols-2">
          {def.fields.filter(f => e.has[f.key]).map(f => <Field key={f.key} id={e.id} f={f} shown={e.fields[f.key]} />)}
          {!def.fields.some(f => e.has[f.key]) && <p className="text-slate">No details saved.</p>}
        </dl>)}
    </li>);
}

function Field({ id, f, shown }: { id: string; f: FieldDef; shown: string }) {
  const [val, setVal] = useState<string | null>(null);
  useEffect(() => { if (val === null) return; const t = setTimeout(() => setVal(null), 15_000); return () => clearTimeout(t); }, [val]);
  const fetchVal = async () => (await api<{ value: string }>(`/vault/entries/${id}/fields/${f.key}`)).value;
  const copy = async () => { const v = val ?? await fetchVal(); await navigator.clipboard.writeText(v); setTimeout(() => navigator.clipboard.writeText('').catch(() => {}), 30_000); };
  return (
    <div className={f.key === 'body' || f.key === 'notes' ? 'sm:col-span-2' : ''}>
      <dt className="text-[12.5px] text-slate">{f.label}</dt>
      <dd className="flex items-start gap-1.5">
        <span className={cx('min-w-0 flex-1 break-words', f.key === 'body' && 'whitespace-pre-wrap')}>{val ?? shown}</span>
        {f.secret && <>
          <button aria-label={val === null ? `Show ${f.label}` : `Hide ${f.label}`} className="cursor-pointer text-slate hover:text-ink" onClick={async () => setVal(val === null ? await fetchVal() : null)}>{val === null ? <Eye size={15} /> : <EyeOff size={15} />}</button>
          <button aria-label={`Copy ${f.label}`} title="Copies, then clears the clipboard after 30 seconds" className="cursor-pointer text-slate hover:text-ink" onClick={copy}><Copy size={15} /></button></>}
      </dd>
    </div>);
}

function EntryForm({ entry, kind, schema, onClose, onSaved }: { entry: Entry | 'new' | null; kind: string; schema: Schema; onClose: () => void; onSaved: () => void }) {
  const editing = entry && entry !== 'new' ? entry : null, k = editing?.kind ?? kind, def = schema[k];
  const [title, setTitle] = useState(''), [vals, setVals] = useState<Record<string, string>>({}), [err, setErr] = useState('');
  const [rOn, setROn] = useState(''), [rLabel, setRLabel] = useState(''), [rRep, setRRep] = useState('none');
  useEffect(() => { if (!entry) return; setErr(''); setTitle(editing?.title ?? ''); setROn(editing?.remindOn ?? ''); setRLabel(editing?.remindLabel ?? ''); setRRep(editing?.remindRepeat ?? 'none');
    setVals(editing ? Object.fromEntries(def.fields.filter(f => !f.secret).map(f => [f.key, editing.fields[f.key] ?? ''])) : {}); }, [entry]); // eslint-disable-line
  const save = useMutation({
    mutationFn: () => { const body = { title, fields: vals, remindOn: rOn, remindLabel: rLabel, remindRepeat: rRep };
      return editing ? api(`/vault/entries/${editing.id}`, 'PUT', body) : api('/vault/entries', 'POST', { kind: k, ...body }); },
    onSuccess: onSaved, onError: e => setErr(errMsg(e)),
  });
  const del = async () => { if (editing && confirm(`Delete “${editing.title}” from the vault? This can’t be undone.`)) { await api(`/vault/entries/${editing.id}`, 'DELETE'); onSaved(); } };
  return (
    <Modal open={!!entry} onClose={onClose} wide title={editing ? `Edit ${editing.title}` : `Add ${def?.label.toLowerCase() ?? ''}`}>
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); save.mutate(); }} autoComplete="off">
        <Label text="Name"><Input autoFocus required placeholder={k === 'card' ? 'e.g. HDFC Regalia' : k === 'bank' ? 'e.g. ICICI current account' : 'Name'} value={title} onChange={e => setTitle(e.target.value)} /></Label>
        <div className="grid gap-3 sm:grid-cols-2">
          {def?.fields.map(f => (
            <Label key={f.key} text={f.label} className={f.key === 'body' || f.key === 'notes' ? 'sm:col-span-2' : ''}>
              {f.key === 'body' ? <textarea className="min-h-28 w-full rounded-md border border-line bg-paper px-2.5 py-2 focus:border-pine focus:outline-none" value={vals[f.key] ?? ''} onChange={e => setVals({ ...vals, [f.key]: e.target.value })} placeholder={editing?.has[f.key] ? 'Saved. Type to replace it.' : ''} />
                : <Input type={f.secret ? 'password' : f.kind === 'number' ? 'number' : 'text'} autoComplete="new-password" value={vals[f.key] ?? ''} onChange={e => setVals({ ...vals, [f.key]: e.target.value })}
                  placeholder={f.secret && editing?.has[f.key] ? 'Saved. Type to replace it.' : ''} />}
            </Label>))}
        </div>
        <fieldset className="rounded-lg border border-line p-3"><legend className="px-1 text-[12.5px] font-medium text-slate">Reminder (optional)</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            <Label text="Date"><Input type="date" value={rOn} onChange={e => setROn(e.target.value)} /></Label>
            <Label text="Repeats"><Select value={rRep} onChange={e => setRRep(e.target.value)}><option value="none">Once</option><option value="monthly">Every month</option><option value="yearly">Every year</option></Select></Label>
            <Label text="Label"><Input placeholder="Card bill due" value={rLabel} onChange={e => setRLabel(e.target.value)} /></Label>
          </div>
          <p className="mt-2 text-[12.5px] text-slate">The label is not encrypted. It shows on Today even when the vault is locked, so don’t put card numbers or bank names in it.</p>
        </fieldset>
        {err && <p role="alert" className="text-brick">{err}</p>}
        <div className="flex justify-between pt-1">{editing ? <Button type="button" variant="danger" onClick={del}>Delete</Button> : <span />}
          <div className="flex gap-2"><Button type="button" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={save.isPending}>Save</Button></div></div>
      </form>
    </Modal>);
}
