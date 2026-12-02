'use client';

import { motion } from 'framer-motion';

const STAR = 'polygon(50% 0%,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%)';

export type WipePhase = 'idle' | 'cover' | 'hold' | 'out';

// Full-screen black cover with a spinning star.
//   cover : fades in            (the parent swaps the page once it is opaque)
//   hold  : stays up while the new page's images / data load
//   out   : clears
// If the wait runs long, a small "Loading" label and bar fade in under the star.
export default function StarWipe({ phase }: { phase: WipePhase }) {
  if (phase === 'idle') return null;
  const out = phase === 'out';
  return (
    <motion.div
      key="wipe"
      className="pointer-events-none fixed inset-0 z-[150] flex flex-col items-center justify-center gap-6 overflow-hidden bg-black"
      initial={{ opacity: 0 }}
      animate={{ opacity: out ? 0 : 1 }}
      transition={{ duration: out ? 0.45 : 0.28, ease: 'easeOut' }}
    >
      <motion.div
        initial={{ scale: 0.4, opacity: 0 }}
        animate={out ? { scale: 2.2, opacity: 0 } : { scale: 1, opacity: 1 }}
        transition={{ duration: out ? 0.45 : 0.32, ease: 'easeOut' }}
      >
        <div
          className="bb-wipe-star h-[min(34vmin,260px)] w-[min(34vmin,260px)] bg-[#c5a059] drop-shadow-[0_0_30px_rgba(197,160,89,0.5)]"
          style={{ clipPath: STAR }}
        />
      </motion.div>

      {!out && (
        <div className="bb-wipe-label flex flex-col items-center gap-2">
          <span className="font-p5 -skew-x-12 text-2xl uppercase tracking-wide text-white [text-shadow:3px_3px_0_#c5a059]">Loading</span>
          <div className="bb-wipe-bar h-1 w-40 overflow-hidden bg-white/10">
            <i />
          </div>
        </div>
      )}
    </motion.div>
  );
}