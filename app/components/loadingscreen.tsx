// app/components/loadingscreen.tsx
'use client';

import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

const STAR = 'polygon(50% 0%,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%)';

const MIN_MS = 900; // never flash past
const MAX_MS = 6000; // never trap anyone

// Loads the things the menu actually needs (fonts + the background video's first frames)
// so the intro ends when the site is ready, not after a fixed 2 seconds.
function whenReady(): Promise<void> {
  const fonts = (document as any).fonts?.ready ?? Promise.resolve();
  const video = new Promise<void>((resolve) => {
    const v = document.createElement('video');
    v.preload = 'auto';
    v.muted = true;
    v.oncanplay = () => resolve();
    v.onerror = () => resolve();
    v.src = '/stardust-crusaders.mp4';
  });
  return Promise.all([fonts, video]).then(() => undefined);
}

export default function LoadingScreen({ onEnter }: { onEnter: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  const numRef = useRef<HTMLSpanElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const onEnterRef = useRef(onEnter);
  onEnterRef.current = onEnter;

  useEffect(() => {
    let raf = 0;
    let ready = false;
    let shown = 0;
    let finished = false;
    const t0 = performance.now();

    whenReady().then(() => (ready = true));

    const paint = (p: number) => {
      if (barRef.current) barRef.current.style.width = `${p}%`;
      if (numRef.current) numRef.current.textContent = `${Math.round(p)}%`;
    };

    const tick = (now: number) => {
      const t = now - t0;
      const canFinish = (ready && t >= MIN_MS) || t >= MAX_MS;
      // creep toward 90% while loading, then run to 100% once everything is in
      const target = canFinish ? 100 : Math.min(90, (t / MIN_MS) * 70 + (ready ? 20 : 0));
      shown += (target - shown) * (canFinish ? 0.28 : 0.12);
      if (canFinish && shown > 99.5) shown = 100;
      paint(shown);

      if (shown >= 100 && !finished) {
        finished = true;
        if (labelRef.current) labelRef.current.textContent = 'Ready';
        setTimeout(() => {
          setLeaving(true);
          window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
          setTimeout(() => onEnterRef.current(), 450);
        }, 220);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <AnimatePresence>
      {!leaving && (
        <motion.div
          exit={{ opacity: 0, scale: 1.06 }}
          transition={{ duration: 0.45, ease: 'easeIn' }}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden bg-black px-4 text-white"
        >
          <div className="p5-stars absolute inset-0 opacity-60" />

          <div className="relative z-10 flex flex-col items-center">
            <div
              className="bb-wipe-star mb-8 h-40 w-40 bg-[#c5a059] drop-shadow-[0_0_30px_rgba(197,160,89,0.6)] sm:h-52 sm:w-52"
              style={{ clipPath: STAR }}
            />

            <motion.p
              initial={{ opacity: 0, x: -30 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.5, delay: 0.1 }}
              className="font-p5 -skew-x-12 text-5xl uppercase tracking-wide text-white [text-shadow:4px_4px_0_#c5a059] sm:text-7xl"
            >
              Now Loading
            </motion.p>

            <div className="mt-8 w-[min(28rem,80vw)]">
              <div className="mb-2 flex items-end justify-between font-ui text-sm font-semibold tracking-widest text-[#c5a059]">
                <span ref={labelRef}>Beyond Bizarre</span>
                <span ref={numRef} className="font-p5 text-2xl text-white">0%</span>
              </div>
              <div className="p5-slant h-4 w-full bg-white/10">
                <div ref={barRef} className="bb-grad p5-slant h-full w-0" />
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}