// app/components/MusicPlayer.tsx
'use client';

import { useState, useEffect, useRef } from 'react';

interface MusicPlayerProps {
  play: boolean;
}

// ---------------------------------------------------------------------------
// PLAYLIST: up to 6 songs. Put the files in public/audio/ and set the title + path.
// Slots still set to 'ADD SONG HERE' are ignored. One song = loops, 2+ = rotates.
// ---------------------------------------------------------------------------
const PLAYLIST: { title: string; src: string }[] = [
  { title: 'Hits Theme [DB:FighterZ]', src: '/audio/theme.mp3' },
  { title: 'Sukuna Awakening [JJK]', src: '/audio/Awakening.mp3' },
  { title: 'Domain Expansion [JJK]', src: '/audio/Domain.mp3' },
  { title: 'Feilds of Freight [JJBA P2]', src: '/audio/Feilds.mp3' },
  { title: 'Gwinn Steel Ball Run Cover', src: '/audio/Gwinn.mp3' },
  { title: 'Tour Madrid Drive [MK8Deluxe]', src: '/audio/Mario.mp3' },
];
const TRACKS = PLAYLIST.filter((t) => /^(\/|https?:)/i.test(t.src)).slice(0, 6);

const VOL_KEY = 'bb_music_vol';

export default function MusicPlayer({ play }: MusicPlayerProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [idx, setIdx] = useState(0);
  const [open, setOpen] = useState(false);
  const [vol, setVol] = useState(0.7);

  // Audio & Web Audio API Refs
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const requestRef = useRef<number | null>(null);
  const discContainerRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const peaksRef = useRef<number[]>([]); // falling cap on top of each equalizer bar
  const phaseRef = useRef(0); // drives the blue <-> magenta colour drift
  const levelRef = useRef(0); // smoothed beat level (fast attack, slow release)
  const idxRef = useRef(0);
  const goToRef = useRef<(i: number) => void>(() => {});

  // Initialize the audio element
  useEffect(() => {
    const audio = new Audio(TRACKS[0]?.src);
    audio.loop = TRACKS.length < 2; // a single song loops; a playlist moves on when a song ends
    audio.crossOrigin = 'anonymous'; // Required for Web Audio API to process the track
    audio.addEventListener('ended', () => goToRef.current(idxRef.current + 1));
    try {
      const saved = parseFloat(localStorage.getItem(VOL_KEY) ?? '');
      if (!isNaN(saved)) {
        audio.volume = Math.min(1, Math.max(0, saved));
        setVol(audio.volume);
      }
    } catch {}
    audioRef.current = audio;

    return () => {
      audio.pause();
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
      if (audioCtxRef.current) audioCtxRef.current.close();
    };
  }, []);

  // Keep the element's volume in sync with the slider
  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = vol;
  }, [vol]);

  // Close the dropdown on outside click / Escape
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // Set up the Web Audio API to analyze the beat
  const initWebAudio = () => {
    if (!audioCtxRef.current && audioRef.current) {
      const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
      audioCtxRef.current = new AudioContext();

      analyserRef.current = audioCtxRef.current.createAnalyser();
      analyserRef.current.fftSize = 256; // Good resolution for beat detection

      sourceRef.current = audioCtxRef.current.createMediaElementSource(audioRef.current);
      sourceRef.current.connect(analyserRef.current);
      analyserRef.current.connect(audioCtxRef.current.destination);
    }

    // Resume context if browser suspended it
    if (audioCtxRef.current?.state === 'suspended') {
      audioCtxRef.current.resume();
    }
  };

  // The animation loop that runs every frame to read the music's frequencies
  const animatePulse = () => {
    if (!analyserRef.current || !discContainerRef.current) return;

    const dataArray = new Uint8Array(analyserRef.current.frequencyBinCount);
    analyserRef.current.getByteFrequencyData(dataArray);

    // Average of the lowest bins (bass / kick)
    let sum = 0;
    const bassRange = 10;
    for (let i = 0; i < bassRange; i++) sum += dataArray[i];
    const average = sum / bassRange;

    // Cubing the level makes quiet parts calm and beat hits POP.
    // Fast attack + slow release = it slams on the beat, then fades back.
    const raw = Math.pow(average / 255, 3);
    levelRef.current = raw > levelRef.current ? raw : levelRef.current * 0.86 + raw * 0.14;
    const n = Math.min(1, levelRef.current * 1.5);

    // Disc: big scale kick + glow with spread
    discContainerRef.current.style.transform = `scale(${1 + n * 0.5})`;
    discContainerRef.current.style.boxShadow = `0 0 ${10 + n * 60}px ${n * 14}px rgba(197, 160, 89, ${0.3 + n * 0.7})`;

    // Dropdown border glows with the beat too
    if (panelRef.current) {
      panelRef.current.style.boxShadow = `4px 4px 0 #000, 0 0 ${n * 40}px rgba(197, 160, 89, ${n * 0.55})`;
    }

    // Background equalizer: bars rising from the bottom of the dropdown
    const cv = canvasRef.current;
    if (cv) {
      const dpr = window.devicePixelRatio || 1;
      const w = cv.clientWidth;
      const h = cv.clientHeight;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
      }
      const ctx = cv.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        const bars = 32;
        const gap = 2;
        const bw = (w - gap * (bars - 1)) / bars;

        // ONE shared gradient across every bar. Its colours drift between blue (220) and
        // magenta (300), and the drift speeds up on the beat.
        phaseRef.current += 0.012 + n * 0.04;
        const hue = (k: number) => 260 + 40 * Math.sin(phaseRef.current + k);
        const shared = ctx.createLinearGradient(0, 0, w, 0);
        shared.addColorStop(0, `hsl(${hue(0)}, 95%, 60%)`);
        shared.addColorStop(0.5, `hsl(${hue(1.7)}, 95%, 62%)`);
        shared.addColorStop(1, `hsl(${hue(3.4)}, 95%, 60%)`);

        // 1) bars, all filled with the same gradient
        ctx.fillStyle = shared;
        const bhs: number[] = [];
        for (let i = 0; i < bars; i++) {
          const bin = Math.floor(Math.pow(i / bars, 1.4) * 90); // favour lows + mids, where the music lives
          const v = Math.pow(dataArray[bin] / 255, 1.2);
          const bh = Math.max(3, v * h);
          bhs.push(bh);
          ctx.fillRect(i * (bw + gap), h - bh, bw, bh);
        }

        // 2) fade the bars out toward the top (this is the transparency)
        ctx.globalCompositeOperation = 'destination-in';
        const fade = ctx.createLinearGradient(0, h, 0, 0);
        fade.addColorStop(0, `rgba(0, 0, 0, ${0.5 + n * 0.25})`);
        fade.addColorStop(1, `rgba(0, 0, 0, ${0.08 + n * 0.14})`);
        ctx.fillStyle = fade;
        ctx.fillRect(0, 0, w, h);
        ctx.globalCompositeOperation = 'source-over';

        // 3) peak caps: snap up with the bar, then drift down slowly
        ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
        const pk = peaksRef.current;
        for (let i = 0; i < bars; i++) {
          pk[i] = bhs[i] >= (pk[i] ?? 0) ? bhs[i] : pk[i] - h * 0.006;
          ctx.fillRect(i * (bw + gap), h - pk[i] - 3, bw, 2);
        }
      }
    }

    requestRef.current = requestAnimationFrame(animatePulse);
  };

  // Start or stop the animation loop based on play state
  useEffect(() => {
    if (isPlaying) {
      requestRef.current = requestAnimationFrame(animatePulse);
    } else {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
      // Reset visuals when stopped
      levelRef.current = 0;
      peaksRef.current = [];
      if (discContainerRef.current) {
        discContainerRef.current.style.transform = 'scale(1)';
        discContainerRef.current.style.boxShadow = 'none';
      }
      if (panelRef.current) panelRef.current.style.boxShadow = '';
      const cv = canvasRef.current;
      cv?.getContext('2d')?.clearRect(0, 0, cv.width, cv.height);
    }
    return () => {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    };
  }, [isPlaying]);

  // Auto-play when the user clicks "Enter Game"
  useEffect(() => {
    if (play && audioRef.current) {
      initWebAudio();
      audioRef.current
        .play()
        .then(() => {
          setIsPlaying(true);
        })
        .catch((err) => {
          console.log('Autoplay blocked by browser:', err);
        });
    }
  }, [play]);

  // Jump to a song (wraps around) and play it
  const goTo = (i: number) => {
    const a = audioRef.current;
    if (!a || !TRACKS.length) return;
    const n = ((i % TRACKS.length) + TRACKS.length) % TRACKS.length;
    if (n !== idxRef.current) {
      idxRef.current = n;
      setIdx(n);
      a.src = TRACKS[n].src;
    }
    initWebAudio();
    a.play()
      .then(() => setIsPlaying(true))
      .catch((err) => console.log('Play failed:', err));
  };
  goToRef.current = goTo;

  const toggleMusic = () => {
    if (!audioRef.current) return;

    initWebAudio();

    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      audioRef.current
        .play()
        .then(() => {
          setIsPlaying(true);
        })
        .catch((err) => {
          console.log('Play failed:', err);
        });
    }
  };

  const onVolume = (v: number) => {
    setVol(v);
    try {
      localStorage.setItem(VOL_KEY, String(v));
    } catch {}
  };

  const title = TRACKS[idx]?.title ?? '';

  return (
    <div ref={wrapRef} className="relative flex items-center">
      <button
        onClick={toggleMusic}
        className="relative flex items-center justify-center p-1.5 focus:outline-none group"
        title={isPlaying ? 'Audio: On' : 'Audio: Off'}
      >
        {/* Dynamic Beat Container */}
        <div
          ref={discContainerRef}
          className="relative flex items-center justify-center rounded-full"
        >
          {isPlaying ? (
            // Active state: Spinning Vinyl
            <div className="w-14 h-14 rounded-full bg-zinc-900 flex items-center justify-center border-2 border-[#c5a059] shadow-[inset_0_2px_4px_rgba(0,0,0,0.8)] animate-[spin_6s_linear_infinite]">
              {/* Vinyl Grooves */}
              <div className="w-10 h-10 rounded-full border border-zinc-700 flex items-center justify-center bg-gradient-to-r from-zinc-800 via-zinc-600 to-zinc-800">
                {/* Record Label */}
                <div className="w-5 h-5 rounded-full bg-[#c5a059] flex items-center justify-center border border-black/30">
                  {/* Spindle hole */}
                  <div className="w-1.5 h-1.5 rounded-full bg-black" />
                </div>
              </div>
            </div>
          ) : (
            // Off state: Stopped Vinyl Disc with red line
            <div className="w-14 h-14 rounded-full bg-zinc-800 flex items-center justify-center border-2 border-zinc-500 shadow-inner relative overflow-hidden">
              {/* Vinyl Grooves */}
              <div className="w-10 h-10 rounded-full border border-zinc-600 flex items-center justify-center opacity-70 bg-gradient-to-r from-zinc-800 via-zinc-700 to-zinc-800">
                {/* Record Label */}
                <div className="w-5 h-5 rounded-full bg-zinc-600 flex items-center justify-center border border-zinc-700">
                  {/* Spindle hole */}
                  <div className="w-1.5 h-1.5 rounded-full bg-black" />
                </div>
              </div>
              {/* Red slash */}
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="w-full h-1 bg-red-600 rotate-45 absolute rounded-full shadow-sm" />
              </div>
            </div>
          )}
        </div>
      </button>

      {/* Song name (while playing) + dropdown toggle */}
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title="Playlist & volume"
        className="flex items-center gap-1 px-1 font-mono text-[11px] uppercase tracking-widest text-[#c5a059] transition-colors hover:text-white focus:outline-none"
      >
        {isPlaying && <span className="hidden max-w-[7rem] truncate lg:block">{title}</span>}
        <span className={`inline-block transition-transform ${open ? 'rotate-180' : ''}`}>▾</span>
      </button>

      {open && (
        <div
          ref={panelRef}
          className="absolute right-0 top-full z-50 mt-1 w-64 border-2 border-[#c5a059] bg-[#0a0a0a]/95 p-3 shadow-[4px_4px_0_#000] backdrop-blur"
          // the header shrinks this player to 70%, so scale the panel back up to a readable size
          style={{ transform: 'scale(1.43)', transformOrigin: 'top right' }}
        >
          {/* beat-synced equalizer behind everything */}
          <canvas ref={canvasRef} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />
          <div className="relative z-10">
          {/* panel title */}
          <h3 className="relative mb-3 border-b border-[#2a2a2a] pb-2 font-p5 text-2xl uppercase tracking-wide text-[#e6c278]">
            Music Player
            <span aria-hidden className="bb-grad absolute -bottom-px left-0 h-[3px] w-16" />
          </h3>

          {/* now playing */}
          <p className="font-mono text-[9px] uppercase tracking-[0.3em] text-[#9a9a9a]">
            {isPlaying ? 'Now playing' : 'Paused'}
          </p>
          <p className="mb-3 truncate font-mono text-sm uppercase tracking-wider text-white">{title}</p>

          {/* skip + volume */}
          <div className="flex items-end gap-3">
            <div>
              <p className="mb-1 font-mono text-[9px] uppercase tracking-[0.3em] text-[#9a9a9a]">Skip</p>
              <div className="flex gap-1.5">
                <button
                  onClick={() => goTo(idx - 1)}
                  aria-label="Previous song"
                  title="Previous song"
                  className="whitespace-nowrap border border-[#444] px-2 py-0.5 font-mono text-xs text-[#e6c278] transition-colors hover:border-[#c5a059] hover:bg-[#c5a059] hover:text-black"
                >
                  |◂
                </button>
                <button
                  onClick={() => goTo(idx + 1)}
                  aria-label="Next song"
                  title="Next song"
                  className="whitespace-nowrap border border-[#444] px-2 py-0.5 font-mono text-xs text-[#e6c278] transition-colors hover:border-[#c5a059] hover:bg-[#c5a059] hover:text-black"
                >
                  ▸|
                </button>
              </div>
            </div>
            <div className="min-w-0 flex-1">
              <p className="mb-1 flex justify-between font-mono text-[9px] uppercase tracking-[0.3em] text-[#9a9a9a]">
                <span>Volume</span>
                <span className="text-[#c5a059]">{Math.round(vol * 100)}%</span>
              </p>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={vol}
                onChange={(e) => onVolume(parseFloat(e.target.value))}
                aria-label="Volume"
                style={{ background: `linear-gradient(to right, hsl(220 95% 60%), hsl(300 95% 62%)) 0 0 / ${vol * 100}% 100% no-repeat, #2a2a2a` }}
                className="block h-1.5 w-full cursor-pointer appearance-none outline-none
                  [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:bg-[#e6c278] [&::-webkit-slider-thumb]:[clip-path:polygon(50%_0,100%_50%,50%_100%,0_50%)]
                  [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:rounded-none [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-[#e6c278] [&::-moz-range-thumb]:[clip-path:polygon(50%_0,100%_50%,50%_100%,0_50%)]"
              />
            </div>
          </div>

          {/* playlist */}
          <div className="mt-3 border-t border-[#2a2a2a] pt-2">
            <p className="mb-1 font-mono text-[9px] uppercase tracking-[0.3em] text-[#9a9a9a]">Playlist</p>
            <ul>
              {TRACKS.map((t, i) => (
                <li key={i}>
                  <button
                    onClick={() => goTo(i)}
                    className={`flex w-full items-center gap-2 px-1 py-1 text-left font-mono text-[11px] uppercase tracking-wider transition-colors ${
                      i === idx ? 'text-[#e6c278]' : 'text-[#9a9a9a] hover:text-white'
                    }`}
                  >
                    <span className="w-3 shrink-0">{i === idx && isPlaying ? '▶' : i + 1}</span>
                    <span className="truncate">{t.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          </div>
        </div>
      )}
    </div>
  );
}