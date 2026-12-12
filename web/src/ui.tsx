import { useLocation } from 'react-router-dom';
import { EmptyArt } from './fx';
import { useEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';

const cx = (...a: (string | false | undefined)[]) => a.filter(Boolean).join(' ');

export function Button({ variant = 'quiet', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'quiet' | 'danger' | 'ghost' }) {
  const v = {
    primary: 'btn-primary text-white border-pine',
    quiet: 'bg-paper text-ink border-line hover:border-slate/50',
    danger: 'bg-paper text-brick border-line hover:border-brick',
    ghost: 'bg-transparent text-slate border-transparent hover:bg-wash hover:text-ink',
  }[variant];
  return <button {...p} className={cx('inline-flex items-center justify-center gap-1.5 rounded-md border px-3 h-8 text-[13px] font-medium cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed', v, className)} />;
}
const field = 'rounded-md border border-line bg-paper px-2.5 h-9 text-[14px] text-ink placeholder:text-slate/70 focus:border-pine focus:outline-none';
const wd = (c?: string) => (/\bw-/.test(c ?? '') ? '' : 'w-full');
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(field, wd(p.className), p.className)} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(field, wd(p.className), 'pr-7', p.className)} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cx(field, wd(p.className), 'h-auto py-2 leading-relaxed', p.className)} />;

export function Label({ text, children, className }: { text: string; children: ReactNode; className?: string }) {
  return <label className={cx('block', className)}><span className="mb-1 block text-[12.5px] font-medium text-slate">{text}</span>{children}</label>;
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} onClick={e => { if (e.target === ref.current) onClose(); }}
      className={cx('rounded-xl border border-line bg-paper p-0 shadow-2xl w-[94vw]', wide ? 'max-w-2xl' : 'max-w-md')}>
      {open && <div className="p-6"><h2 className="serif mb-4 text-[26px] leading-tight">{title}</h2>{children}</div>}
    </dialog>
  );
}

export function StageDot({ stage }: { stage: string }) {
  const s = stage.toLowerCase();
  const c = ['attention', 'overdue'].includes(s) ? 'bg-saffron' : ['live', 'running', 'delivered', 'paid'].includes(s) ? 'bg-pine'
    : ['archived', 'deprecated', 'idea'].includes(s) ? 'bg-slate/50' : 'bg-[#4a6fa5]';
  return <span className={cx('inline-block size-2 rounded-full', c)} aria-hidden />;
}

// Each screen's picture and colour, so pages are easy to tell apart.
export const LOOK: Record<string, [string, string]> = {
  '/': ['🏠', '#d9f2e6'], '/claude': ['✨', '#ece5fd'], '/leads': ['🎯', '#fde3dd'], '/services': ['🧰', '#fdefd3'], '/jobs': ['💼', '#dde9fb'], '/quotations': ['📝', '#dde9fb'], '/invoices': ['🧾', '#e3efec'],
  '/income': ['💰', '#fdefd3'], '/items': ['📦', '#f3e8dc'], '/hosting': ['🌐', '#d8f0f7'], '/social': ['📣', '#fce1ee'], '/mail': ['📬', '#dde9fb'], '/vault': ['🔐', '#e6e8ee'],
  '/types': ['🗂️', '#f3e8dc'], '/access': ['🔑', '#fdefd3'], '/settings': ['⚙️', '#e6e8ee'],
};

export function PageTitle({ title, sub, action }: { title: string; sub?: ReactNode; action?: ReactNode }) {
  const [icon, tint] = LOOK[useLocation().pathname] ?? ['📋', '#e3efec'];
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="flex items-center gap-4"><span className="title-ico" style={{ background: tint }} aria-hidden>{icon}</span>
        <div><h1 className="serif text-[38px] leading-none">{title}</h1>{sub && <p className="mt-2 text-slate">{sub}</p>}</div></div>{action}
    </div>
  );
}
export const Empty = ({ children }: { children: ReactNode }) => <div className="rounded-xl border-2 border-dashed border-line bg-paper/60 px-4 py-10 text-center text-slate"><EmptyArt />{children}</div>;
export const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
export { cx };
