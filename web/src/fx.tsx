// Motion and graphics shared by the screens. No extra packages: CSS, SVG and a few lines of script.
// Everything here stays still when the system asks for reduced motion.
import { useEffect, useRef, useState } from 'react';

export const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A number that runs up from zero when it appears. */
export function CountUp({ value, format = String }: { value: number; format?: (n: number) => string }) {
  const [n, setN] = useState(calm() ? value : 0), from = useRef(n);
  useEffect(() => {
    if (calm()) return setN(value);
    let frame = 0;
    const start = performance.now(), base = from.current;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / 800), x = base + (value - base) * (1 - (1 - p) ** 3);
      from.current = x; setN(p === 1 ? value : Math.round(x));
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <>{format(n)}</>;
}

/** A short shower of confetti, for good news. */
export function confetti() {
  if (calm()) return;
  const colors = ['#0f4c45', '#d9901a', '#e8624a', '#4a6fa5', '#8b5cf6', '#22c55e'];
  for (let i = 0; i < 90; i++) {
    const bit = document.createElement('i');
    bit.setAttribute('aria-hidden', 'true');
    bit.style.cssText = `position:fixed;left:50%;top:38%;width:${6 + Math.random() * 6}px;height:${8 + Math.random() * 8}px;background:${colors[i % colors.length]};border-radius:2px;pointer-events:none;z-index:99`;
    document.body.append(bit);
    const x = (Math.random() - .5) * innerWidth * .8, up = -(80 + Math.random() * 260);
    bit.animate([
      { transform: 'translate(0,0) rotate(0)', opacity: 1 },
      { transform: `translate(${x * .6}px,${up}px) rotate(${Math.random() * 360}deg)`, opacity: 1, offset: .35 },
      { transform: `translate(${x}px,${innerHeight * .65}px) rotate(${Math.random() * 1080}deg)`, opacity: 0 },
    ], { duration: 1400 + Math.random() * 900, easing: 'cubic-bezier(.2,.6,.4,1)' }).onfinish = () => bit.remove();
  }
}

/** Lets cards light up under the pointer. */
export function useSpotlight() {
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const card = (e.target as Element).closest?.<HTMLElement>('main .border.bg-paper');
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${e.clientX - r.left}px`);
      card.style.setProperty('--my', `${e.clientY - r.top}px`);
    };
    addEventListener('pointermove', move, { passive: true });
    return () => removeEventListener('pointermove', move);
  }, []);
}

/** Drawing for empty lists: an open box with things floating out of it. */
export function EmptyArt() {
  return (
    <svg viewBox="0 0 160 110" width="160" height="110" aria-hidden className="mx-auto mb-3">
      <ellipse cx="80" cy="100" rx="52" ry="6" fill="#dce2e0" />
      <g className="float"><rect x="58" y="14" width="30" height="36" rx="5" fill="#fbf0dc" stroke="#d9901a" strokeWidth="2" /><path d="M65 26h16M65 34h16M65 42h9" stroke="#d9901a" strokeWidth="2" strokeLinecap="round" /></g>
      <g className="float late"><circle cx="112" cy="34" r="11" fill="#ece5fd" stroke="#8b5cf6" strokeWidth="2" /><path d="m107 34 4 4 6-7" fill="none" stroke="#8b5cf6" strokeWidth="2" strokeLinecap="round" /></g>
      <path d="M40 58h80l-6 38a5 5 0 0 1-5 4H51a5 5 0 0 1-5-4z" fill="#e3efec" stroke="#0f4c45" strokeWidth="2" />
      <path d="M40 58 28 70l20 6 10-18zm80 0 12 12-20 6-10-18z" fill="#cfe4df" stroke="#0f4c45" strokeWidth="2" strokeLinejoin="round" />
      <text x="34" y="34" fontSize="14" className="twinkle">✨</text><text x="126" y="66" fontSize="11" className="twinkle late">✨</text>
    </svg>
  );
}

/** A little dashboard with a calendar, for the top of Today and the sign-in screen. */
export function DayArt() {
  const glass = { fill: 'rgb(255 255 255 / .09)', stroke: 'rgb(255 255 255 / .16)' };
  const line = (x: number, y: number, w: number) => <rect x={x} y={y} width={w} height="5" rx="2.5" fill="rgb(255 255 255 / .22)" />;
  return (
    <svg viewBox="0 0 300 190" width="252" height="160" aria-hidden className="hidden shrink-0 lg:block">
      <g className="float">
        <rect x="40" y="35" width="200" height="130" rx="10" {...glass} />
        <circle cx="52" cy="46" r="3" fill="#f87171" /><circle cx="62" cy="46" r="3" fill="#fbbf24" /><circle cx="72" cy="46" r="3" fill="#4ade80" />
        <rect x="50" y="60" width="58" height="96" rx="6" {...glass} />{[72, 90, 108].map((y, i) => <g key={y}><circle cx="61" cy={y} r="4" fill={i ? 'rgb(255 255 255 / .3)' : '#fbbf24'} />{line(70, y - 2.5, 30)}</g>)}
        <rect x="118" y="60" width="112" height="42" rx="6" {...glass} /><circle cx="134" cy="81" r="8" fill="rgb(255 255 255 / .2)" />{line(148, 74, 64)}{line(148, 85, 44)}
        <rect x="118" y="110" width="112" height="46" rx="6" {...glass} />{[[128, 24, '#57c9b0'], [146, 34, '#8b5cf6'], [164, 16, '#efaa3c'], [182, 28, '#57c9b0'], [200, 38, '#8b5cf6']].map(([x, h, c], i) =>
          <rect key={i} x={x as number} y={150 - (h as number)} width="11" height={h as number} rx="2" fill={c as string} className="grow" style={{ animationDelay: `${.25 + i * .1}s` }} />)}
      </g>
      <g className="float late">
        <rect x="208" y="14" width="76" height="70" rx="8" fill="#1d5c4e" stroke="rgb(255 255 255 / .2)" /><rect x="208" y="14" width="76" height="17" rx="8" fill="#5fc2a4" />
        <path d="M225 9v11M267 9v11" stroke="#d1fae5" strokeWidth="4" strokeLinecap="round" />
        {[0, 1, 2].flatMap(r => [0, 1, 2, 3].map(c => <rect key={r + '-' + c} x={218 + c * 15} y={39 + r * 13} width="9" height="8" rx="2" fill={r === 1 && c === 2 ? '#4ade80' : 'rgb(255 255 255 / .28)'} />))}
      </g>
      <g className="float"><rect x="178" y="142" width="96" height="36" rx="9" fill="#1b4a40" stroke="rgb(255 255 255 / .2)" /><circle cx="195" cy="160" r="10" fill="#22c55e" /><path d="m190 160 4 4 6-8" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />{line(212, 153, 46)}{line(212, 163, 32)}</g>
      <path d="m20 70 3 9 9 3-9 3-3 9-3-9-9-3 9-3z" fill="#fbbf24" className="twinkle" /><circle cx="290" cy="112" r="4" fill="#5fc2a4" className="twinkle late" />
    </svg>
  );
}
