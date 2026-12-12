// The frame around every screen: theme switch, search, notifications, Create menu and profile.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BriefcaseBusiness, Camera, ChevronsUpDown, FilePlus2, FileSpreadsheet, LockKeyhole, Moon, Plus, Search, Settings, Sun, Trash2, UserPlus, type LucideIcon } from 'lucide-react';
import { api, fmtDate, type Dashboard, type Item } from './api';
import { cx, errMsg } from './ui';

// ---------- dark and light ----------
export const savedTheme = () => (localStorage.getItem('theme') === 'light' ? 'light' : 'dark');
export const applyTheme = (t: string) => { document.documentElement.dataset.theme = t; };

function ThemeToggle() {
  const [theme, setTheme] = useState(savedTheme);
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button type="button" role="switch" aria-checked={theme === 'dark'} aria-label="Dark mode" title={`Switch to ${next} mode`}
      onClick={() => { localStorage.setItem('theme', next); applyTheme(next); setTheme(next); }}
      className="relative h-9 w-[68px] shrink-0 cursor-pointer rounded-full border border-line bg-wash">
      <Sun size={14} className="absolute left-2.5 top-2.5 text-slate" /><Moon size={14} className="absolute right-2.5 top-2.5 text-slate" />
      <span className={cx('absolute top-[3px] grid size-7 place-items-center rounded-full bg-paper shadow-md transition-all duration-300', theme === 'dark' ? 'left-[35px]' : 'left-[3px]')}>
        {theme === 'dark' ? <Moon size={14} className="text-pine" /> : <Sun size={14} className="text-saffron" />}</span>
    </button>
  );
}

// ---------- a button that opens a panel ----------
function Menu({ label, trigger, children, up, className, panel }: { label: string; trigger: ReactNode; children: (close: () => void) => ReactNode; up?: boolean; className?: string; panel?: string }) {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    addEventListener('pointerdown', out); addEventListener('keydown', esc);
    return () => { removeEventListener('pointerdown', out); removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)} className={className}>{trigger}</button>
      {open && <div className={cx('menu absolute z-40 min-w-[210px] rounded-xl border border-line bg-paper p-1.5 shadow-2xl', up ? 'bottom-full left-0 mb-2' : 'right-0 top-full mt-2', panel)}>{children(() => setOpen(false))}</div>}
    </div>
  );
}
const Choice = ({ icon: Icon, children, onClick }: { icon: LucideIcon; children: ReactNode; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13.5px] hover:bg-wash"><Icon size={15} className="text-slate" />{children}</button>
);

// ---------- profile ----------
type Profile = { name: string; photo: string };
export const useProfile = () => useQuery({ queryKey: ['profile'], queryFn: () => api<Profile>('/profile') }).data ?? { name: '', photo: '' };

/** The chosen photo, or a drawn face until there is one. */
export function Avatar({ size = 36 }: { size?: number }) {
  const { photo } = useProfile();
  if (photo) return <img src={photo} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover ring-2 ring-line" style={{ width: size, height: size }} />;
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden className="shrink-0 rounded-full ring-2 ring-line">
      <rect width="64" height="64" fill="#8fd3c4" /><path d="M10 64c2-15 11-21 22-21s20 6 22 21z" fill="#0f4c45" /><rect x="27" y="36" width="10" height="10" rx="4" fill="#c98e68" />
      <circle cx="32" cy="27" r="14" fill="#dca077" /><path d="M17 27c-2-14 8-19 17-18 9 0 15 6 13 18-3-3-4-7-5-9-6 4-15 5-22 3-1 1-2 3-3 6z" fill="#241a16" />
      <circle cx="27" cy="28" r="1.7" fill="#241a16" /><circle cx="37" cy="28" r="1.7" fill="#241a16" /><path d="M27 34q5 4 10 0" fill="none" stroke="#241a16" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

// Cropped to a square and shrunk in the browser, so only a small picture is stored.
async function shrink(file: File) {
  const img = await createImageBitmap(file), side = Math.min(img.width, img.height);
  const canvas = Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
  canvas.getContext('2d')!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256);
  return canvas.toDataURL('image/jpeg', 0.86);
}

export function ProfileMenu({ onLock, footer }: { onLock: () => void; footer?: boolean }) {
  const qc = useQueryClient(), go = useNavigate(), me = useProfile(), file = useRef<HTMLInputElement>(null);
  const save = async (change: Partial<Profile>) => {
    try { qc.setQueryData(['profile'], await api<Profile>('/profile', 'PUT', change)); } catch (e) { alert(errMsg(e)); }
  };
  const pick = async (f?: File) => { if (!f) return; try { await save({ photo: await shrink(f) }); } catch { alert('That file couldn’t be read as a picture. Try a JPG or PNG.'); } };
  return (
    <>
      <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      <Menu label="Your profile" up={footer} className={cx('flex cursor-pointer items-center gap-2.5 rounded-xl p-1 pr-2 hover:bg-wash', footer && 'w-full')}
        trigger={<><Avatar size={footer ? 40 : 34} />
          <span className={cx('min-w-0 text-left', !footer && 'hidden md:block')}><span className="block truncate text-[14px] font-medium">{me.name || 'You'}</span>
            {footer && <span className="flex items-center gap-1.5 text-[12px] text-slate"><span className="size-2 rounded-full bg-emerald-500" />Signed in</span>}</span>
          {footer && <ChevronsUpDown size={15} className="ml-auto text-slate" />}</>}>
        {close => <>
          <Choice icon={Camera} onClick={() => { close(); file.current?.click(); }}>{me.photo ? 'Change photo' : 'Add your photo'}</Choice>
          {me.photo && <Choice icon={Trash2} onClick={() => { close(); save({ photo: '' }); }}>Remove photo</Choice>}
          <Choice icon={UserPlus} onClick={() => { close(); const name = prompt('Your name', me.name); if (name?.trim()) save({ name: name.trim() }); }}>Change name</Choice>
          <Choice icon={Settings} onClick={() => { close(); go('/settings'); }}>Settings</Choice>
          <Choice icon={LockKeyhole} onClick={onLock}>Lock</Choice>
        </>}
      </Menu>
    </>
  );
}

// ---------- notifications ----------
function Notifications() {
  const go = useNavigate();
  const d = useQuery({ queryKey: ['dashboard'], queryFn: () => api<Dashboard>('/dashboard') }).data;
  const rows = d ? [...d.needs, ...d.week] : [], count = d?.needs.length ?? 0;
  return (
    <Menu label={`Notifications, ${count} due`} panel="w-[300px]" className="relative grid size-9 cursor-pointer place-items-center rounded-lg border border-line bg-paper hover:border-slate/50"
      trigger={<><Bell size={17} />{count > 0 && <span className="absolute -right-1.5 -top-1.5 grid min-w-[18px] place-items-center rounded-full bg-brick px-1 text-[11px] font-semibold text-white">{count}</span>}</>}>
      {close => !rows.length ? <p className="px-2.5 py-3 text-[13px] text-slate">Nothing due in the next 7 days.</p> : (
        <ul className="max-h-[360px] overflow-y-auto">{rows.map((e, i) => <li key={i}>
          <button type="button" onClick={() => { close(); go(e.link ?? `/items?open=${e.itemId}`); }} className="w-full cursor-pointer rounded-lg px-2.5 py-2 text-left hover:bg-wash">
            <span className="block truncate text-[13.5px] font-medium">{e.title}</span>
            <span className={cx('block text-[12px]', e.overdue ? 'text-brick' : 'text-slate')}>{e.date === d!.today ? 'Due today' : fmtDate(e.date)} · {e.subtitle}</span></button></li>)}</ul>)}
    </Menu>
  );
}

// ---------- create ----------
function Create() {
  const go = useNavigate();
  return (
    <Menu label="Create" className="flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-paper px-3 text-[13.5px] font-medium hover:border-slate/50" trigger={<><Plus size={16} /><span className="hidden sm:inline">Create</span></>}>
      {close => ([['New lead', UserPlus, '/leads?new=1'], ['New job application', BriefcaseBusiness, '/jobs?new=1'], ['New item', FilePlus2, '/items?new=1'], ['Import Google Sheet', FileSpreadsheet, '/leads?import=1'], ['Find new leads', Search, '/leads?find=1']] as const)
        .map(([label, icon, to]) => <Choice key={to} icon={icon} onClick={() => { close(); go(to); }}>{label}</Choice>)}
    </Menu>
  );
}

// ---------- search ----------
export type Page = { to: string; label: string; icon: LucideIcon };
function Finder({ pages }: { pages: Page[] }) {
  const go = useNavigate(), ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false), [q, setQ] = useState(''), [at, setAt] = useState(0);
  const items = useQuery({ queryKey: ['items'], queryFn: () => api<Item[]>('/items'), enabled: open }).data ?? [];
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(true); } };
    addEventListener('keydown', key); return () => removeEventListener('keydown', key);
  }, []);
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) { setQ(''); setAt(0); d.showModal(); } if (!open && d.open) d.close(); }, [open]);
  const want = q.trim().toLowerCase();
  const has = (...s: (string | undefined)[]) => s.some(x => x?.toLowerCase().includes(want));
  const found = [
    ...pages.filter(p => !want || has(p.label)).map(p => ({ key: p.to, icon: p.icon, title: p.label, note: 'Page', to: p.to })),
    ...(want ? items.filter(i => has(i.name, i.client, i.custom.phone, i.custom.email, i.custom.city)).slice(0, 8).map(i => ({ key: i.id, icon: i.typeId === 'lead' ? UserPlus : i.typeId === 'job' ? BriefcaseBusiness : FilePlus2,
      title: i.name, note: [i.typeId === 'lead' ? 'Lead' : i.typeId === 'job' ? 'Job' : 'Item', i.status, i.custom.city].filter(Boolean).join(' · '), to: `${i.typeId === 'lead' ? '/leads' : i.typeId === 'job' ? '/jobs' : '/items'}?open=${i.id}` })) : []),
  ];
  const pick = (to: string) => { setOpen(false); go(to); };
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-line bg-paper px-3 text-[13.5px] text-slate hover:border-slate/50 lg:w-[360px]">
        <Search size={16} /><span className="hidden lg:inline">Search, or jump to a page</span><kbd className="ml-auto hidden rounded border border-line px-1.5 text-[11px] lg:inline">Ctrl K</kbd>
      </button>
      <dialog ref={ref} onClose={() => setOpen(false)} onClick={e => { if (e.target === ref.current) setOpen(false); }} aria-label="Search"
        className="mt-[12vh] w-[94vw] max-w-xl rounded-2xl border border-line bg-paper p-0 text-ink">
        {open && <div>
          <input autoFocus value={q} onChange={e => { setQ(e.target.value); setAt(0); }} placeholder="Type a name, phone, city or page" aria-label="Search"
            onKeyDown={e => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(at + 1, found.length - 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(at - 1, 0)); }
              // Without preventDefault the same Enter presses whatever gets focus when the box closes.
              if (e.key === 'Enter' && found[at]) { e.preventDefault(); pick(found[at].to); }
            }} className="w-full border-b border-line bg-transparent px-4 py-4 text-[15px] focus:outline-none" />
          <ul className="max-h-[46vh] overflow-y-auto p-1.5">{found.length ? found.map((f, i) => (
            <li key={f.key}><button type="button" onClick={() => pick(f.to)} onMouseEnter={() => setAt(i)} className={cx('flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left', i === at && 'bg-wash')}>
              <f.icon size={16} className="shrink-0 text-slate" /><span className="min-w-0 flex-1 truncate">{f.title}</span><span className="shrink-0 text-[12px] text-slate">{f.note}</span></button></li>))
            : <li className="px-3 py-4 text-slate">Nothing matches “{q}”.</li>}</ul>
        </div>}
      </dialog>
    </>
  );
}

export function TopBar({ title, pages, onLock }: { title: string; pages: Page[]; onLock: () => void }) {
  return (
    <header className="no-print flex items-center gap-2 border-b border-line bg-side px-4 py-3 md:gap-3 md:px-8">
      <span className="serif truncate text-xl md:hidden">CRM</span>
      <div className="hidden text-[19px] font-semibold md:block">{title}</div>
      <div className="ml-auto flex items-center gap-2 md:gap-3">
        <Finder pages={pages} /><ThemeToggle /><Notifications /><Create /><ProfileMenu onLock={onLock} />
      </div>
    </header>
  );
}
