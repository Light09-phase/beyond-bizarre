'use client';

import { memo, useCallback, useEffect, useRef, useState, startTransition } from 'react';
import dynamic from 'next/dynamic';
import { motion } from 'framer-motion';
import LoadingScreen from '@/app/components/loadingscreen';
import About from '@/app/components/About';
import Header from '@/app/components/header';
import ScrollProgress from '@/app/components/ScrollProgress';
import SiteEditor from '@/app/components/SiteEditor';
import StarWipe, { type WipePhase } from '@/app/components/StarWipe';
import { NAV_ITEMS } from '@/app/components/nav';
import { MangaBackdrop, useClickSfx } from '@/app/components/MangaFX';
import { waitForPageReady } from '@/app/lib/assetGate';

// The three big pages are split into their own chunks: the menu loads fast, and
// each page downloads on first hover/open (see `loaders` + prefetch below).
const Combat = dynamic(() => import('@/app/components/Combat'));
const Abilities = dynamic(() => import('@/app/components/Ability'));
const Background = dynamic(() => import('@/app/components/Background'));
const loaders: Record<string, () => Promise<unknown>> = {
  combat: () => import('@/app/components/Combat'),
  abilities: () => import('@/app/components/Ability'),
  background: () => import('@/app/components/Background'),
};
const prefetch = (tab: string) => {
  loaders[tab]?.().catch(() => {});
};

const AboutM = memo(About);
const HeaderM = memo(Header);

// ---------- small helpers ----------
const RANSOM = [
  'bg-white text-black',
  'bg-[#111111] text-white border-2 border-white',
  'bg-[#c5a059] text-black',
  'bg-[#c5a059] text-black',
  'bg-black text-[#c5a059] border-2 border-[#c5a059]',
];
const TILT = [-4, 3, -2, 5, -3, 2, -5, 4];

function Ransom({ text, seed = 0 }: { text: string; seed?: number }) {
  return (
    <span className="flex flex-wrap items-end gap-1">
      {text.split('').map((ch, i) => (
        <span
          key={i}
          className={`font-p5 inline-block px-2 py-0.5 text-5xl uppercase leading-none shadow-[3px_3px_0_rgba(0,0,0,0.8)] sm:text-7xl ${RANSOM[(i + seed) % RANSOM.length]}`}
          style={{ transform: `rotate(${TILT[(i + seed) % TILT.length]}deg)` }}
        >
          {ch}
        </span>
      ))}
    </span>
  );
}

// ---------- title logo ----------
// 'image' shows the picture below; 'text' brings back the cut-out BEYOND BIZARRE letters.
const TITLE_MODE: 'image' | 'text' = 'image';
// Replace this with your title image (e.g. "/logo-title.png"), or click it in site edit mode (?edit=1).
const TITLE_IMAGE = '/beyond-bizarre-logo.png';

function TitleLogo() {
  const [ok, setOk] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);

  // If the image finished loading before React attached onLoad (cached image / SSR hydration),
  // onLoad never fires and the placeholder would stay up forever. Check it on mount.
  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) setOk(true);
  }, []);

  return (
    <div
      className={`relative w-[min(34rem,88vw)] ${
        ok ? '' : 'aspect-[2.8/1] border-2 border-dashed border-[#c5a059] bg-black/40'
      }`}
    >
      {!ok && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 px-4 text-center">
          <span className="font-p5 text-3xl uppercase tracking-wide text-white sm:text-4xl">ADD TITLE IMAGE HERE</span>
          <span className="font-mono text-[10px] uppercase tracking-widest text-[#9a9a9a]">Title logo / transparent PNG</span>
        </div>
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={imgRef}
        src={TITLE_IMAGE}
        alt="Beyond Bizarre"
        draggable={false}
        decoding="async"
        className={ok ? 'block h-auto w-full' : 'invisible absolute inset-0 h-full w-full object-contain object-left'}
        onLoad={() => setOk(true)}
        onError={() => setOk(false)}
      />
    </div>
  );
}

// The typewriter ticks every 22ms. It lives in its own component so only these
// few words re-render, not the whole homepage (this was a big part of the lag).
function Blurb({ text }: { text: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    setN(0);
    const id = setInterval(() => {
      setN((v) => {
        if (v >= text.length) {
          clearInterval(id);
          return v;
        }
        return v + 1;
      });
    }, 22);
    return () => clearInterval(id);
  }, [text]);
  return <>{text.slice(0, n)}</>;
}

function ComingSoon({ title }: { title: string }) {
  return (
    <section className="p5-stars relative flex min-h-screen flex-col items-center justify-center px-4 pt-20 text-center">
      <p className="p5-slant relative border-l-8 border-[#c5a059] bg-[#111111] px-10 py-4 font-p5 text-4xl italic uppercase tracking-wide text-white sm:text-6xl">
        {title}
      </p>
      <p className="relative mt-6 font-ui text-xl font-semibold tracking-widest text-[#c5a059]">Coming soon</p>
    </section>
  );
}

// ---------- the menu (owns its own hover/keyboard state so hovering never re-renders the page) ----------
const tickerRow = (
  <span className="flex items-center">
    {Array.from({ length: 4 }).flatMap(() => [...NAV_ITEMS.map((n) => n.label.toUpperCase()), 'BEYOND BIZARRE']).map((t, i) => (
      <span key={i} className="flex items-center">
        <span>{t}</span>
        <span className={`mx-4 ${i % 4 === 3 ? 'bb-grad-text' : 'text-[#c5a059]'}`}>◆</span>
      </span>
    ))}
  </span>
);

const HomeHero = memo(function HomeHero({
  entered,
  setActiveTab,
}: {
  entered: boolean;
  setActiveTab: (tab: string) => void;
}) {
  const [sel, setSel] = useState(0);
  const selRef = useRef(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  selRef.current = sel;

  // Menu keyboard: up/down to choose, Enter to open
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSel((s) => (s + 1) % NAV_ITEMS.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSel((s) => (s - 1 + NAV_ITEMS.length) % NAV_ITEMS.length);
      } else if (e.key === 'Enter' && document.activeElement === document.body) {
        setActiveTab(NAV_ITEMS[selRef.current].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setActiveTab]);

  useEffect(() => {
    videoRef.current?.play().catch(() => {});
  }, [entered]);

  return (
    <section className="relative flex min-h-screen flex-col justify-center overflow-hidden px-5 pb-20 pt-24 sm:px-10">
      {/* Background: grayscale video + halftone (no scale / contrast filters: they cost a full-screen GPU pass) */}
      <video
        ref={videoRef}
        src="/stardust-crusaders.mp4"
        autoPlay
        loop
        muted
        playsInline
        preload="auto"
        className="pointer-events-none absolute inset-0 z-0 h-full w-full object-cover grayscale"
      />
      <div className="pointer-events-none absolute inset-0 z-[1] bg-black opacity-50" />
      <div className="p5-halftone pointer-events-none absolute inset-0 z-[2] opacity-40" />
      <div className="pointer-events-none absolute inset-0 z-[2] bg-gradient-to-t from-[#040404] via-transparent to-[#040404]/70" />
      <div className="pointer-events-none absolute left-0 top-[8%] z-[3] hidden h-[48%] w-[65%] bg-[#c5a059] [clip-path:polygon(0_0,100%_0,82%_100%,0_100%)] md:block" />
      <div className="pointer-events-none absolute left-0 top-[8%] z-[3] hidden h-[48%] w-[64%] bg-[#0b0c0f]/90 [clip-path:polygon(0_0,100%_0,82%_100%,0_100%)] md:block" />

      {/* Title + dialogue (left) */}
      <div className="relative z-20 max-w-2xl">
        <motion.p
          initial={{ opacity: 0, y: -10 }}
          animate={entered ? { opacity: 1, y: 0 } : { opacity: 0, y: -10 }}
          transition={{ duration: 0.5, delay: 0.1 }}
          className="mb-3 font-ui text-sm font-semibold tracking-[0.35em] text-[#e6e6e6] sm:text-base"
        >
          A JoJo's Bizarre Adventure fan-made experience
        </motion.p>

        <motion.div
          initial={{ opacity: 0, x: -60, rotate: -3 }}
          animate={entered ? { opacity: 1, x: 0, rotate: 0 } : { opacity: 0, x: -60, rotate: -3 }}
          transition={{ duration: 0.6, delay: 0.25, ease: [0.12, 0.8, 0.2, 1] }}
          className="flex flex-col gap-2"
        >
          {TITLE_MODE === 'image' ? (
            <TitleLogo />
          ) : (
            <>
              <Ransom text="BEYOND" seed={0} />
              <Ransom text="BIZARRE" seed={2} />
            </>
          )}
        </motion.div>

        <motion.div
          initial={{ opacity: 0 }}
          animate={entered ? { opacity: 1 } : { opacity: 0 }}
          transition={{ duration: 0.5, delay: 0.7 }}
          className="relative mt-8 max-w-md"
        >
          <span className="absolute -top-4 left-3 z-10 -skew-x-12 bg-[#c5a059] px-3 py-0.5 font-p5 text-xs uppercase tracking-widest text-black">
            <span className="block skew-x-12">Codex ★</span>
          </span>
          <div className="-skew-x-6 border-2 border-white bg-black/90 px-5 py-4 shadow-[5px_5px_0_#c5a059]">
            <p className="min-h-[3.2rem] skew-x-6 font-ui text-lg font-semibold leading-snug text-white sm:text-xl">
              <Blurb text={NAV_ITEMS[sel].blurb} />
            </p>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={entered ? { opacity: 1, y: 0 } : { opacity: 0, y: 20 }}
          transition={{ duration: 0.5, delay: 0.9 }}
          className="mt-8"
        >
          <a
            href="https://www.roblox.com/communities/252652943/Beyond-Bizarre-Official#!/about"
            target="_blank"
            rel="noopener noreferrer"
            className="p5-slant inline-block bg-white px-12 py-3 font-p5 text-2xl italic uppercase tracking-wide text-black transition-colors hover:bg-[#c5a059] hover:text-black"
          >
            Enter Game
          </a>
        </motion.div>
      </div>

      {/* Menu items (right) */}
      <div className="relative z-20 mt-10 flex flex-col gap-3 md:absolute md:right-[5%] md:top-1/2 md:mt-0 md:w-[min(34rem,46vw)] md:-translate-y-1/2 md:-rotate-[5deg]">
        {NAV_ITEMS.map((item, i) => {
          const on = i === sel;
          return (
            <motion.button
              key={item.id}
              initial={{ opacity: 0, x: 120 }}
              animate={entered ? { opacity: 1, x: 0 } : { opacity: 0, x: 120 }}
              transition={{ duration: 0.45, delay: 0.3 + i * 0.07, ease: 'easeOut' }}
              onMouseEnter={() => {
                setSel(i);
                prefetch(item.id); // warm that page's code while you decide
              }}
              onFocus={() => setSel(i)}
              onClick={() => setActiveTab(item.id)}
              style={{ marginLeft: i * 18 }}
              className={`p5-slant relative px-8 py-3 text-left transition-[transform,background-color,color] duration-150 ${
                on ? '-translate-x-3 scale-105 bg-white text-black' : 'bg-[#0d0f13]/95 text-white'
              }`}
            >
              <span className="block font-p5 text-3xl italic uppercase tracking-wide sm:text-4xl">{item.label}</span>
              <span className="block font-ui text-sm font-semibold tracking-widest text-[#c5a059]">{item.sub}</span>
              {on && <i aria-hidden className="bb-grad absolute inset-x-0 bottom-0 h-1" />}
            </motion.button>
          );
        })}
        <p className="mt-1 font-ui text-sm font-semibold tracking-widest text-[#c5a059] md:rotate-[5deg]">
          ▲ ▼ to choose · Enter to open
        </p>
      </div>

      {/* Ticker */}
      <div className="absolute inset-x-0 bottom-0 z-30 overflow-hidden border-t-2 border-[#c5a059] bg-black py-2">
        <div className="p5-marquee flex w-max whitespace-nowrap font-p5 text-xl uppercase tracking-wider text-white">
          {tickerRow}
          {tickerRow}
        </div>
      </div>
    </section>
  );
});

export default function Home() {
  useClickSfx();
  const [entered, setEntered] = useState(false);
  const [activeTab, setActiveTabState] = useState('homepage');
  const [wipe, setWipe] = useState<WipePhase>('idle');
  const [fx, setFxState] = useState(true);

  const fxRef = useRef(true);
  const tabRef = useRef('homepage');
  const busyRef = useRef(false);

  useEffect(() => { tabRef.current = activeTab; }, [activeTab]);

  // FX preference (also drives the .fx-off class used by globals.css)
  useEffect(() => {
    try {
      if (localStorage.getItem('bb_fx') === '0') setFxState(false);
    } catch {}
  }, []);
  useEffect(() => {
    fxRef.current = fx;
    document.documentElement.classList.toggle('fx-off', !fx);
    try { localStorage.setItem('bb_fx', fx ? '1' : '0'); } catch {}
  }, [fx]);

  // Swap tab + keep the URL in sync
  const commit = useCallback((tab: string, updateUrl: boolean) => {
    setActiveTabState(tab);
    tabRef.current = tab;
    if (updateUrl) {
      const newUrl = tab === 'homepage' ? window.location.pathname : `?tab=${tab}`;
      window.history.pushState({ tab }, '', newUrl);
    }
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  // Tab change with the star wipe. The star now STAYS UP until the new page's
  // code, data and on-screen images have loaded (see app/lib/assetGate.ts).
  const setActiveTab = useCallback(
    (tab: string, updateUrl = true) => {
      if (tab === tabRef.current) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (busyRef.current) return;
      if (!fxRef.current) {
        commit(tab, updateUrl);
        return;
      }
      busyRef.current = true;
      setWipe('cover');
      const covered = new Promise<void>((r) => setTimeout(r, 300));
      const code = (loaders[tab]?.() ?? Promise.resolve()).catch(() => {});
      Promise.all([covered, code]).then(() => {
        startTransition(() => commit(tab, updateUrl));
        setWipe('hold');
        waitForPageReady({ min: 250, max: 9000 }).then(() => {
          setWipe('out');
          setTimeout(() => {
            setWipe('idle');
            busyRef.current = false;
          }, 460);
        });
      });
    },
    [commit]
  );

  // Initial ?tab= and back/forward buttons
  useEffect(() => {
    const tabParam = new URLSearchParams(window.location.search).get('tab');
    if (tabParam) setActiveTabState(tabParam);

    const onPop = (event: PopStateEvent) => {
      if (event.state && event.state.tab) {
        setActiveTabState(event.state.tab);
      } else {
        setActiveTabState(new URLSearchParams(window.location.search).get('tab') || 'homepage');
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // navigate-tab events from SearchModal
  useEffect(() => {
    const onNav = (e: CustomEvent<{ tab: string }>) => {
      if (e.detail && e.detail.tab) setActiveTab(e.detail.tab);
    };
    window.addEventListener('navigate-tab', onNav as EventListener);
    return () => window.removeEventListener('navigate-tab', onNav as EventListener);
  }, [setActiveTab]);

  const onEnter = useCallback(() => setEntered(true), []);

  return (
    <main className="relative min-h-screen bg-[#040404] text-white">
      <ScrollProgress />
      <SiteEditor />
      <StarWipe phase={wipe} />

      {!entered && <LoadingScreen onEnter={onEnter} />}

      <HeaderM setActiveTab={setActiveTab} activeTab={activeTab} playMusic={entered} fx={fx} setFx={setFxState} />

      {activeTab !== 'homepage' && <div className="p5-stars pointer-events-none fixed inset-0 z-0 opacity-70" />}

      <div className="relative z-10 h-full w-full">
        {activeTab === 'homepage' && <MangaBackdrop />}
        {activeTab === 'homepage' && (
          <>
            <HomeHero entered={entered} setActiveTab={setActiveTab} />
            <AboutM setActiveTab={setActiveTab} />
          </>
        )}

        {activeTab === 'combat' && <Combat />}
        {activeTab === 'abilities' && <Abilities />}
        {activeTab === 'background' && <Background />}
        {activeTab === 'news' && <ComingSoon title="News & Updates" />}
        {activeTab === 'developers' && <ComingSoon title="Developers" />}
      </div>
    </main>
  );
}