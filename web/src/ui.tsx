import { useEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';

const cx = (...a: (string | false | undefined)[]) => a.filter(Boolean).join(' ');

export function Button({ variant = 'quiet', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'quiet' | 'danger' | 'ghost' }) {
  const v = {
    primary: 'bg-pine text-white hover:bg-[#0b3d37] border-pine',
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

export function PageTitle({ title, sub, action }: { title: string; sub?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div><h1 className="serif text-[38px] leading-none">{title}</h1>{sub && <p className="mt-2 text-slate">{sub}</p>}</div>{action}
    </div>
  );
}
export const Empty = ({ children }: { children: ReactNode }) => <div className="rounded-lg border border-dashed border-line py-14 text-center text-slate">{children}</div>;
export const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
export { cx };
