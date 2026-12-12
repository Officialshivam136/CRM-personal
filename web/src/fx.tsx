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

/** Small scene for the top of Today. The sun becomes a moon after 6 pm. */
export function DayArt() {
  const night = new Date().getHours() >= 18 || new Date().getHours() < 6;
  return (
    <svg viewBox="0 0 220 140" width="220" height="140" aria-hidden className="hidden shrink-0 sm:block">
      <circle cx="170" cy="36" r="30" fill={night ? '#c7d2fe' : '#fcd34d'} opacity=".28" className="pulse-soft" />
      <circle cx="170" cy="36" r="18" fill={night ? '#e0e7ff' : '#fbbf24'} />
      {night && <circle cx="178" cy="30" r="15" fill="#14463f" />}
      <g className="float">
        <rect x="24" y="44" width="112" height="76" rx="10" fill="#fff" />
        <rect x="24" y="44" width="112" height="18" rx="9" fill="#e3efec" />
        <circle cx="35" cy="53" r="3" fill="#e8624a" /><circle cx="45" cy="53" r="3" fill="#d9901a" /><circle cx="55" cy="53" r="3" fill="#22c55e" />
        {[[38, 30, '#4a6fa5'], [58, 44, '#8b5cf6'], [78, 24, '#d9901a'], [98, 36, '#0f4c45']].map(([x, h, c], i) =>
          <rect key={i} x={x as number} y={110 - (h as number)} width="13" height={h as number} rx="3" fill={c as string} className="grow" style={{ animationDelay: `${.25 + i * .1}s` }} />)}
      </g>
      <g className="float late"><rect x="128" y="86" width="62" height="34" rx="10" fill="#22c55e" /><path d="m140 103 6 6 11-12" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /><path d="M163 100h17M163 108h11" stroke="#fff" strokeWidth="3" strokeLinecap="round" /></g>
      <text x="6" y="40" fontSize="18" className="twinkle">✨</text><text x="196" y="82" fontSize="14" className="twinkle late">✨</text>
    </svg>
  );
}
