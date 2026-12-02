'use client';

import { useRef } from 'react';
import { motion, useScroll, useSpring, useTransform } from 'framer-motion';
import { MangaPanel } from '@/app/components/MangaFX';

interface AboutProps {
  setActiveTab: (tab: string) => void;
}

interface FeatureRowProps {
  imageSrc: string;
  imageAlt: string;
  badge: string;
  title: string;
  description: string;
  buttonText?: string;
  onButtonClick?: () => void;
  reverse?: boolean;
}

// INDIVIDUAL PARALLAX ROW COMPONENT (Ensures isolated scroll calculation per row)
function ParallaxRow({
  imageSrc,
  imageAlt,
  badge,
  title,
  description,
  buttonText,
  onButtonClick,
  reverse = false,
}: FeatureRowProps) {
  const rowRef = useRef<HTMLDivElement>(null);

  // Dedicated scroll tracking per row
  const { scrollYProgress: raw } = useScroll({
    target: rowRef,
    offset: ['start end', 'end start'],
  });
  // A light spring irons out wheel/trackpad steps, so the parallax glides instead of stepping
  const scrollYProgress = useSpring(raw, { stiffness: 140, damping: 30, mass: 0.25, restDelta: 0.0005 });

  // Smaller travel, and NO scale animation on the image (re-scaling a filtered, clipped
  // panel every frame is what made this section stutter). Translate-only stays on the GPU.
  const textY = useTransform(scrollYProgress, [0, 1], [48, -48]);
  const imageY = useTransform(scrollYProgress, [0, 1], [-18, 18]);

  return (
    <div ref={rowRef} className="grid grid-cols-1 md:grid-cols-12 gap-8 items-center py-6">
      {/* IMAGE CONTAINER */}
      <motion.div
        style={{ y: imageY }}
        className={`md:col-span-6 will-change-transform ${reverse ? 'order-1 md:order-2' : ''}`}
      >
        <MangaPanel shape={reverse ? 'b' : 'a'} speed accent="#c5a059">
          <div className="group relative aspect-video overflow-hidden bg-[#040404]">
            <img
              src={imageSrc}
              alt={imageAlt}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover grayscale-[40%] transition-[transform,filter] duration-700 group-hover:scale-105 group-hover:grayscale-0"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
          </div>
        </MangaPanel>
      </motion.div>

      {/* TEXT CONTAINER */}
      <motion.div
        style={{ y: textY }}
        className={`md:col-span-6 space-y-4 p-4 z-10 will-change-transform ${
          reverse ? 'order-2 md:order-1' : ''
        }`}
      >
        <span className={`inline-block -skew-x-12 text-xs font-bold px-3 py-1 uppercase tracking-wider font-['Cormorant_Upright',serif] ${reverse ? 'bb-grad text-white' : 'bg-[#c5a059] text-black'}`}>
          {badge}
        </span>
        <h3 className="font-p5 text-3xl uppercase tracking-wide text-[#e6c278] leading-tight sm:text-4xl">
          {title}
        </h3>
        <p className="text-[#bcbcbc] font-['Zen_Old_Mincho',serif] text-base md:text-lg leading-relaxed">
          {description}
        </p>
        {buttonText && onButtonClick && (
          <div className="pt-2">
            <button
              onClick={onButtonClick}
              className="border border-[#444444] bg-[#0a0a0a] px-8 py-3 font-mono text-xs uppercase tracking-widest text-[#e6c278] transition-all hover:border-[#c5a059] hover:bg-[#c5a059] hover:text-black shadow-lg"
            >
              {buttonText}
            </button>
          </div>
        )}
      </motion.div>
    </div>
  );
}

export default function About({ setActiveTab }: AboutProps) {
  return (
    <section className="relative z-10 max-w-7xl mx-auto px-6 py-16 bg-transparent text-[#e0ded8]">
      {/* SECTION HEADER */}
      <div className="relative mb-10 text-center md:text-left border-b border-[#2a2a2a] pb-6">
        <span aria-hidden className="bb-grad absolute -bottom-px left-1/2 h-[3px] w-24 -translate-x-1/2 md:left-0 md:translate-x-0" />
        <p className="text-xs uppercase tracking-[0.4em] text-[#c5a059] font-mono mb-2">
          The Adventure Begins
        </p>
        <h2 className="bb-title font-p5 text-6xl uppercase tracking-wide text-white sm:text-7xl">
          Beyond Bizarre
        </h2>
      </div>

      {/* GAME METADATA BAR */}
      <div className="mb-16"><MangaPanel shape="e" bodyClassName="py-4 px-8 flex flex-wrap justify-between items-center gap-6 text-xs tracking-widest uppercase font-mono">
        <div>
          <span className="text-[#9a9a9a] block text-[14px] font-['Cormorant_Upright',serif] text-base mb-1">Genre</span>
          <motion.span 
            initial={{ clipPath: 'inset(0 100% 0 0)' }}
            whileInView={{ clipPath: 'inset(0 0 0 0)' }}
            viewport={{ once: true, margin: "-50px" }}
            transition={{ duration: 1.5, ease: 'linear', delay: 0.2 }}
            className="text-[#e6c278] font-semibold inline-block whitespace-nowrap"
          >
            Action / Open World
          </motion.span>
        </div>
        
        <div>
          <span className="text-[#9a9a9a] block text-[14px] font-['Cormorant_Upright',serif] text-base mb-1">Developer</span>
          <motion.span 
            initial={{ clipPath: 'inset(0 100% 0 0)' }}
            whileInView={{ clipPath: 'inset(0 0 0 0)' }}
            viewport={{ once: true, margin: "-50px" }}
            transition={{ duration: 1.5, ease: 'linear', delay: 0.7 }}
            className="text-[#e6e6e6] font-semibold inline-block whitespace-nowrap"
          >
            Phase Zer0 Interactive
          </motion.span>
        </div>
        
        <div>
          <span className="text-[#9a9a9a] block text-[14px] font-['Cormorant_Upright',serif] text-base mb-1">Platform</span>
          <motion.span 
            initial={{ clipPath: 'inset(0 100% 0 0)' }}
            whileInView={{ clipPath: 'inset(0 0 0 0)' }}
            viewport={{ once: true, margin: "-50px" }}
            transition={{ duration: 1.5, ease: 'linear', delay: 1.2 }}
            className="text-[#e6c278] font-semibold inline-block whitespace-nowrap"
          >
            Roblox / PC & Console
          </motion.span>
        </div>
        
        <div>
          <span className="text-[#9a9a9a] block text-[14px] font-['Cormorant_Upright',serif] text-base mb-1">Status</span>
          <motion.span 
            initial={{ clipPath: 'inset(0 100% 0 0)' }}
            whileInView={{ clipPath: 'inset(0 0 0 0)' }}
            viewport={{ once: true, margin: "-50px" }}
            transition={{ duration: 1.5, ease: 'linear', delay: 1.7 }}
            className="text-[#ff0000] font-semibold inline-block whitespace-nowrap"
          >
            In Development
          </motion.span>
        </div>
      </MangaPanel></div>

      {/* FEATURE ROWS */}
      <div className="space-y-16 overflow-hidden">
        <ParallaxRow
          imageSrc="/about2.jpg"
          imageAlt="Beyond Bizarre World"
          badge="Overview"
          title="Welcome to a game where the limits of what you can do is your imagination and WILL!"
          description="Beyond Bizarre is a massive JoJo-inspired adventure built for Roblox. Explore a living world, discover and fight with powerful Stands, master an expressive combat system, and carve your own path through a bizarre story!"
        />

        <ParallaxRow
          reverse
          imageSrc="/about2.jpg"
          imageAlt="Beyond Bizarre Combat"
          badge="Freedom & Combat"
          title="Master the flow of battle with precision, movement, and soul manifestation."
          description="Every strike carries weight. Combine universal light strings, dynamic heavy movement options, and powerful Stand summons to outplay your opponents in deep, skill-driven encounters."
          buttonText="Discover More"
          onButtonClick={() => setActiveTab('combat')}
        />

        <ParallaxRow
          imageSrc="/about2.jpg"
          imageAlt="Beyond Bizarre World"
          badge="Overview"
          title="Welcome to a game where the limits of what you can do is your imagination and WILL!"
          description="Beyond Bizarre is a massive JoJo-inspired adventure built for Roblox. Explore a living world, discover and fight with powerful Stands, master an expressive combat system, and carve your own path through a bizarre story!"
          buttonText="Discover More"
          onButtonClick={() => setActiveTab('combat')}
        />

        <ParallaxRow
          reverse
          imageSrc="/about2.jpg"
          imageAlt="Beyond Bizarre Combat"
          badge="Freedom & Combat"
          title="Master the flow of battle with precision, movement, and soul manifestation."
          description="Every strike carries weight. Combine universal light strings, dynamic heavy movement options, and powerful Stand summons to outplay your opponents in deep, skill-driven encounters."
          buttonText="Discover More"
          onButtonClick={() => setActiveTab('background')}
        />
      </div>
    </section>
  );
}