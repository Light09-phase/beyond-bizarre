// app/components/MangaFX.tsx
// Shared dark-manga building blocks for the Abilities + Mechanics pages.
// Styles for every class used here (bb-*) live in globals.css.
// Everything animated respects the FX toggle (.fx-off) and prefers-reduced-motion.
'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { motion } from 'framer-motion';

const fxOff = () =>
  typeof document !== 'undefined' && document.documentElement.classList.contains('fx-off');

/* ------------------------------------------------------------------ */
/* SliceIn: drop-in replacement for FadeScaleIn.                       */
/* Reveals ONCE (never replays while scrolling), uses a single shared  */
/* IntersectionObserver for every panel on the page, staggers items    */
/* that enter together, and only animates transform + opacity so it    */
/* stays on the GPU.                                                   */
/* ------------------------------------------------------------------ */
let sharedIO: IntersectionObserver | null = null;
const ioCbs = new WeakMap<Element, (i: number) => void>();

function observeOnce(el: Element, cb: (i: number) => void) {
  if (typeof IntersectionObserver === 'undefined') {
    cb(0);
    return () => {};
  }
  if (!sharedIO) {
    sharedIO = new IntersectionObserver(
      (entries) => {
        let i = 0;
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const f = ioCbs.get(e.target);
          if (!f) continue;
          ioCbs.delete(e.target);
          sharedIO?.unobserve(e.target);
          f(i++);
        }
      },
      // start slightly BEFORE the panel scrolls into view so nothing pops in late
      { rootMargin: '0px 0px 90px 0px' }
    );
  }
  ioCbs.set(el, cb);
  sharedIO.observe(el);
  return () => {
    ioCbs.delete(el);
    sharedIO?.unobserve(el);
  };
}

export function SliceIn({
  children,
  delay = 0,
  className = '',
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  const id = useId();
  const dir = (['l', 'r', 'u'] as const)[
    [...id].reduce((a, c) => a + c.charCodeAt(0), 0) % 3
  ];
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'out' | 'in' | 'done'>('out');

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return observeOnce(el, (i) => {
      el.style.animationDelay = `${delay + Math.min(i, 6) * 55}ms`;
      setState('in');
    });
  }, [delay]);

  return (
    <div
      ref={ref}
      data-dir={dir}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) setState('done');
      }}
      className={`bb-slice ${state !== 'out' ? 'bb-slice-in' : ''} ${
        state === 'done' ? 'bb-slice-done' : ''
      } ${className}`}
    >
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Tilt: 3D tilt + moving highlight that follows the cursor.           */
/* Work is batched into one requestAnimationFrame per frame.           */
/* ------------------------------------------------------------------ */
export function Tilt({
  children,
  className = '',
  max = 4,
}: {
  children: React.ReactNode;
  className?: string;
  max?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const raf = useRef(0);
  const pos = useRef({ x: 0, y: 0 });

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const flush = () => {
    raf.current = 0;
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = (pos.current.x - r.left) / r.width - 0.5;
    const py = (pos.current.y - r.top) / r.height - 0.5;
    el.style.setProperty('--rx', `${(-py * max).toFixed(2)}deg`);
    el.style.setProperty('--ry', `${(px * max).toFixed(2)}deg`);
    el.style.setProperty('--mx', `${((px + 0.5) * 100).toFixed(1)}%`);
    el.style.setProperty('--my', `${((py + 0.5) * 100).toFixed(1)}%`);
  };

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || fxOff()) return;
    pos.current = { x: e.clientX, y: e.clientY };
    if (!raf.current) raf.current = requestAnimationFrame(flush);
  };
  const onLeave = () => {
    cancelAnimationFrame(raf.current);
    raf.current = 0;
    const el = ref.current;
    if (!el) return;
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
  };

  return (
    <div ref={ref} onPointerMove={onMove} onPointerLeave={onLeave} className={`bb-tilt ${className}`}>
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* SfxBurst: tab-switch accent. It used to slam a full-screen wipe and */
/* a giant glyph over the content; now it is a thin gold edge sweep    */
/* plus a small katakana stamp in the corner, so you can always see    */
/* the page while it changes. Skips the first render.                  */
/* ------------------------------------------------------------------ */
const BURSTS = ['ゴ', 'ドン', 'ゴゴ', 'ズン'];

export function SfxBurst({ trigger }: { trigger: string }) {
  // Compare against the previous trigger instead of using a "first render" flag:
  // React StrictMode runs effects twice on mount in dev.
  const prev = useRef(trigger);
  const [n, setN] = useState(0);
  const [live, setLive] = useState(false);

  useEffect(() => {
    if (prev.current === trigger) return;
    prev.current = trigger;
    setN((v) => v + 1);
    setLive(true);
    const t = setTimeout(() => setLive(false), 950);
    return () => clearTimeout(t);
  }, [trigger]);

  if (!n || !live) return null;
  return (
    <>
      <div key={`w${n}`} className="bb-edge" aria-hidden />
      <div key={`b${n}`} className="bb-stamp" aria-hidden>
        {BURSTS[n % BURSTS.length]}
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* MangaBackdrop: fixed full-page background.                          */
/* ink base > drifting gold harlequin diamonds > halftone > speed      */
/* lines (flare on scroll speed) > ゴ glyphs > vignette.               */
/* ------------------------------------------------------------------ */
export function MangaBackdrop() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    let last = window.scrollY;
    let v = 0;
    let running = false;

    const tick = () => {
      const y = window.scrollY;
      const d = Math.abs(y - last);
      last = y;
      v = Math.max(v * 0.92, Math.min(1, d / 45));
      el.style.setProperty('--sy', String(y));
      el.style.setProperty('--v', v.toFixed(3));
      if (v > 0.01 || d > 0) {
        raf = requestAnimationFrame(tick);
      } else {
        running = false;
      }
    };
    const kick = () => {
      if (fxOff() || running) return;
      running = true;
      raf = requestAnimationFrame(tick);
    };

    window.addEventListener('scroll', kick, { passive: true });
    kick();
    return () => {
      window.removeEventListener('scroll', kick);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div ref={ref} className="bb-backdrop" aria-hidden>
      <div className="bb-bd-base" />
      <div className="bb-bd-dwrap">
        <div className="bb-bd-diamonds" />
      </div>
      <div className="bb-bd-halftone" />
      <div className="bb-bd-speed" />
      <div className="bb-bd-sfx bb-bd-sfx-l">
        <span>ゴ</span>
        <span>ゴ</span>
        <span>ゴ</span>
      </div>
      <div className="bb-bd-sfx bb-bd-sfx-r">
        <span>ゴ</span>
        <span>ゴ</span>
        <span>ゴ</span>
      </div>
      <div className="bb-bd-vignette" />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* StatWheel: the JoJo hexagon stat chart. Draws itself in.            */
/* Decorative emblem, the values are not game data.                    */
/* ------------------------------------------------------------------ */
const WHEEL_LABELS = ['PWR', 'SPD', 'RNG', 'DUR', 'PRC', 'POT'];

function StatWheel({ values }: { values: number[] }) {
  const cx = 100;
  const cy = 100;
  const R = 74;
  const pt = (i: number, r: number) => {
    const a = ((-90 + i * 60) * Math.PI) / 180;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const;
  };
  const ring = (k: number) =>
    Array.from({ length: 6 }, (_, i) => pt(i, R * k).map((n) => n.toFixed(1)).join(',')).join(' ');
  const valuePts = values
    .slice(0, 6)
    .map((v, i) => pt(i, R * v).map((n) => n.toFixed(1)).join(','))
    .join(' ');

  return (
    <svg viewBox="0 0 200 200" className="h-full w-full overflow-visible">
      <g className="bb-spin" style={{ transformOrigin: '100px 100px' }}>
        <circle cx={cx} cy={cy} r={R + 18} fill="none" stroke="#c5a059" strokeOpacity="0.35" strokeDasharray="2 6" />
      </g>

      {[0.33, 0.66].map((k) => (
        <polygon key={k} points={ring(k)} fill="none" stroke="#444444" strokeWidth="0.8" />
      ))}

      {Array.from({ length: 6 }, (_, i) => {
        const [x, y] = pt(i, R);
        return (
          <motion.line
            key={i}
            x1={cx}
            y1={cy}
            x2={x}
            y2={y}
            stroke="#444444"
            strokeWidth="0.8"
            initial={{ pathLength: 0 }}
            whileInView={{ pathLength: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6, delay: 0.3 + i * 0.08 }}
          />
        );
      })}

      <motion.polygon
        points={ring(1)}
        fill="none"
        stroke="#e6c278"
        strokeWidth="2"
        initial={{ pathLength: 0 }}
        whileInView={{ pathLength: 1 }}
        viewport={{ once: true }}
        transition={{ duration: 1.3, ease: 'easeInOut' }}
      />

      <motion.polygon
        points={valuePts}
        fill="rgba(197,160,89,0.55)"
        stroke="#e6c278"
        strokeWidth="1.5"
        style={{ transformOrigin: '100px 100px' }}
        initial={{ scale: 0, opacity: 0 }}
        whileInView={{ scale: 1, opacity: 1 }}
        viewport={{ once: true }}
        transition={{ duration: 0.9, delay: 1.1, ease: [0.2, 1.3, 0.4, 1] }}
      />

      {WHEEL_LABELS.map((l, i) => {
        const [x, y] = pt(i, R + 12);
        return (
          <text
            key={l}
            x={x}
            y={y}
            fill="#e6c278"
            fontSize="8"
            fontFamily="monospace"
            textAnchor="middle"
            dominantBaseline="middle"
          >
            {l}
          </text>
        );
      })}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* MangaHeader: page hero shared by both pages.                        */
/* ------------------------------------------------------------------ */
function useTypewriter(text: string, delay = 600, speed = 14) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (fxOff()) {
      setN(text.length);
      return;
    }
    setN(0);
    let id: ReturnType<typeof setInterval>;
    const t = setTimeout(() => {
      id = setInterval(() => {
        setN((v) => {
          if (v >= text.length) {
            clearInterval(id);
            return v;
          }
          return v + 1;
        });
      }, speed);
    }, delay);
    return () => {
      clearTimeout(t);
      clearInterval(id);
    };
  }, [text, delay, speed]);
  return text.slice(0, n);
}

export interface MangaHeaderProps {
  kicker: string;
  title: string;
  accent: string;
  blurb: string;
  katakana: string;
  patch: string;
  wheel?: number[];
}

export function MangaHeader({
  kicker,
  title,
  accent,
  blurb,
  katakana,
  patch,
  wheel = [0.9, 0.7, 0.55, 0.85, 0.65, 0.8],
}: MangaHeaderProps) {
  const typed = useTypewriter(blurb);

  const slam = (word: string, base: number, accentWord = false) =>
    word.split('').map((ch, i) => (
      <motion.span
        key={`${word}-${i}`}
        initial={{ y: -90, opacity: 0, rotate: -10, scale: 1.7 }}
        animate={{ y: 0, opacity: 1, rotate: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 380, damping: 18, delay: base + i * 0.045 }}
        className={`inline-block ${accentWord ? 'bb-title-accent' : ''}`}
      >
        {ch === ' ' ? '\u00A0' : ch}
      </motion.span>
    ));

  return (
    <header className="relative mx-auto mb-6 max-w-7xl">
      {/* top strip */}
      <div className="flex flex-col items-center justify-between gap-3 border-b-2 border-[#c5a059] bg-black/80 px-5 py-2 md:flex-row">
        <div className="flex items-center gap-3">
          <span className="h-3 w-3 rotate-45 bg-[#c5a059] shadow-[0_0_15px_#c5a059] animate-pulse" />
          <span className="font-['Cormorant_Upright',serif] text-lg font-bold uppercase tracking-[0.25em] text-[#e6c278]">
            Codex Registry // Vol. I
          </span>
        </div>
        <div className="flex items-center gap-5 font-mono text-[10px] uppercase tracking-widest text-[#9a9a9a]">
          <span>System v1.0.0</span>
          <span>Status: Active Combat</span>
          <span className="text-[#c5a059]">Phase Zer0 Interactive</span>
        </div>
      </div>

      {/* hero */}
      <div className="relative overflow-hidden border-b-2 border-[#2a2a2a] bg-[#050505]">
        <div className="bb-hero-speed" />
        <div className="bb-halftone-layer" />
        <div className="pointer-events-none absolute left-0 top-0 hidden h-full w-[66%] bg-[#c5a059] [clip-path:polygon(0_0,100%_0,84%_100%,0_100%)] md:block" />
        <div className="pointer-events-none absolute left-0 top-0 hidden h-full w-[65%] bg-[#080808]/95 [clip-path:polygon(0_0,100%_0,84%_100%,0_100%)] md:block" />
        <div className="relative z-10 grid items-center gap-8 px-6 py-10 md:grid-cols-[1fr_auto] md:px-12 md:py-14">
          <div>
            <div className="mb-4 flex items-center gap-3">
              <span className="bb-grad h-0.5 w-10" />
              <span className="font-mono text-[10px] font-bold uppercase tracking-[0.4em] text-[#e6c278]">{kicker}</span>
            </div>

            <h1 className="bb-title font-p5 text-6xl uppercase leading-[0.95] tracking-wide text-white md:text-8xl">
              <span className="block">{slam(title, 0.15)}</span>
              <span className="block">{slam(accent, 0.15 + title.length * 0.045 + 0.1, true)}</span>
            </h1>

            <p className="mt-6 min-h-[4.5rem] max-w-2xl border-l-4 [border-image:linear-gradient(180deg,hsl(220_95%_60%),hsl(300_95%_62%))_1] pl-4 text-sm leading-7 text-[#bcbcbc] md:text-base">
              {typed}
              <span className="bb-caret" />
            </p>
          </div>

          <div className="relative mx-auto flex flex-col items-center gap-3 md:mx-0">
            <div className="bb-vert-kana" aria-hidden>
              {katakana}
            </div>
            <div className="h-48 w-48 md:h-56 md:w-56">
              <StatWheel values={wheel} />
            </div>
            <div className="-skew-x-12 border-2 border-white bg-black px-4 py-2 text-center shadow-[4px_4px_0_#c5a059]">
              <span className="block skew-x-12 font-mono text-[9px] uppercase tracking-widest text-[#9a9a9a]">Current Patch</span>
              <strong className="block skew-x-12 font-mono text-xs text-white">{patch}</strong>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}

/* ------------------------------------------------------------------ */
/* SFX = click sounds. One sound plays whenever a button / link /      */
/* tab is clicked, anywhere on the site (useClickSfx is mounted once   */
/* in page.tsx). The header has an "SFX On/Off" toggle.                */
/* Put your sound files in public/audio/ and point to them here.       */
/* Anything still set to "ADD SFX LINK HERE" stays silent.             */
/* ------------------------------------------------------------------ */
export const SFX_PLACEHOLDER = 'ADD SFX LINK HERE';

export const SFX_SOUNDS = {
  click: '/audio/Unparryable_Sound.mp3', // every button / link click
  tab: SFX_PLACEHOLDER, // optional: a different sound for tab buttons (falls back to click)
  volume: 0.5,
};

const isRealSfx = (src?: string) =>
  !!src && src.trim() !== '' && !src.toUpperCase().startsWith('ADD SFX');

const SFX_KEY = 'bb_sfx';
export function getSfxEnabled() {
  try {
    return localStorage.getItem(SFX_KEY) !== '0';
  } catch {
    return true;
  }
}
export function setSfxEnabled(on: boolean) {
  try {
    localStorage.setItem(SFX_KEY, on ? '1' : '0');
  } catch {}
  window.dispatchEvent(new Event('bb-sfx-change'));
}
export function useSfxEnabled() {
  const [on, setOn] = useState(true);
  useEffect(() => {
    const sync = () => setOn(getSfxEnabled());
    sync();
    window.addEventListener('bb-sfx-change', sync);
    return () => window.removeEventListener('bb-sfx-change', sync);
  }, []);
  return [on, setSfxEnabled] as const;
}

const sfxBases: Record<string, HTMLAudioElement> = {};
function playSfx(url: string) {
  if (!isRealSfx(url)) return;
  let base = sfxBases[url];
  if (!base) {
    base = new Audio(url);
    base.preload = 'auto';
    sfxBases[url] = base;
  }
  // clone so rapid clicks can overlap instead of cutting each other off
  const a = base.cloneNode(true) as HTMLAudioElement;
  a.volume = SFX_SOUNDS.volume;
  a.play().catch(() => {});
}

export function useClickSfx() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!getSfxEnabled()) return;
      const t = e.target as Element | null;
      const el = t?.closest?.(
        'button, a[href], [role="button"], select, summary, input[type="checkbox"], input[type="radio"]'
      );
      if (!el || (el as HTMLButtonElement).disabled || el.closest('[data-no-sfx]')) return;
      const isTab = !!el.closest('.bb-tab');
      playSfx(isTab && isRealSfx(SFX_SOUNDS.tab) ? SFX_SOUNDS.tab : SFX_SOUNDS.click);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);
}

/* ------------------------------------------------------------------ */
/* MangaPanel: a manga page panel. Slanted frame, thick pale border,   */
/* hard offset shadow, halftone shading, optional speed lines.         */
/* tone="paper" gives the white screentone panel; "ink" the dark one.  */
/* ------------------------------------------------------------------ */
export function MangaPanel({
  shape = 'a',
  tone = 'ink',
  speed = false,
  accent = '#c5a059',
  delay = 0,
  className = '',
  bodyClassName = '',
  children,
  sfx,
}: {
  shape?: 'a' | 'b' | 'c' | 'd' | 'e';
  tone?: 'ink' | 'paper';
  speed?: boolean;
  accent?: string;
  delay?: number;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
  sfx?: React.ReactNode;
}) {
  return (
    <SliceIn delay={delay} className={className}>
      <div className="bb-panel-shadow" style={{ ['--pa' as string]: accent } as React.CSSProperties}>
        <div className={`bb-panel-shade bb-shape-${shape}`} aria-hidden />
        <div className={`bb-panel bb-shape-${shape}`}>
          <div className={`bb-panel-in bb-shape-${shape}-in ${tone === 'paper' ? 'bb-paper' : 'bb-ink'}`}>
            {speed && <div className="bb-panel-speed" />}
            <div className="bb-panel-halftone" />
            <div className={`relative z-10 ${bodyClassName}`}>{children}</div>
          </div>
        </div>
        {sfx}
      </div>
    </SliceIn>
  );
}

/* ------------------------------------------------------------------ */
/* Shared helpers for art                                              */
/* ------------------------------------------------------------------ */
export const validArt = (s?: string) => !!s && (s.startsWith('/') || /^https?:\/\//i.test(s));

/* ------------------------------------------------------------------ */
/* FloatingPanels3D: black-and-white manga panels hanging in 3D space, */
/* tilting with the mouse, drifting with scroll, joined by a glowing   */
/* node constellation. Used behind the Abilities registry.             */
/*                                                                     */
/* Each panel has its OWN image. Paste a link over any                 */
/* "ADD IMAGE HERE n" below, or click the panel in site edit mode      */
/* (?edit=1) and set the image there. Empty panels stay blank manga.   */
/* ------------------------------------------------------------------ */
export const FLOAT_PANEL_IMAGES: string[] = [
  'https://i.redd.it/18wpe8aoiwya1.png',
  'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcSDONkP19MO3ltMHbjEBAsvnVp4E-Fk_FpTAfVdJVmuX9EAc462UbZxIgE&s=10',
  'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcTnWU8Q0WeNpdRfxOJFasFh-f8cXGM1tOyAPTScVzdLjw&s',
  'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRS8-x_90Kj578qCAmWN1n532EosYvqlgjvYvmvtrj64mkzZFN3lB21sH4&s=10',
  'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQGRhGGe7XJQ_PmSBwNlIkcPdkzn7bm-JTcA7_czkE_mrQ_hjnzbohuQzM&s=10',
  'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRM7Z_xREqSgpb6xYGIgcRN1etQYV1FdAQEdJTxCnokUg&s=10',
  'https://i.redd.it/qacmeb8xhl4a1.jpg',
];

interface FpSlot {
  x: number; y: number; z: number; ry: number; rx: number; rz: number; w: number; h: number; shape: 'a' | 'b' | 'c' | 'd' | 'e';
}
const FP_SLOTS: FpSlot[] = [
  { x: 1, y: 8, z: -250, ry: 30, rx: 4, rz: -4, w: 25, h: 36, shape: 'a' },
  { x: 71, y: 3, z: -420, ry: -32, rx: 6, rz: 3, w: 27, h: 38, shape: 'b' },
  { x: 76, y: 47, z: -140, ry: -24, rx: -4, rz: -3, w: 21, h: 32, shape: 'c' },
  { x: 0, y: 54, z: -120, ry: 26, rx: -3, rz: 3, w: 20, h: 31, shape: 'e' },
  { x: 33, y: 0, z: -700, ry: 0, rx: 8, rz: -2, w: 20, h: 26, shape: 'd' },
  { x: 40, y: 66, z: -620, ry: 10, rx: -8, rz: 2, w: 22, h: 29, shape: 'a' },
  { x: 56, y: 28, z: -900, ry: -12, rx: 2, rz: 5, w: 17, h: 24, shape: 'c' },
];
const FP_NODES: [number, number][] = [
  [7, 20], [15, 40], [9, 63], [21, 84], [45, 93], [69, 82], [89, 62], [93, 36], [82, 15], [58, 6], [33, 11],
];
const FP_LINKS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 0], [1, 10], [5, 3], [6, 8], [2, 6],
];

// images that fail to load (placeholders) simply stay hidden
const showImg = (e: React.SyntheticEvent<HTMLImageElement>) => {
  e.currentTarget.style.visibility = 'visible';
};
const hideImg = (e: React.SyntheticEvent<HTMLImageElement>) => {
  e.currentTarget.style.visibility = 'hidden';
};

export function FloatingPanels3D({
  images = FLOAT_PANEL_IMAGES,
  count = FP_SLOTS.length,
  lite = false,
}: {
  images?: string[];
  count?: number;
  lite?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);

  // Smooth, damped parallax: targets are set by events, a rAF loop eases toward them.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    let running = false;
    const t = { mx: 0, my: 0, sy: window.scrollY };
    const c = { mx: 0, my: 0, sy: window.scrollY };

    const tick = () => {
      c.mx += (t.mx - c.mx) * 0.08;
      c.my += (t.my - c.my) * 0.08;
      c.sy += (t.sy - c.sy) * 0.12;
      el.style.setProperty('--mx', c.mx.toFixed(4));
      el.style.setProperty('--my', c.my.toFixed(4));
      el.style.setProperty('--sy', c.sy.toFixed(1));
      const settled =
        Math.abs(t.mx - c.mx) < 0.001 && Math.abs(t.my - c.my) < 0.001 && Math.abs(t.sy - c.sy) < 0.3;
      if (settled) {
        running = false;
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    const kick = () => {
      if (running) return;
      running = true;
      raf = requestAnimationFrame(tick);
    };
    const onMove = (e: MouseEvent) => {
      if (fxOff()) return;
      t.mx = (e.clientX / window.innerWidth) * 2 - 1;
      t.my = (e.clientY / window.innerHeight) * 2 - 1;
      kick();
    };
    const onScroll = () => {
      if (fxOff()) return;
      t.sy = window.scrollY;
      kick();
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    tick();
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div ref={ref} className={`bb-fp-root ${lite ? 'bb-fp-lite' : ''}`} aria-hidden>
      {!lite && (
      <svg className="bb-fp-nodes" viewBox="0 0 100 100" preserveAspectRatio="none">
        {FP_LINKS.map(([a, b], i) => (
          <line
            key={i}
            x1={FP_NODES[a][0]}
            y1={FP_NODES[a][1]}
            x2={FP_NODES[b][0]}
            y2={FP_NODES[b][1]}
            className="bb-fp-line"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      )}
      {!lite &&
        FP_NODES.map(([x, y], i) => (
          <span key={i} className="bb-fp-node" style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${i * 0.35}s` }} />
        ))}

      <div className="bb-fp-stage">
        {FP_SLOTS.slice(0, count).map((s, i) => {
          const d = (1000 + s.z) / 1000;
          return (
            <div
              key={i}
              className="bb-fp"
              style={
                {
                  left: `${s.x}vw`,
                  top: `${s.y}vh`,
                  width: `${s.w}vw`,
                  height: `${s.h}vh`,
                  '--z': `${s.z}px`,
                  '--ry': `${s.ry}deg`,
                  '--rx': `${s.rx}deg`,
                  '--rz': `${s.rz}deg`,
                  '--px': Math.round(d * 50),
                  '--py': Math.round(d * 30),
                  '--d': d.toFixed(2),
                } as React.CSSProperties
              }
            >
              <div className="bb-fp-float" style={{ animationDelay: `${i * -1.3}s` }}>
                <div className={`bb-panel bb-shape-${s.shape} h-full`}>
                  <div className={`bb-panel-in bb-shape-${s.shape}-in bb-ink h-full`}>
                    <div className="bb-fp-blank" />
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={images[i] || `ADD IMAGE HERE ${i + 1}`}
                      alt=""
                      draggable={false}
                      decoding="async"
                      className="bb-fp-img"
                      onLoad={showImg}
                      onError={hideImg}
                    />
                    <div className="bb-fp-tone" />
                    <div className="bb-panel-halftone" style={{ opacity: 0.5 }} />
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* MangaPageBackground: a full manga page (6 panels, slanted gutters)  */
/* coloured in the stand's aura colour. Used behind a stand profile.   */
/* Each panel takes its own image (images[0..5]); panel 2 falls back   */
/* to the stand's full art. Empty panels stay tinted blank.            */
/* ------------------------------------------------------------------ */
const PAGE_PANELS: { pts: string; speed: string }[] = [
  { pts: '0 0, 44 0, 39 37, 0 37', speed: '100% 0%' },
  { pts: '46.5 0, 100 0, 100 30, 41.5 37', speed: '0% 100%' },
  { pts: '0 39.5, 33 39.5, 28 70, 0 70', speed: '100% 100%' },
  { pts: '35.5 39.5, 100 31.8, 100 66, 30.5 70', speed: '0% 0%' },
  { pts: '0 72.5, 52 72.5, 47 100, 0 100', speed: '100% 0%' },
  { pts: '54.5 72.5, 100 68.5, 100 100, 49.5 100', speed: '0% 50%' },
];
const toClip = (pts: string) =>
  `polygon(${pts
    .split(',')
    .map((p) => p.trim().split(' ').map((n) => `${n}%`).join(' '))
    .join(', ')})`;
const bbox = (pts: string) => {
  const xy = pts.split(',').map((p) => p.trim().split(' ').map(Number));
  const xs = xy.map((q) => q[0]);
  const ys = xy.map((q) => q[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  return { left: x0, top: y0, width: Math.max(...xs) - x0, height: Math.max(...ys) - y0 };
};

export function MangaPageBackground({
  color,
  standId,
  images = [],
  art,
}: {
  color: string;
  standId: string;
  images?: (string | undefined)[];
  art?: string;
}) {
  return (
    <div className="bb-pagebg" style={{ ['--sc' as string]: color } as React.CSSProperties} aria-hidden>
      {PAGE_PANELS.map((p, i) => {
        const own = images[i];
        const src = own && own.trim() ? own : i === 1 && validArt(art) ? (art as string) : `ADD IMAGE HERE/${standId}-panel-${i + 1}`;
        const bb = bbox(p.pts);
        return (
          <div key={i} className="bb-pp" style={{ clipPath: toClip(p.pts), animationDelay: `${i * 90}ms` }}>
            {/* image box = the panel's own bounding box, so click-to-edit picks the right panel */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt=""
              draggable={false}
              className="bb-pp-art"
              style={{ left: `${bb.left}%`, top: `${bb.top}%`, width: `${bb.width}%`, height: `${bb.height}%` }}
              onLoad={showImg}
              onError={hideImg}
            />
            <div className="bb-pp-tint" />
            <div
              className="bb-pp-speed"
              style={{
                background: `repeating-conic-gradient(from ${i * 17}deg at ${p.speed}, rgba(255,255,255,0.55) 0deg 0.7deg, transparent 0.7deg 9deg)`,
              }}
            />
            <div className="bb-pp-dots" />
          </div>
        );
      })}
      <svg className="bb-pp-lines" viewBox="0 0 100 100" preserveAspectRatio="none">
        {PAGE_PANELS.map((p, i) => (
          <polygon key={i} points={p.pts.replace(/,/g, ' ').replace(/\s+/g, ' ')} vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      <div className="bb-pp-vignette" />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* StandStatWheel: JoJo-style stat dial with A-E rings, drawn in       */
/* values are 0-100 in this order: power, speed, range, durability,    */
/* precision, potential.                                               */
/* ------------------------------------------------------------------ */
export const gradeFor = (v: number) => (v >= 80 ? 'A' : v >= 60 ? 'B' : v >= 40 ? 'C' : v >= 20 ? 'D' : 'E');

const DIAL_LABELS = ['POWER', 'SPEED', 'RANGE', 'DURABILITY', 'PRECISION', 'POTENTIAL'];

export function StandStatWheel({
  values,
  color,
  pending = false,
}: {
  values: number[];
  color: string;
  pending?: boolean;
}) {
  const cx = 130;
  const cy = 130;
  const R = 78;
  const pt = (i: number, r: number) => {
    const a = ((-90 + i * 60) * Math.PI) / 180;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const;
  };
  const ring = (k: number) =>
    Array.from({ length: 6 }, (_, i) => pt(i, R * k).map((n) => n.toFixed(1)).join(',')).join(' ');
  const poly = values
    .slice(0, 6)
    .map((v, i) => pt(i, R * Math.max(0.04, Math.min(1, v / 100))).map((n) => n.toFixed(1)).join(','))
    .join(' ');

  return (
    <svg viewBox="0 0 260 260" className="h-full w-full overflow-visible">
      <circle cx={cx} cy={cy} r={118} fill="#f2f2f2" stroke="#080808" strokeWidth="4" />
      <circle cx={cx} cy={cy} r={110} fill="none" stroke="#080808" strokeWidth="1" strokeDasharray="1.5 4" />
      {[0.2, 0.4, 0.6, 0.8, 1].map((k) => (
        <polygon key={k} points={ring(k)} fill="none" stroke="#080808" strokeOpacity={k === 1 ? 0.8 : 0.3} strokeWidth={k === 1 ? 1.4 : 0.8} />
      ))}
      {Array.from({ length: 6 }, (_, i) => {
        const [x, y] = pt(i, R);
        return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke="#080808" strokeOpacity="0.45" strokeWidth="0.8" />;
      })}

      {pending ? (
        <polygon points={ring(0.35)} fill="none" stroke="#080808" strokeOpacity="0.5" strokeWidth="1.5" strokeDasharray="4 4" />
      ) : (
        <motion.polygon
          points={poly}
          fill={color}
          fillOpacity="0.6"
          stroke="#080808"
          strokeWidth="2.4"
          strokeLinejoin="round"
          style={{ transformOrigin: '130px 130px' }}
          initial={{ scale: 0, opacity: 0 }}
          whileInView={{ scale: 1, opacity: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.9, delay: 0.3, ease: [0.2, 1.3, 0.4, 1] }}
        />
      )}

      {['A', 'B', 'C', 'D', 'E'].map((g, i) => (
        <text key={g} x={cx + 5} y={cy - R * (0.9 - i * 0.2) + 3} fontSize="9" fontWeight="700" fill="#080808" fontFamily="monospace">
          {g}
        </text>
      ))}
      {DIAL_LABELS.map((l, i) => {
        const [x, y] = pt(i, R + 22);
        return (
          <text key={l} x={x} y={y} fontSize="8" fontWeight="700" fill="#080808" fontFamily="monospace" textAnchor="middle" dominantBaseline="middle" letterSpacing="0.5">
            {l}
          </text>
        );
      })}
    </svg>
  );
}