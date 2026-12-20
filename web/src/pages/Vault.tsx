import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, Copy, ExternalLink, Eye, EyeOff, KeyRound, Lock, Plus, RefreshCw, User } from 'lucide-react';
import { ApiError, api, fmtDate, money, todayStr } from '../api';
import { Button, Empty, Input, Label, Modal, PageTitle, Select, cx, errMsg } from '../ui';

type FieldDef = { key: string; label: string; secret?: boolean; kind?: 'text' | 'number' | 'url' };
type Schema = Record<string, { label: string; plural: string; fields: FieldDef[] }>;
type Entry = { id: string; kind: string; title: string; fields: Record<string, string>; has: Record<string, boolean>; remindOn: string; remindLabel: string; remindRepeat: string };
type Status = { initialized: boolean; unlocked: boolean; idleMinutes: number };

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%^&*()-_=+[]{}';

function generatePassword(len: number, opts: { upper: boolean; lower: boolean; digits: boolean; symbols: boolean }) {
  let pool = '';
  if (opts.upper) pool += UPPER;
  if (opts.lower) pool += LOWER;
  if (opts.digits) pool += DIGITS;
  if (opts.symbols) pool += SYMBOLS;
  if (!pool) pool = UPPER + LOWER + DIGITS;
  const buf = new Uint32Array(len);
  crypto.getRandomValues(buf);
  return Array.from(buf, n => pool[n % pool.length]).join('');
}

function strengthOf(pw: string): { label: string; pct: number; cls: string } {
  if (!pw) return { label: '', pct: 0, cls: '' };
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (pw.length >= 16) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  if (score <= 2) return { label: 'Weak', pct: 25, cls: 'bg-brick' };
  if (score <= 3) return { label: 'Fair', pct: 50, cls: 'bg-saffron' };
  if (score <= 4) return { label: 'Strong', pct: 75, cls: 'bg-pine' };
  return { label: 'Very strong', pct: 100, cls: 'bg-emerald-500' };
}

function safeHost(url = '') {
  try { return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, ''); }
  catch { return ''; }
}

function safeHref(url = '') {
  if (!url.trim()) return '';
  const u = /^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
  return /^https?:\/\//i.test(u) ? u : '';
}

function copyTemp(text: string) {
  navigator.clipboard.writeText(text);
  setTimeout(() => navigator.clipboard.writeText('').catch(() => {}), 30_000);
}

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
      <PageTitle title="Vault" sub="Logins, cards, bank accounts, subscriptions and notes, encrypted on this computer." />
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
      <PageTitle title="Vault" sub="Locked. Enter your master vault password to continue." />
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
  if (e.kind === 'login') return [f.username, safeHost(f.url), f.category].filter(Boolean).join(' · ');
  if (e.kind === 'card') return [f.bank, f.number, f.expiry && `exp ${f.expiry}`].filter(Boolean).join(' · ');
  if (e.kind === 'bank') return [f.bank, f.accountNumber, f.type].filter(Boolean).join(' · ');
  if (e.kind === 'subscription') return [f.amount && `${f.currency || 'INR'} ${f.amount}`, f.cycle, f.paidWith].filter(Boolean).join(' · ');
  return '';
};

function Unlocked({ idle, onLocked }: { idle: number; onLocked: () => void }) {
  const qc = useQueryClient();
  const schema = useQuery({ queryKey: ['vault-schema'], queryFn: () => api<Schema>('/vault/schema'), staleTime: Infinity });
  const entries = useQuery({ queryKey: ['vault-entries'], queryFn: () => api<Entry[]>('/vault/entries'), retry: false, staleTime: 0 });
  const [kind, setKind] = useState('login'), [q, setQ] = useState(''), [edit, setEdit] = useState<Entry | 'new' | null>(null);
  const [genOpen, setGenOpen] = useState(false);
  useEffect(() => { if (entries.error instanceof ApiError && entries.error.status === 423) onLocked(); }, [entries.error]); // eslint-disable-line
  const lock = async () => { await api('/vault/lock', 'POST'); qc.removeQueries({ queryKey: ['vault-entries'] }); onLocked(); };
  if (!schema.data || !entries.data) return <p className="text-slate">Opening…</p>;

  const activeKind = kind === 'all' ? 'all' : (schema.data[kind] ? kind : Object.keys(schema.data)[0]);
  const addKind = activeKind === 'all' ? 'login' : activeKind;
  const want = q.trim().toLowerCase();
  const list = entries.data
    .filter(e => activeKind === 'all' || e.kind === activeKind)
    .filter(e => !want || [e.title, e.fields.username, e.fields.url, e.fields.category, e.fields.bank, e.fields.holder, e.fields.upi, e.fields.notes].some(v => v?.toLowerCase().includes(want)));

  const subs = entries.data.filter(e => e.kind === 'subscription'), perMonth: Record<string, number> = {};
  for (const s of subs) { const a = parseFloat(s.fields.amount); if (!isNaN(a)) { const c = (s.fields.currency || 'INR').toUpperCase(); perMonth[c] = (perMonth[c] ?? 0) + (/year/i.test(s.fields.cycle) ? a / 12 : a); } }
  const done = (id: string) => api(`/vault/entries/${id}/done`, 'POST').then(() => { qc.invalidateQueries({ queryKey: ['vault-entries'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); });

  return (
    <div>
      <PageTitle title="Vault" sub={`Unlocked. Locks automatically after ${idle} minutes without use.`}
        action={<div className="flex flex-wrap gap-2">
          <Button onClick={() => setGenOpen(true)}><KeyRound size={14} />Generate password</Button>
          <Button onClick={lock}><Lock size={14} />Lock now</Button>
          <Button variant="primary" onClick={() => setEdit('new')}><Plus size={15} />Add {schema.data[addKind].label.toLowerCase()}</Button></div>} />

      <div className="mb-5 flex flex-wrap items-center gap-2 border-b border-line" role="tablist">
        <button role="tab" aria-selected={activeKind === 'all'} onClick={() => setKind('all')}
          className={cx('-mb-px cursor-pointer border-b-2 px-3 py-2 text-[14px]', activeKind === 'all' ? 'border-pine font-medium text-pine' : 'border-transparent text-slate hover:text-ink')}>
          All <span className="text-slate">{entries.data.length}</span></button>
        {Object.entries(schema.data).map(([k, d]) => (
          <button key={k} role="tab" aria-selected={activeKind === k} onClick={() => setKind(k)}
            className={cx('-mb-px cursor-pointer border-b-2 px-3 py-2 text-[14px]', activeKind === k ? 'border-pine font-medium text-pine' : 'border-transparent text-slate hover:text-ink')}>
            {d.plural} <span className="text-slate">{entries.data.filter(e => e.kind === k).length}</span></button>))}
        <Input aria-label="Search vault" placeholder="Search logins, sites, cards…" value={q} onChange={e => setQ(e.target.value)} className="mb-2 ml-auto w-60" />
      </div>

      {activeKind === 'subscription' && Object.keys(perMonth).length > 0 && (
        <p className="mb-4 text-slate">About <strong className="serif text-[24px] font-normal text-ink">{Object.entries(perMonth).map(([c, v]) => money(v, c)).join(' + ')}</strong> a month across {subs.length} subscriptions.</p>)}

      {!list.length ? <Empty>{want ? `Nothing matches “${q}”.` : `Nothing here yet. Add ${/^[aeiou]/i.test(schema.data[addKind].label) ? 'an' : 'a'} ${schema.data[addKind].label.toLowerCase()} to keep it encrypted.`}</Empty> : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-paper">
          {list.map(e => <Row key={e.id} e={e} def={schema.data[e.kind]} showKind={activeKind === 'all'} onEdit={() => setEdit(e)} onDone={() => done(e.id)} />)}
        </ul>)}

      <p className="mt-8 max-w-xl text-[13px] text-slate">Everything here is encrypted with AES-256-GCM. Copied secrets auto-clear from your clipboard after 30 seconds. Reminder labels are the one exception: they appear on Today even when the vault is locked, so keep them generic. Claude and access keys can never read the vault.</p>

      <EntryForm entry={edit} kind={addKind} schema={schema.data} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); qc.invalidateQueries({ queryKey: ['vault-entries'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); }} />
      <GeneratorModal open={genOpen} onClose={() => setGenOpen(false)} />
    </div>);
}

function Row({ e, def, showKind, onEdit, onDone }: { e: Entry; def: Schema[string]; showKind: boolean; onEdit: () => void; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<'' | 'user' | 'pw'>('');
  const due = e.remindOn && e.remindOn <= todayStr();
  const href = e.kind === 'login' ? safeHref(e.fields.url) : '';

  const quickCopy = async (which: 'user' | 'pw') => {
    const val = which === 'user'
      ? e.fields.username
      : (await api<{ value: string }>(`/vault/entries/${e.id}/fields/password`)).value;
    if (!val) return;
    copyTemp(val);
    setCopied(which);
    setTimeout(() => setCopied(c => (c === which ? '' : c)), 2000);
  };

  return (
    <li>
      <div className="flex flex-wrap items-center gap-2 px-4 py-3 sm:flex-nowrap sm:gap-3">
        <button className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
          <ChevronDown size={16} className={cx('shrink-0 text-slate transition-transform', open && 'rotate-180')} />
          <span className="min-w-0">
            <span className="flex items-center gap-2">
              <span className="truncate font-medium">{e.title}</span>
              {showKind && <span className="shrink-0 rounded-full bg-wash px-2 py-0.5 text-[11px] text-slate">{def.label}</span>}
            </span>
            <span className="block truncate text-[13px] text-slate">{summary(e) || def.label}</span>
          </span>
        </button>
        {e.kind === 'login' && (
          <div className="flex shrink-0 items-center gap-1">
            {e.has.username && (
              <Button variant="ghost" className="h-7 px-2 text-[12.5px]" title="Copy username" onClick={() => quickCopy('user')}>
                {copied === 'user' ? <Check size={13} className="text-emerald-500" /> : <User size={13} />}User
              </Button>
            )}
            {e.has.password && (
              <Button variant="ghost" className="h-7 px-2 text-[12.5px]" title="Copy password (clears clipboard in 30s)" onClick={() => quickCopy('pw')}>
                {copied === 'pw' ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}Password
              </Button>
            )}
            {href && (
              <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`Open ${e.title}`} title={`Open ${safeHost(href)}`}
                className="inline-flex h-7 items-center rounded-md px-2 text-slate hover:bg-wash hover:text-ink"><ExternalLink size={13} /></a>
            )}
          </div>
        )}
        {e.remindOn && <span className={cx('hidden shrink-0 rounded px-1.5 py-0.5 text-[12px] font-medium lg:block', due ? 'bg-saffron-soft text-[#8a5a0a]' : 'bg-wash text-slate')}>{e.remindLabel || 'Reminder'} · {fmtDate(e.remindOn)}</span>}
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
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (val === null) return; const t = setTimeout(() => setVal(null), 15_000); return () => clearTimeout(t); }, [val]);
  const fetchVal = async () => (await api<{ value: string }>(`/vault/entries/${id}/fields/${f.key}`)).value;
  const copy = async () => {
    const v = f.secret ? (val ?? await fetchVal()) : shown;
    copyTemp(v);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const href = f.kind === 'url' ? safeHref(shown) : '';
  return (
    <div className={f.key === 'body' || f.key === 'notes' ? 'sm:col-span-2' : ''}>
      <dt className="text-[12.5px] text-slate">{f.label}</dt>
      <dd className="flex items-start gap-1.5">
        {href ? (
          <a href={href} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 break-all text-pine underline">{shown}</a>
        ) : (
          <span className={cx('min-w-0 flex-1 break-words', f.secret && 'font-mono text-[13px]', f.key === 'body' && 'whitespace-pre-wrap')}>{val ?? shown}</span>
        )}
        {f.secret && (
          <button aria-label={val === null ? `Show ${f.label}` : `Hide ${f.label}`} className="cursor-pointer text-slate hover:text-ink" onClick={async () => setVal(val === null ? await fetchVal() : null)}>
            {val === null ? <Eye size={15} /> : <EyeOff size={15} />}
          </button>
        )}
        <button aria-label={`Copy ${f.label}`} title={f.secret ? 'Copies, then clears the clipboard after 30 seconds' : `Copy ${f.label}`} className="cursor-pointer text-slate hover:text-ink" onClick={copy}>
          {copied ? <Check size={15} className="text-emerald-500" /> : <Copy size={15} />}
        </button>
      </dd>
    </div>);
}

function GeneratorModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [len, setLen] = useState(20);
  const [upper, setUpper] = useState(true), [lower, setLower] = useState(true), [digits, setDigits] = useState(true), [symbols, setSymbols] = useState(true);
  const [pw, setPw] = useState(() => generatePassword(20, { upper: true, lower: true, digits: true, symbols: true }));
  const [copied, setCopied] = useState(false);

  const regen = (l = len, o = { upper, lower, digits, symbols }) => { setPw(generatePassword(l, o)); setCopied(false); };
  const st = strengthOf(pw);
  return (
    <Modal open={open} onClose={onClose} title="Password generator">
      <div className="space-y-4">
        <div className="flex items-center gap-2 rounded-lg border border-line bg-wash p-3">
          <code className="min-w-0 flex-1 break-all font-mono text-[15px]">{pw}</code>
          <Button variant="ghost" aria-label="Regenerate" onClick={() => regen()}><RefreshCw size={15} /></Button>
          <Button variant="ghost" aria-label="Copy password" onClick={() => { copyTemp(pw); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>
            {copied ? <Check size={15} className="text-emerald-500" /> : <Copy size={15} />}
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-wash"><div className={cx('h-full transition-all', st.cls)} style={{ width: `${st.pct}%` }} /></div>
          <span className="text-[12.5px] text-slate">{st.label}</span>
        </div>
        <div>
          <label className="mb-1 flex justify-between text-[13px]"><span>Length</span><span className="font-mono">{len}</span></label>
          <input type="range" min={8} max={64} value={len} onChange={e => { const n = Number(e.target.value); setLen(n); regen(n); }} className="w-full accent-[#0f4c45]" />
        </div>
        <div className="grid grid-cols-2 gap-2 text-[13.5px]">
          {([
            ['Uppercase (A–Z)', upper, (v: boolean) => { setUpper(v); regen(len, { upper: v, lower, digits, symbols }); }],
            ['Lowercase (a–z)', lower, (v: boolean) => { setLower(v); regen(len, { upper, lower: v, digits, symbols }); }],
            ['Numbers (0–9)', digits, (v: boolean) => { setDigits(v); regen(len, { upper, lower, digits: v, symbols }); }],
            ['Symbols (!@#$…)', symbols, (v: boolean) => { setSymbols(v); regen(len, { upper, lower, digits, symbols: v }); }],
          ] as const).map(([label, checked, set]) => (
            <label key={label} className="flex cursor-pointer items-center gap-2"><input type="checkbox" className="size-4 accent-[#0f4c45]" checked={checked} onChange={e => set(e.target.checked)} />{label}</label>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Close</Button>
          <Button variant="primary" onClick={() => { copyTemp(pw); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? 'Copied!' : 'Copy password'}</Button>
        </div>
      </div>
    </Modal>
  );
}

function EntryForm({ entry, kind, schema, onClose, onSaved }: { entry: Entry | 'new' | null; kind: string; schema: Schema; onClose: () => void; onSaved: () => void }) {
  const editing = entry && entry !== 'new' ? entry : null, k = editing?.kind ?? kind, def = schema[k];
  const [title, setTitle] = useState(''), [vals, setVals] = useState<Record<string, string>>({}), [err, setErr] = useState('');
  const [rOn, setROn] = useState(''), [rLabel, setRLabel] = useState(''), [rRep, setRRep] = useState('none');
  const [showPw, setShowPw] = useState(false);
  useEffect(() => {
    if (!entry) return;
    setErr(''); setShowPw(false); setTitle(editing?.title ?? ''); setROn(editing?.remindOn ?? ''); setRLabel(editing?.remindLabel ?? ''); setRRep(editing?.remindRepeat ?? 'none');
    setVals(editing ? Object.fromEntries(def.fields.filter(f => !f.secret).map(f => [f.key, editing.fields[f.key] ?? ''])) : {});
  }, [entry]); // eslint-disable-line
  const save = useMutation({
    mutationFn: () => {
      const body = { title, fields: vals, remindOn: rOn, remindLabel: rLabel, remindRepeat: rRep };
      return editing ? api(`/vault/entries/${editing.id}`, 'PUT', body) : api('/vault/entries', 'POST', { kind: k, ...body });
    },
    onSuccess: onSaved, onError: e => setErr(errMsg(e)),
  });
  const del = async () => { if (editing && confirm(`Delete “${editing.title}” from the vault? This can’t be undone.`)) { await api(`/vault/entries/${editing.id}`, 'DELETE'); onSaved(); } };
  const pwStrength = strengthOf(vals.password ?? '');
  return (
    <Modal open={!!entry} onClose={onClose} wide title={editing ? `Edit ${editing.title}` : `Add ${def?.label.toLowerCase() ?? ''}`}>
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); save.mutate(); }} autoComplete="off">
        <Label text="Name"><Input autoFocus required placeholder={k === 'login' ? 'e.g. GitHub, Vercel, Gmail' : k === 'card' ? 'e.g. HDFC Regalia' : k === 'bank' ? 'e.g. ICICI current account' : 'Name'} value={title} onChange={e => setTitle(e.target.value)} /></Label>
        <div className="grid gap-3 sm:grid-cols-2">
          {def?.fields.map(f => (
            <Label key={f.key} text={f.label} className={f.key === 'body' || f.key === 'notes' ? 'sm:col-span-2' : ''}>
              {f.key === 'body' ? (
                <textarea className="min-h-28 w-full rounded-md border border-line bg-paper px-2.5 py-2 focus:border-pine focus:outline-none" value={vals[f.key] ?? ''} onChange={e => setVals({ ...vals, [f.key]: e.target.value })} placeholder={editing?.has[f.key] ? 'Saved. Type to replace it.' : ''} />
              ) : f.key === 'password' ? (
                <div className="space-y-1.5">
                  <div className="flex gap-1.5">
                    <Input type={showPw ? 'text' : 'password'} autoComplete="new-password" className="font-mono" value={vals[f.key] ?? ''}
                      onChange={e => setVals({ ...vals, [f.key]: e.target.value })} placeholder={editing?.has[f.key] ? 'Saved. Type to replace it.' : ''} />
                    <Button type="button" variant="ghost" aria-label={showPw ? 'Hide password' : 'Show password'} onClick={() => setShowPw(v => !v)}>{showPw ? <EyeOff size={15} /> : <Eye size={15} />}</Button>
                    <Button type="button" title="Generate strong password" onClick={() => { setVals({ ...vals, password: generatePassword(20, { upper: true, lower: true, digits: true, symbols: true }) }); setShowPw(true); }}>
                      <RefreshCw size={14} />Generate
                    </Button>
                  </div>
                  {pwStrength.label && (
                    <div className="flex items-center gap-2">
                      <div className="h-1 flex-1 overflow-hidden rounded-full bg-wash"><div className={cx('h-full transition-all', pwStrength.cls)} style={{ width: `${pwStrength.pct}%` }} /></div>
                      <span className="text-[11.5px] text-slate">{pwStrength.label}</span>
                    </div>
                  )}
                </div>
              ) : (
                <Input type={f.secret ? 'password' : f.kind === 'number' ? 'number' : f.kind === 'url' ? 'url' : 'text'} autoComplete="new-password"
                  value={vals[f.key] ?? ''} onChange={e => setVals({ ...vals, [f.key]: e.target.value })}
                  placeholder={f.secret && editing?.has[f.key] ? 'Saved. Type to replace it.' : f.kind === 'url' ? 'https://' : ''} />
              )}
            </Label>))}
        </div>
        <fieldset className="rounded-lg border border-line p-3"><legend className="px-1 text-[12.5px] font-medium text-slate">Reminder (optional)</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            <Label text="Date"><Input type="date" value={rOn} onChange={e => setROn(e.target.value)} /></Label>
            <Label text="Repeats"><Select value={rRep} onChange={e => setRRep(e.target.value)}><option value="none">Once</option><option value="monthly">Every month</option><option value="yearly">Every year</option></Select></Label>
            <Label text="Label"><Input placeholder="Password rotation due" value={rLabel} onChange={e => setRLabel(e.target.value)} /></Label>
          </div>
          <p className="mt-2 text-[12.5px] text-slate">The label is not encrypted. It shows on Today even when the vault is locked, so don’t put passwords, card numbers or bank names in it.</p>
        </fieldset>
        {err && <p role="alert" className="text-brick">{err}</p>}
        <div className="flex justify-between pt-1">{editing ? <Button type="button" variant="danger" onClick={del}>Delete</Button> : <span />}
          <div className="flex gap-2"><Button type="button" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={save.isPending}>Save</Button></div></div>
      </form>
    </Modal>);
}
