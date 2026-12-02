'use client';

import { useState, useEffect } from 'react';
import MusicPlayer from '@/app/components/MusicPlayer';
import dynamic from 'next/dynamic';

const SearchModal = dynamic(() => import('./SearchModal'), { ssr: false });
import { useSfxEnabled } from '@/app/components/MangaFX';
import { TAB_LABELS } from './nav';

interface HeaderProps {
  setActiveTab: (tab: string) => void;
  activeTab: string;
  playMusic: boolean;
  fx?: boolean;
  setFx?: (on: boolean) => void;
}

function Pill({ children, onClick, on }: { children: React.ReactNode; onClick: () => void; on?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={`bb-pill -skew-x-12 border-2 border-white px-3 py-1 font-p5 text-sm uppercase tracking-wider transition-colors sm:px-4 ${
        on ? 'bb-pill-on' : 'bb-pill-off'
      }`}
    >
      <span className="block skew-x-12">{children}</span>
    </button>
  );
}

export default function Header({ setActiveTab, activeTab, playMusic, fx = true, setFx }: HeaderProps) {
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchLoaded, setSearchLoaded] = useState(false); // mount the (big) search chunk on first open only
  const [sfxOn, setSfxOn] = useSfxEnabled();

  // Ctrl/Cmd + K opens search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setSearchLoaded(true);
        setIsSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onHome = activeTab === 'homepage';

  return (
    <>
      <header className="pointer-events-none fixed inset-x-0 top-0 z-50">
        <div aria-hidden className="bb-grad absolute inset-x-0 top-0 h-[2px]" />
        <div className="flex items-start justify-between gap-3 bg-gradient-to-b from-black/85 via-black/40 to-transparent px-3 pb-8 pt-3 sm:px-6">
          {/* Left: logo on the menu, Menu button + page name elsewhere */}
          <div className="pointer-events-auto flex items-center gap-3">
            {onHome ? (
              <a
                href="https://www.roblox.com/communities/35035550/PHASE-ZER0-Interactive"
                target="_blank"
                rel="noopener noreferrer"
              >
                <img src="/logo.png" alt="Beyond Bizarre Logo" className="h-11 w-auto object-contain transition-opacity hover:opacity-80" />
              </a>
            ) : (
              <>
                <button
                  onClick={() => setActiveTab('homepage')}
                  className="p5-slant bg-[#c5a059] px-6 py-1.5 font-p5 text-lg italic uppercase tracking-wide text-black shadow-[3px_3px_0_#000] transition-colors hover:bg-white hover:text-black"
                >
                  ◂ Menu
                </button>
                <span className="hidden font-p5 text-xl uppercase tracking-wide text-white sm:block">
                  {TAB_LABELS[activeTab] ?? ''}
                </span>
              </>
            )}
          </div>

          {/* Right: Jump / Music / FX / Play */}
          <div className="pointer-events-auto flex items-center gap-2">
            <Pill onClick={() => { setSearchLoaded(true); setIsSearchOpen(true); }}>⌕ Jump</Pill>
            <div className="-mx-1 scale-[0.7]">
              <MusicPlayer play={playMusic} />
            </div>
            <Pill on={sfxOn} onClick={() => setSfxOn(!sfxOn)}>SFX {sfxOn ? 'On' : 'Off'}</Pill>
            {setFx && <Pill on={fx} onClick={() => setFx(!fx)}>FX {fx ? 'On' : 'Off'}</Pill>}
            <a
              href="https://www.roblox.com/communities/252652943/Beyond-Bizarre-Official#!/about"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden -skew-x-12 border-2 border-white bg-white px-4 py-1 font-p5 text-sm uppercase tracking-wider text-black transition-colors hover:bg-[#c5a059] hover:text-black sm:block"
            >
              <span className="block skew-x-12">Play Now</span>
            </a>
          </div>
        </div>
      </header>

      {searchLoaded && <SearchModal isOpen={isSearchOpen} onClose={() => setIsSearchOpen(false)} />}
    </>
  );
}