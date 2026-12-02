"use client";

import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Sparkles,
  Wrench,
  Swords,
  ChevronLeft,
  Info,
  Lock,
  HelpCircle,
  PlayCircle,
  Check,
  X,
  Clock as ClockIcon,
  ExternalLink as ExternalLinkIcon
} from 'lucide-react';
import { readEditFlag, registerStandsToolbar } from '@/app/lib/editAuth';
import { SliceIn as FadeScaleIn, MangaBackdrop, MangaHeader, Tilt, SfxBurst, MangaPanel, StandStatWheel, gradeFor, FloatingPanels3D, MangaPageBackground, validArt } from './MangaFX';

// ============================================================================
// ANIMATION & SCROLL UTILITIES
// ============================================================================

function useVisibility(rootMargin = "0px") {
  const ref = useRef<HTMLDivElement>(null);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsVisible(entry.isIntersecting);
      },
      { threshold: 0, rootMargin }
    );
    if (ref.current) observer.observe(ref.current);
    return () => {
      if (ref.current) observer.disconnect();
    };
  }, [rootMargin]);

  return [ref as any, isVisible] as const;
}


const ScrollBackground: React.FC<{ activeOpacity?: string; className?: string }> = ({
  activeOpacity = "opacity-100",
  className = "",
}) => {
  const [ref, isVisible] = useVisibility("0px 0px");
  return (
    <div
      ref={ref}
      className={`absolute transition-opacity duration-1000 ease-in-out ${
        isVisible ? activeOpacity : "opacity-0"
      } ${className}`}
    />
  );
};

// ============================================================================
// VIDEO REFERENCES — your own files + links (YouTube / X / Google Drive / …)
// ============================================================================
//
// Every place that used to take a single `videoSrc` still does. On top of that
// you can now add `videos={[ ... ]}` (or `finisherVideos` on an ability move)
// to attach as many extra references as you like. When there's more than one
// reference, a tab switcher appears under the player.
//
//   videoSrc: "/videos/star-platinum/barrage.mp4",          // own file (unchanged)
//   videos: [
//     { src: "https://youtu.be/dQw4w9WgXcQ?t=83" },           // opens at 1:23
//     { src: "https://youtu.be/dQw4w9WgXcQ", start: "1:23", end: "1:40", label: "Frame data" },
//     { src: "https://x.com/user/status/1234567890" },         // X / Twitter post
//     { src: "https://drive.google.com/file/d/FILE_ID/view", start: "0:45" },
//   ]
//
// `src` may also be a link on its own `videoSrc` — it is detected automatically.
// `start` / `end` accept seconds (83), "1:23", "1:02:03" or "1m23s". If `start`
// is left out, a timestamp already in the link (?t=83, &t=1m23s, #t=83) is used.

interface VideoRef {
  src: string;
  label?: string;              // tab label (defaults to the host, e.g. "YouTube")
  start?: number | string;
  end?: number | string;
  posterSrc?: string;          // only used for direct video files
}

type MediaKind = 'file' | 'embed' | 'link' | 'image';

interface ResolvedMedia {
  kind: MediaKind;
  provider: string;            // "YouTube", "X", "Google Drive", "Clip", …
  start: number;               // seconds (0 = none)
  end?: number;
  seekable: boolean;           // can the embed be opened at `start` from the URL alone?
  fileUrl?: string;            // kind === 'file'
  openUrl?: (start: number) => string;
  buildEmbed?: (o: { start: number; end?: number; autoplay: boolean }) => string;
}

const VIDEO_PLACEHOLDER = "UNIQUE VIDEO HERE";

const cleanSrc = (s?: string | null): string | undefined => {
  const t = (s ?? '').trim();
  return !t || t === VIDEO_PLACEHOLDER ? undefined : t;
};

function parseTimeValue(v?: string | number | null): number {
  if (v === undefined || v === null || v === '') return 0;
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  const s = String(v).trim().toLowerCase();
  if (!s) return 0;
  if (s.includes(':')) {
    const nums = s.split(':').map(Number);
    if (nums.some((n) => !Number.isFinite(n))) return 0;
    return Math.floor(nums.reduce((acc, n) => acc * 60 + n, 0));
  }
  const m = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s?)?$/);
  if (m && (m[1] || m[2] || m[3])) {
    return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Math.floor(Number(m[3] || 0));
  }
  return 0;
}

function formatTime(total: number): string {
  const s = Math.max(0, Math.floor(total));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

// "#t=83" or "#t=83,95" (standard media fragment, also used by Vimeo as "#t=1m3s")
function fragmentTimes(hash?: string): [number, number] {
  const t = new URLSearchParams((hash || '').replace(/^#/, '')).get('t');
  if (!t) return [0, 0];
  const [a, b] = t.split(',');
  return [parseTimeValue(a), parseTimeValue(b)];
}

const hasTime = (v: unknown) => v !== undefined && v !== null && String(v).trim() !== '';

const KNOWN_HOSTS =
  /^(?:www\.|m\.|mobile\.)?(?:youtube\.com|youtu\.be|youtube-nocookie\.com|vimeo\.com|x\.com|twitter\.com|drive\.google\.com|streamable\.com|loom\.com|dropbox\.com)(?:[/?#]|$)/i;
const VIDEO_FILE_EXT = /\.(?:mp4|webm|ogv|ogg|mov|m4v)$/i;
const IMAGE_FILE_EXT = /\.(?:gif|png|jpe?g|webp|avif)$/i;

function resolveVideoRef(ref: VideoRef): ResolvedMedia {
  const raw = (ref.src || '').trim();
  const exStart = hasTime(ref.start) ? parseTimeValue(ref.start) : undefined;
  const exEnd = hasTime(ref.end) ? parseTimeValue(ref.end) : undefined;

  type Base = Pick<ResolvedMedia, 'kind' | 'provider' | 'seekable'> &
    Partial<Pick<ResolvedMedia, 'fileUrl' | 'openUrl' | 'buildEmbed'>>;
  const make = (base: Base, urlStart = 0, urlEnd = 0): ResolvedMedia => {
    const start = exStart ?? urlStart;
    const endVal = exEnd ?? urlEnd;
    return { ...base, start, end: endVal > start ? endVal : undefined };
  };

  // Pictures / GIFs: dropped files are stored as data: URLs, but normal image links and paths work too.
  if (/^data:image\//i.test(raw) || IMAGE_FILE_EXT.test(raw.split(/[?#]/)[0])) {
    return make({ kind: 'image', provider: 'Image', seekable: false, fileUrl: raw });
  }

  let url: URL | null = null;
  try {
    url = new URL(KNOWN_HOSTS.test(raw) ? `https://${raw}` : raw);
    if (!/^https?:$/.test(url.protocol)) url = null;
  } catch {
    url = null;
  }

  // Not an absolute web link -> one of your own files / paths.
  if (!url) {
    const [path, hash] = raw.split('#');
    const [a, b] = fragmentTimes(hash);
    return make({ kind: 'file', provider: 'Clip', seekable: true, fileUrl: path }, a, b);
  }

  const href = url.href;
  const host = url.hostname.replace(/^(?:www|m|mobile|music)\./i, '').toLowerCase();
  const parts = url.pathname.split('/').filter(Boolean);
  const q = (k: string) => url!.searchParams.get(k);
  const urlStart =
    parseTimeValue(q('t') ?? q('start') ?? q('time_continue')) || fragmentTimes(url.hash)[0];

  // ---- YouTube ----
  if (host === 'youtu.be' || host === 'youtube.com' || host === 'youtube-nocookie.com') {
    let id = '';
    if (host === 'youtu.be') id = parts[0] || '';
    else if (parts[0] === 'watch') id = q('v') || '';
    else if (['embed', 'shorts', 'live', 'v'].includes(parts[0])) id = parts[1] || '';
    id = id.replace(/[^\w-]/g, '');
    if (id) {
      return make(
        {
          kind: 'embed',
          provider: 'YouTube',
          seekable: true,
          openUrl: (s) => `https://www.youtube.com/watch?v=${id}${s ? `&t=${s}s` : ''}`,
          buildEmbed: ({ start, end, autoplay }) => {
            const p = new URLSearchParams({ rel: '0', playsinline: '1' });
            if (start) p.set('start', String(start));
            if (end) p.set('end', String(end));
            if (autoplay) p.set('autoplay', '1');
            return `https://www.youtube-nocookie.com/embed/${id}?${p.toString()}`;
          },
        },
        urlStart,
        parseTimeValue(q('end'))
      );
    }
  }

  // ---- Vimeo ----
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = parts.find((p) => /^\d+$/.test(p));
    if (id) {
      const next = parts[parts.indexOf(id) + 1];
      const priv = q('h') || (next && /^[a-z0-9]{8,}$/i.test(next) ? next : '');
      return make(
        {
          kind: 'embed',
          provider: 'Vimeo',
          seekable: true,
          openUrl: (s) => `https://vimeo.com/${id}${s ? `#t=${s}s` : ''}`,
          buildEmbed: ({ start, autoplay }) => {
            const p = new URLSearchParams();
            if (priv) p.set('h', priv);
            if (autoplay) p.set('autoplay', '1');
            const qs = p.toString();
            return `https://player.vimeo.com/video/${id}${qs ? `?${qs}` : ''}${start ? `#t=${start}s` : ''}`;
          },
        },
        urlStart
      );
    }
  }

  // ---- X / Twitter (posts with video). The embed can't be seeked from the URL. ----
  if (host === 'x.com' || host === 'twitter.com') {
    const id = url.pathname.match(/\/status(?:es)?\/(\d+)/)?.[1];
    if (id) {
      return make({
        kind: 'embed',
        provider: 'X',
        seekable: false,
        openUrl: () => href,
        buildEmbed: () =>
          `https://platform.twitter.com/embed/Tweet.html?id=${id}&theme=dark&dnt=true&hideThread=true`,
      });
    }
  }

  // ---- Google Drive (file must be shared as "Anyone with the link") ----
  if (host === 'drive.google.com') {
    const id = url.pathname.match(/\/file\/(?:u\/\d+\/)?d\/([\w-]+)/)?.[1] || q('id');
    if (id) {
      return make({
        kind: 'embed',
        provider: 'Google Drive',
        seekable: false,
        openUrl: () => `https://drive.google.com/file/d/${id}/view`,
        buildEmbed: () => `https://drive.google.com/file/d/${id}/preview`,
      });
    }
  }

  // ---- Streamable ----
  if (host === 'streamable.com' && (parts.length === 1 || parts[0] === 'e')) {
    const id = parts[parts.length - 1];
    return make({
      kind: 'embed',
      provider: 'Streamable',
      seekable: false,
      openUrl: () => href,
      buildEmbed: () => `https://streamable.com/e/${id}`,
    });
  }

  // ---- Loom (start time is best-effort) ----
  if (host === 'loom.com' && (parts[0] === 'share' || parts[0] === 'embed') && parts[1]) {
    const id = parts[1];
    return make(
      {
        kind: 'embed',
        provider: 'Loom',
        seekable: true,
        openUrl: () => href,
        buildEmbed: ({ start, autoplay }) => {
          const p = new URLSearchParams();
          if (start) p.set('t', String(start));
          if (autoplay) p.set('autoplay', '1');
          const qs = p.toString();
          return `https://www.loom.com/embed/${id}${qs ? `?${qs}` : ''}`;
        },
      },
      urlStart
    );
  }

  // ---- Dropbox share link to a video file -> play it directly ----
  if (host === 'dropbox.com' && VIDEO_FILE_EXT.test(url.pathname)) {
    const d = new URL(href);
    d.searchParams.delete('dl');
    d.searchParams.set('raw', '1');
    d.hash = '';
    return make({ kind: 'file', provider: 'Clip', seekable: true, fileUrl: d.href, openUrl: () => href }, urlStart);
  }

  // ---- Any direct video file link (.mp4 / .webm / .mov …, Discord CDN, etc.) ----
  if (VIDEO_FILE_EXT.test(url.pathname)) {
    const [a, b] = fragmentTimes(url.hash);
    const clean = new URL(href);
    clean.hash = '';
    return make(
      { kind: 'file', provider: 'Clip', seekable: true, fileUrl: clean.href, openUrl: () => href },
      a || urlStart,
      b
    );
  }

  // ---- Unknown host: offer "Open" + "Try embedding anyway" ----
  return make({
    kind: 'link',
    provider: host || 'Link',
    seekable: false,
    openUrl: () => href,
    buildEmbed: () => href,
  });
}

const withFragment = (file: string, start: number, end?: number) =>
  start || end ? `${file}#t=${start}${end ? `,${end}` : ''}` : file;

interface MediaStageProps {
  videoSrc?: string;           // your own file (or a link) — same as before
  posterSrc?: string;
  videos?: VideoRef[];         // extra references -> tab switcher
  variant?: 'plate' | 'card';  // plate: big play button overlay · card: native controls always on
  className?: string;          // wrapper (grid column, borders …)
  stageClassName?: string;     // the 16:9 box
  barClassName?: string;       // tab / timestamp bar under the player
  buttonClassName?: string;    // size + colours of the round play button (plate)
  iconClassName?: string;
  tabActiveClassName?: string;
  tabIdleClassName?: string;
  background?: React.ReactNode;                                   // always rendered behind the player
  overlays?: (ctx: { embedded: boolean }) => React.ReactNode;     // tags on top of the player
}

const MediaStage: React.FC<MediaStageProps> = ({
  videoSrc,
  posterSrc,
  videos,
  variant = 'plate',
  className = '',
  stageClassName = 'bg-[#0e0e0e]',
  barClassName = 'bg-[#050505] border-t border-[#2a2a2a]',
  buttonClassName = 'w-14 h-14 border-[#c5a059] text-[#c5a059] group-hover:bg-[#c5a059] group-hover:text-black',
  iconClassName = 'w-6 h-6',
  tabActiveClassName = 'bg-[#101010] text-[#e6c278] border-[#c5a059] shadow-[0_0_10px_rgba(197,160,89,0.3)]',
  tabIdleClassName = 'bg-[#0a0a0a] text-[#7c7c7c] border-[#151515] hover:text-[#a8a8a8] hover:border-[#444444]',
  background,
  overlays,
}) => {
  const [idx, setIdx] = useState(0);
  const [nonce, setNonce] = useState(0); // bumped by "Jump to" so an embed reloads at its start time
  const [isPlaying, setIsPlaying] = useState(false);
  const [forceEmbed, setForceEmbed] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Own source first (unchanged behaviour), then any extra references.
  const refs: VideoRef[] = [];
  const primary = cleanSrc(videoSrc);
  if (primary) refs.push({ src: primary, posterSrc });
  // Skip extra references that repeat an existing one (same link + same times),
  // so pasting a link in both the main clip and the links list gives a single tab.
  const refKey = (r: VideoRef) => `${r.src.trim()}|${r.start ?? ''}|${r.end ?? ''}`;
  const seen = new Set(refs.map(refKey));
  (videos || []).forEach((v) => {
    const s = cleanSrc(v?.src);
    if (!s) return;
    const next = { ...v, src: s };
    const k = refKey(next);
    if (seen.has(k)) return;
    seen.add(k);
    refs.push(next);
  });

  const resolved = refs.map(resolveVideoRef);
  const baseLabels = refs.map((r, i) => r.label?.trim() || resolved[i].provider);
  const labels = baseLabels.map((l, i) => {
    const total = baseLabels.filter((x) => x === l).length;
    return total > 1 ? `${l} ${baseLabels.slice(0, i + 1).filter((x) => x === l).length}` : l;
  });

  const cur = Math.min(idx, Math.max(refs.length - 1, 0));
  const ref = refs[cur] as VideoRef | undefined;
  const media = resolved[cur] as ResolvedMedia | undefined;

  const embedding = !!media && (media.kind === 'embed' || (media.kind === 'link' && forceEmbed));
  const isCard = variant === 'card';
  const hasTimestamp = !!media && (media.start > 0 || !!media.end);
  const canJump = !!media && (media.kind === 'file' || (media.kind === 'embed' && media.seekable));
  const showBar =
    refs.length > 1 || (!!media && (hasTimestamp || (media.kind !== 'file' && media.kind !== 'image')));
  const fileSrc =
    media?.kind === 'file' && media.fileUrl ? withFragment(media.fileUrl, media.start, media.end) : undefined;

  const select = (i: number) => {
    setIdx(i);
    setNonce(0);
    setIsPlaying(false);
    setForceEmbed(false);
  };

  const handlePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    const p = v.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
    setIsPlaying(true);
  };

  const jumpToStart = () => {
    if (!media) return;
    if (media.kind === 'file' && videoRef.current) {
      videoRef.current.currentTime = media.start;
      handlePlay();
    } else if (media.kind === 'embed' && media.seekable) {
      setNonce((n) => n + 1);
    }
  };

  const playButtonCls = `rounded-full bg-black/80 border-2 flex items-center justify-center group-hover:scale-110 transition-all duration-300 shadow-2xl ${buttonClassName}`;
  const playIcon = (
    <svg className={`${iconClassName} translate-x-0.5 transition-colors`} fill="currentColor" viewBox="0 0 24 24">
      <path d="M8 5v14l11-7z" />
    </svg>
  );

  const timeLabel = media ? `${formatTime(media.start)}${media.end ? `–${formatTime(media.end)}` : ''}` : '';
  const chipCls =
    'inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono border border-[#444444] bg-[#0b0b0b] text-[#e6c278]';

  return (
    <div className={`flex flex-col ${className}`}>
      <div
        className={`relative ${media?.provider === 'X' ? 'h-[480px]' : 'aspect-video'} grow shrink-0 min-h-[200px] overflow-hidden flex items-center justify-center ${stageClassName}`}
      >
        {background}

        {refs.length === 0 && !isCard && <div className={`relative z-10 ${playButtonCls}`}>{playIcon}</div>}

        {media?.kind === 'file' && (
          <>
            <video
              key={`${cur}-${fileSrc}`}
              ref={videoRef}
              src={fileSrc}
              poster={cleanSrc(ref?.posterSrc)}
              className="absolute inset-0 w-full h-full object-cover z-10"
              controls={isCard || isPlaying}
              onPause={() => setIsPlaying(false)}
              onEnded={() => setIsPlaying(false)}
            >
              {isCard && 'Your browser does not support the video tag.'}
            </video>
            {!isCard && !isPlaying && (
              <button
                type="button"
                onClick={handlePlay}
                aria-label="Play video"
                className={`relative z-20 cursor-pointer ${playButtonCls}`}
              >
                {playIcon}
              </button>
            )}
          </>
        )}

        {media?.kind === 'image' && media.fileUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={`${cur}-img`}
            src={media.fileUrl}
            alt={labels[cur] || 'Reference image'}
            className="absolute inset-0 w-full h-full object-contain z-10 bg-black"
          />
        )}

        {embedding && media?.buildEmbed && (
          <iframe
            key={`${cur}-${nonce}`}
            src={media.buildEmbed({ start: media.start, end: media.end, autoplay: nonce > 0 })}
            title={`${labels[cur]} video`}
            className="absolute inset-0 w-full h-full z-10 border-0 bg-black"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        )}

        {media?.kind === 'link' && !forceEmbed && (
          <div className="relative z-10 flex flex-col items-center gap-2 px-4 text-center">
            <ExternalLinkIcon className="w-6 h-6 text-[#9a9a9a]" />
            <span className="text-[11px] font-mono text-[#bcbcbc] break-all">{media.provider}</span>
            <span className="text-[10px] font-mono text-[#7c7c7c]">Not a known video host — it may refuse to embed.</span>
            <div className="flex flex-wrap justify-center gap-2">
              <a
                href={media.openUrl?.(media.start)}
                target="_blank"
                rel="noopener noreferrer"
                className={`${chipCls} hover:text-white`}
              >
                Open link
              </a>
              <button type="button" onClick={() => setForceEmbed(true)} className={`${chipCls} hover:text-white`}>
                Try embedding anyway
              </button>
            </div>
          </div>
        )}

        {overlays?.({ embedded: embedding })}
      </div>

      {showBar && (
        <div className={`flex flex-wrap items-center gap-1.5 px-2 py-1.5 ${barClassName}`}>
          {refs.length > 1 && (
            <div role="tablist" aria-label="Video references" className="flex flex-wrap gap-1.5">
              {refs.map((r, i) => (
                <button
                  key={i}
                  type="button"
                  role="tab"
                  aria-selected={i === cur}
                  title={r.src}
                  onClick={() => select(i)}
                  className={`px-2.5 py-1 text-[11px] font-mono uppercase tracking-wider border transition-colors ${
                    i === cur ? tabActiveClassName : tabIdleClassName
                  }`}
                >
                  {labels[i]}
                </button>
              ))}
            </div>
          )}

          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            {hasTimestamp &&
              (canJump ? (
                <button
                  type="button"
                  onClick={jumpToStart}
                  title="Restart this reference at its timestamp"
                  className={`${chipCls} hover:text-white hover:border-[#c5a059] transition-colors`}
                >
                  <ClockIcon className="w-3 h-3" />
                  Jump to {timeLabel}
                </button>
              ) : (
                <span title="This host can't be opened at a set time from a link — scrub to this point" className={chipCls}>
                  <ClockIcon className="w-3 h-3" />
                  Seek to {timeLabel}
                </span>
              ))}
            {media?.openUrl && media.kind !== 'link' && (
              <a
                href={media.openUrl(media.start)}
                target="_blank"
                rel="noopener noreferrer"
                title="Open the original link"
                className={`${chipCls} text-[#9a9a9a] hover:text-white transition-colors`}
              >
                <ExternalLinkIcon className="w-3 h-3" />
                Open
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// TYPES
// ============================================================================

type AbilityTab = 'stands' | 'specs' | 'weapons';

// Which move list is showing. Stand Off = the old "Standard Kit" (stored in `moves`).
type MoveKit = 'standoff' | 'standon' | 'awakening';

// Moveset type decides which tabs a stand shows. 'powerup' uses the awakening slot but labels it "Power Up".
type MovesetType = 'base' | 'awakening' | 'powerup';

type StandPart = 'Part 3' | 'Part 4' | 'Part 5' | 'Part 6' | 'Part 7' | 'Part 8';

interface Move {
  id: string;
  name: string;
  description: string;
  videoSrc: string;     // your own file path — or a link (YouTube / X / Drive …), detected automatically
  videos?: VideoRef[];  // extra video references -> tab switcher under the player
  hasFinisher?: boolean;
  finisherDescription?: string;
  finisherVideoSrc?: string;
  finisherVideos?: VideoRef[]; // extra references for the finisher
  blockable?: boolean;  // optional override (default: derived from Tags)
  parryable?: boolean;  // optional override (default: derived from Tags)
  armor?: string;       // optional override, e.g. 'Hyper Armor' (default: derived from Tags)
  blockExtras?: string[]; // optional override of the extra block properties (default: derived from Tags)
  held?: boolean;       // input is held (shows a "(Held)" tag)
  notes?: string;       // optional note shown under the block properties
  standalone?: boolean; // never auto-merge into another move's variant tabs (stays its own card)
  hasVariant?: boolean; // this move has variants (e.g. M2/LMB [🧱]) shown as tabs on the same card
  variants?: Move[];    // each variant is a full Move with its own description, video and optional finisher
}

interface StandStats {
  power: number;
  speed: number;
  range: number;
  durability: number;
  precision: number;
  potential: number;
}
const STAT_META: { key: keyof StandStats; label: string; meaning: string }[] = [
  { key: 'power', label: 'Power', meaning: 'How hard it hits. Its raw damage output.' },
  { key: 'speed', label: 'Speed', meaning: 'How fast it moves and strikes.' },
  { key: 'range', label: 'Range', meaning: 'How far from the user it can fight effectively.' },
  { key: 'durability', label: 'Durability', meaning: 'How much punishment it can absorb.' },
  { key: 'precision', label: 'Precision', meaning: 'How accurately it can land exactly what it aims for.' },
  { key: 'potential', label: 'Potential', meaning: 'How far it can still grow. Its skill ceiling.' },
];

interface Stand {
  id: string;
  name: string;
  part: StandPart;
  quote: string;
  color: string;
  secondaryColor?: string;
  confirmed: boolean;
  description?: string;
  rarity?: string;
  standType?: string;
  movesetType?: MovesetType; // unset = show every tab
  moves?: Move[];
  standOnMoves?: Move[];
  awakeningMoves?: Move[];
  pfpSrc?: string;      // NEW: Individually insert Stand PFP path
  fullArtSrc?: string;  // NEW: Individually insert Stand Full Art path
  stats?: Partial<StandStats>; // 0-100 each; shown on the stand profile (set in edit mode)
  pagePanels?: string[]; // up to 6 image links for the manga-page background panels (set in edit mode)
  render3dSrc?: string; // video of the in-game 3D render (the 2D / 3D switch on the portrait)
}

interface CodexBoxProps {
  title?: string;
  subtitle?: string;
  badge?: string;
  children: React.ReactNode;
  accentColor?: string;
  className?: string;
}

// ============================================================================
// DATA
// ============================================================================

const PART_ORDER: StandPart[] = ['Part 3', 'Part 4', 'Part 5', 'Part 6', 'Part 7', 'Part 8'];

const PART_TITLES: Record<StandPart, string> = {
  'Part 3': 'Stardust Crusaders',
  'Part 4': 'Diamond is Unbreakable',
  'Part 5': 'Golden Wind',
  'Part 6': 'Stone Ocean',
  'Part 7': 'Steel Ball Run',
  'Part 8': 'JoJolion',
};

const KIT_ORDER: MoveKit[] = ['standon', 'awakening', 'standoff'];
const KIT_LABEL: Record<MoveKit, string> = { standoff: 'Stand Off', standon: 'Stand On', awakening: 'Awakening' };
const KIT_KEY = { standoff: 'moves', standon: 'standOnMoves', awakening: 'awakeningMoves' } as const;

const MOVESET_TYPE_LABEL: Record<MovesetType, string> = { base: 'Base (no Awakening tab)', awakening: 'Awakening', powerup: 'Power Up' };

// Tab label for a stand (Power-Up stands call the awakening tab "Power Up").
const kitLabelFor = (stand: Stand, k: MoveKit): string =>
  k === 'awakening' && stand.movesetType === 'powerup' ? 'Power Up' : KIT_LABEL[k];

// Tabs a stand shows. A tab that already holds moves is never hidden, so no data disappears.
const kitsFor = (stand: Stand): MoveKit[] =>
  KIT_ORDER.filter((k) => {
    if (k !== 'awakening') return true;
    if (!stand.movesetType || stand.movesetType !== 'base') return true;
    return (stand.awakeningMoves?.length || 0) > 0;
  });

const STANDS: Stand[] = [
  // --- Part 3: 12 confirmed ---
  { 
    id: 'star-platinum', 
    name: 'Star Platinum', 
    part: 'Part 3', 
    color: '#8144e4', 
    confirmed: true,
    pfpSrc: 'Source Here', // <-- Example of how to individually insert the PFP path
    fullArtSrc: '/Star Platinum Full Art.png', // <-- Example of how to individually insert the Full Art path
    quote: "I can't beat your ass without getting closer",
    description: `Awakened in 1988, Jotaro Kujo was possessed by what he deemed an evil spirit.[cite: 2] Star Platinum is the pinnacle of close-range combat, capable of breaking even the planet.[cite: 2]\n\nBase Stats: M1 Damage: 8.1, M1 Uppercut: 10.2, Speed Tier: A, Power Tier: A.[cite: 3]\n\nExtra Traits: Combo Break [Star Burst + Unstoppable Force] replaces standard combo break, stunning nearby opponents and canceling non-I-Frame moves.[cite: 3]\n\nAdd-on Passives:\n- Star Guardian: Guard hitbox increased from 200° to 300°.[cite: 3] Guard HP increases 100%-200% based on player's hp loss.[cite: 3] Perfect Guards trigger a swift jab doing 20hp (cannot kill) and grant 10% more damage on the next hit.[cite: 3]\n- True Stardust Spirit: Awakening costs 20 meters and 25% Stand Endurance.[cite: 2] Special moves use 25% less endurance but require more heat.[cite: 2] Dashes in awakening become flash warps.[cite: 2] Awakening grants Super Armour (tanks up to 50 damage).[cite: 2]\n\nMaturity Refineries:\n- Power (Immesurable Power): All damage becomes TRUE DAMAGE.[cite: 2] Barrage Finisher gets a true block break end hit.[cite: 2]\n- Agility (Shooting Star): Grab moves get 10% damage increase.[cite: 2] Attack speed increases by 35% under 50% HP or in awakening.[cite: 2]\n- Endurance (Unstoppable Force): Perfect guards give 15% more guard bar and 10 heat.[cite: 2] Under 20% HP, combo break does a burst Timestop automatically putting you in awakening.[cite: 2]`,
    rarity: "High Tier Rarity[cite: 2]", 
    standType: "Awakening (Class: Strength/Pow) - Close Range Grappler[cite: 2, 3]",
    standOnMoves: [
      {
        id: "on-m2-lmb-all-star-attack-stardust-judgement",
        name: "M2/LMB [⭐] - [All Star Attack! - “Stardust Judgement!”] 🔴",
        description: "All Star Attack! Star Platinum enrages and strikes the enemy, following with a heavy and swift barrage of punches followed by a super heavy uppercut, but after the uppercut cuts to ref 2 where the user and star platinum punch together, the impact creates a star-like flare as the enemy is sent flying away.\n\nDamage: 150.0 | CD: 100s\nTags: Omni-Bypass | Ragdoll + Extreme Knockback (Staggering) | COMBO ENDER/GRAB [PARTIAL CUTSCENE] | CLOSE RANGE+\nResolve Cost: 100 | Resolve Gain: 0 | Style Rank Requirement: SSS+ | Endlag: 0.5s",
        videoSrc: "https://youtu.be/_hnYvYa5k0Q?t=8",
        videos: [
          {
            src: "https://youtu.be/AgCEMPFlpVM?t=101",
            label: "REF2"
          }
        ]
      },
      {
        id: "m2-brute-force",
        name: "M2/LMB - [Brute Force] 🔴",
        description: "Star Platinum grabs the opponent’s neck and performs a secondary punch with their other hand straight to the victim’s skull, sending them hurdling back.\n\nDamage: 3.3(Grab) + 13.6 + (Skull Damage) | CD: 10s\nTags: Grab | Ragdoll + Knockback (Staggering) | Guardable | COMBO ENDER/GRAB [PARTIAL CUTSCENE] | CLOSE RANGE+ | STAND POSITIONABLE\nResolve Cost: 0 | Resolve Gain: 10 | Endlag: 0.15s",
        videoSrc: "https://youtu.be/Gb36vi3tY-A?si=Njcbi-_SOvjUFQh6&t=22",
        videos: [
          {
            src: "https://youtu.be/Gb36vi3tY-A?si=Njcbi-_SOvjUFQh6&t=22",
            label: "Youtube2",
            start: "22",
            end: "25"
          }
        ]
      },
      {
        id: "on-m2-lmb-star-slammer",
        name: "M2/LMB [⬆️/✴️] - [Star Slammer] 🔴",
        description: "Star Platinum soars up to deliver a hefty double axe slam to the opponent.\n\nDamage: 16.5 + (Skull Damage) | CD: 10s\nTags: Guard Break+Parriable | Heavy Knockback+Ragdoll | Down-Spike | Counter + Dodge Bypass | COMBO ENDER | MID+ RANGE\nResolve Cost: 5 | Resolve Gain: 0 | Style Rank Requirement: B+",
        videoSrc: "https://youtu.be/ckXLwhAfEkQ?t=139"
      },
      {
        id: "m2-you-bastard",
        name: "M2/LMB [🧱] - [“You Bastard!”] 🔴",
        description: "Star Platinum chokes the enemy to the wall before using their other arm to release a one armed barrage of strikes to the opponent before punching them through the wall.\n\nDamage: 1.2 + 0.5*10 + 5.3 | CD: 10s\nTags: Ragdoll+Knockback (Soft) | Guardable | Wall Crash | COMBO ENDER | CLOSE RANGE\nResolve Cost: 0 | Resolve Gain: 10 | Endlag: 0.2s",
        videoSrc: ""
      },
      {
        id: "m2-stand-uppercut",
        name: "M2/LMB [🔼] - [Stand Uppercut] 🔴",
        description: "The stand uppercuts the enemy into the air, allowing for air combos.\n\nDamage: 8.5 | CD: 10s\nTags: Stun (1.0s) | Guardable | Upper-Spike | COMBO EXTENDER | CLOSE RANGE\nResolve Cost: 0 | Resolve Gain: 10 | Endlag: 0.1s",
        videoSrc: "https://youtu.be/fa6uNxOPMM8?si=2REO_ryzQp2wZCjB&t=23",
        videos: [
          {
            src: "https://youtu.be/8bn7p5mXq-A?t=899",
            label: "REF2"
          },
          {
            src: "https://youtu.be/p1Pxi9YX5qM?t=176",
            label: "REF3"
          }
        ]
      },
      {
        id: "e-barrage",
        name: "E [♦️] - [Barrage] 🔴",
        description: "Stand unleashes a burst of rapid punches, dealing stun (lasts 3.5s).\n\nDamage: 1.2*28 @8 hits/s | CD: 8s\nTags: Stun (0.5s/hit) | Stun Evasive | Ragdoll Bypass | Guardable | Uncancellable | COMBO EXTENDER | EXTENDED CLOSE RANGE\nResolve Cost: 0 | Resolve Gain: 1*12 @4/s",
        videoSrc: ""
      },
      {
        id: "variant-1791396742121",
        name: "E+M2 [Variant] - [Barrage Ender] 🔴",
        description: "Stand ends the barrage with a heavy strike that knocks away the opponent.\n\nDamage: 6.8 | CD: (E+2s)\nTags: Guard Break | True Follow-Up | Soft Ragdoll | Slight Knockback (Soft) | Parriable | Uncancellable | COMBO ENDER [MINI CUTSCENE] | EXTENDED CLOSE RANGE\nResolve Cost: 5 | Resolve Gain: 0 | Endlag: 0.15s",
        videoSrc: "https://youtu.be/SmQc--ZC63M?si=VwgLUjBFq2hj3wni",
        parryable: true,
        blockExtras: [
          "Block Break"
        ]
      },
      {
        id: "r-star-breaker",
        name: "R - [Star Breaker] 🔴",
        description: "Star Platinum strikes the victim’s skull with immense force, dealing massive damage.\n\nDamage: 19.5 | CD: 16s\nTags: Guard Break | Ragdoll | Heavy Knockback (Staggering) | Hyper Armor | Hyper Armor Crash | Heavy Parriable | Uncancellable | COMBO ENDER | CLOSE RANGE\nResolve Cost: 0 | Resolve Gain: 20 | Endlag: 0.3s",
        videoSrc: ""
      },
      {
        id: "r-skull-crusher",
        name: "R [🟥] - [Skull Crusher] 🔴",
        description: "Star Platinum charges its strike to unleash an even more powerful blow, crushing the opponents skull and sending them flying away. (User moves slightly forward upon use).\n\nDamage: 29.8 + (Skull Damage) | CD: 18s\nTags: Guard Break | Stand Crasher | Ragdoll | Heavy Knockback (Staggering) | Hyper Armor | Hyper Armor Bypass | Heavy Parriable | COMBO ENDER | CLOSE RANGE+ | STAND POSITIONABLE\nResolve Cost: 25 | Resolve Gain: 0 | Style Rank Requirement: B+ | Endlag: 0.3s",
        videoSrc: "",
        hasFinisher: true,
        finisherDescription: "R [🟥] - [Skull Crusher] Finisher: Partial Cutscene/Impact Frame. Star Platinum crushes the opponent's skull, shattering it 3 times before the entire skeleton is shattered, right before the stand launches the body miles away. (But more intense!)\n\nHP Required: >40hp",
        finisherVideoSrc: "https://www.youtube.com/watch?v=sH2EA1aZQtk"
      },
      {
        id: "t-star-finger",
        name: "T - [“Star Finger!”] 🔴",
        description: "Star Platinum extends its index and middle fingers to pierce anyone within its range.\n\nDamage: 10.3 + [BLEED(T1)] | CD: 12s\nTags: True Stun (0.85s) | Guardable | Dodge Bypass | Enemy Pull | Knockback Cancel | COMBO EXTENDER/MIXUP | CLOSE RANGE+\nResolve Cost: 0 | Resolve Gain: 5",
        videoSrc: "https://youtu.be/eO820nABUFA?si=XePwRRo31kpfllpQ&t=203",
        videos: [
          {
            src: "https://youtu.be/X2MJC_LC0CU?t=217",
            label: "REF2"
          },
          {
            src: "https://youtu.be/f036rIzzg0A?t=47",
            label: "REF3"
          }
        ]
      },
      {
        id: "t-down",
        name: "T [🔝] - [“I’ll stop him before he kills me!”] 🔴",
        description: "Star Platinum swipes its finger, slicing the opponent downwards.\n\nDamage: 12.3 + [BLEED(T1)] | CD: 14s\nTags: Soft Ragdoll | Guardable | Rebound | Enemy Pull | Knockback Cancel | Grounded Bypass | Stun (0.45s) | COMBO EXTENDER/MIXUP | CLOSE RANGE+\nResolve Cost: 0 | Resolve Gain: 5",
        videoSrc: "https://youtu.be/pRFWq4wzkIU?t=116"
      },
      {
        id: "on-g-1st-charge-part-1-3-star-shockwave",
        name: "G [1st Charge | Part 1/3] [❇️] - [Star Shockwave] 🔴",
        description: "Star Platinum destroys the ground beneath them with its fist, forming a massive crater. This move has 3 charges, the first charge is a 3 part move as seen in the function.\n\nDamage: 10.3 (AOE) | CD: 1s [20s if nothing]\nTags: Grounded Bypass | Guardable | Stun | Dodge Bypass | Stun Evasive | Uncancellable | COMBO EXTENDER | AOE [25 stds] (SMALL+)\nResolve Cost: 0 | Resolve Gain: 8 | Endlag: 0s",
        videoSrc: "https://youtu.be/Z67AZvXbvAM?t=330"
      },
      {
        id: "on-g-1st-charge-part-2-3-star-shockwave",
        name: "G [1st Charge | Part 2/3] [❇️] - [Star Shockwave] 🔴",
        description: "Star Platinum destroys the ground beneath them with its fist again, causing a stunning shockwave and forming another crater. This is the 2nd part to the 1’st charge and these don't need to be charged.\n\nDamage: 15.3 (AOE) | CD: 2s [21s if nothing]\nTags: Grounded Bypass | Guard Bypass [Passive] | Knockback [Staggering] | Hyper Armor Bypass | Dodge Bypass | Uncancellable | COMBO EXTENDER | AOE [25 stds] (SMALL+)\nResolve Cost: 0 | Resolve Gain: 8 | Endlag: 0s",
        videoSrc: "https://youtu.be/Z67AZvXbvAM?t=331"
      },
      {
        id: "on-g-1st-charge-part-3-3-star-shockwave",
        name: "G [1st Charge | Part 3/3] [❇️] - [Star Shockwave] 🔴",
        description: "Star Platinum does a stronger charged punch to the floor, creating a massive crater and blowing any enemy away from the impact. This is the 3rd and final charge to the first charge.\n\nDamage: 18.2 (AOE) | CD: 22s\nTags: Grounded Bypass | True Guard Bypass [Active] | Heavy Knockback [Staggering] | Stand Crash | Hyper Armor + Break | Dodge Bypass | COMBO ENDER | AOE [50 stds] (SUB-MID)\nResolve Cost: 0 | Resolve Gain: 10 | Style Rank Requirement: B+ | Endlag: 0.35s",
        videoSrc: "https://youtu.be/Z67AZvXbvAM?t=333"
      },
      {
        id: "on-g-2nd-charge-earthquake",
        name: "G [2nd Charge+❇️] - [EarthQuake] 🔴",
        description: "Star Platinum destroys the ground beneath them with its fist, forming a massive crater in the floor and knocking away enemies. If used at close range, the enemy will receive a short hitstun and will take more damage. The AOE additionally does a 2nd delayed impact.\n\nDamage: 23.8 (Initial) + 9.8 (AOE) | CD: 23s\nTags: Grounded Bypass | True Guard Bypass [Active] | Heavy Knockback [Staggering] | Stand Crash | Hyper Armor + Break | Dodge Bypass | COMBO ENDER | AOE [50 stds] (SUB-MID)\nResolve Cost: 0 | Resolve Gain: 8 | Endlag: 0.35s",
        videoSrc: "https://drive.google.com/file/d/1KaSyda-1HDSuTHlIETYdsMbqaqzSYsqW/view?usp=sharing&t=23",
        videos: [
          {
            src: "https://youtu.be/J5zEfobI8Mg?t=192",
            label: "REF2"
          }
        ]
      },
      {
        id: "on-g-3rd-charge-star-breaker-smash",
        name: "G [3rd Charge+❇️] - [Star-Breaker Smash] 🔴",
        description: "Star Platinum destroys the ground beneath them with its fist, forming a massive crater that is larger and more spiked towards the front.\n\nDamage: 35.8 (Front) + 28.2 (AOE) | CD: 25s\nTags: Grounded Bypass | True Guard Bypass [Active] | Heavy Knockback [Staggering] | Stand Crash | Hyper Armor + Break | Dodge Bypass | COMBO ENDER | AOE [55 stds] (MID)\nResolve Cost: 0 | Resolve Gain: 15 | Endlag: 0.35s",
        videoSrc: "https://youtu.be/H4xWQ5tyA7k?si=7vPMVsClk3i7Rtwc&t=71",
        videos: [
          {
            src: "https://drive.google.com/file/d/1mT7A2AP8-i9Uy67GMpRMgq8n5nK2wvd0/view?usp=drive_link",
            label: "REF2"
          },
          {
            src: "https://youtu.be/SSyTqS5C8No?t=23",
            label: "REF3"
          }
        ]
      },
      {
        id: "g-stardust-meteor",
        name: "G [⏏️] - [Stardust Meteor] 🔴",
        description: "Star Platinum does a diving downward punch into the ground after a stand jump to unleash an even more powerful impact, destroying anything in the area.\n\nDamage: 30.2 | CD: 25s\nTags: Grounded Bypass | True Guard Bypass [Active] | Heavy Knockback [Staggering] | Stand Crash | Hyper Armor + Break | Dodge Bypass | COMBO ENDER | AOE [70 stds] (MID)\nResolve Cost: 0 | Resolve Gain: 15 | Endlag: 0.35s",
        videoSrc: "https://youtu.be/KdXE6s-TQGA?t=100",
        videos: [
          {
            src: "https://youtu.be/SSyTqS5C8No?t=33",
            label: "REF2"
          },
          {
            src: "https://youtu.be/vjrJTTPZ62o?t=1372",
            label: "REF3"
          }
        ]
      },
      {
        id: "x-mach-impact",
        name: "X [1st Charge] [🛡️] - [Mach Impact] 🔴",
        description: "Star Platinum lunges forward for a powerful uppercut, knocking them up from the impact. If hit during the windup, it does a double impact.\n\nDamage: 16.2 / 8.3 + 9.9 | CD: 12s\nTags: Upper-Spike | Guard Break | Stun (0.35s) | Light Parriable | Rebound | COMBO EXTENDER | SEMI-MID RANGE\nResolve Cost: 0 | Resolve Gain: 5 | Endlag: 0.3s",
        videoSrc: "https://youtu.be/gRts1GZeBy4?list=PLOO2o6Kew2GOgh4ISBSjuoaUwD8toQK78&t=43"
      },
      {
        id: "x-supersonic-impact",
        name: "X [2nd Charge] - [Supersonic Impact] 🔴",
        description: "Star Platinum lunges forward for a hard hitting elbow jab. If the enemy hits a wall, they bounce back.\n\nDamage: 18.2 | CD: 12s\nTags: Knockback (Soft) | Guard Break | Heavy Parriable | COMBO EXTENDER/ENDER | SEMI-MID RANGE\nResolve Cost: 0 | Resolve Gain: 7 | Endlag: 0.35s",
        videoSrc: "https://youtu.be/gRts1GZeBy4?list=PLOO2o6Kew2GOgh4ISBSjuoaUwD8toQK78&t=62"
      },
      {
        id: "x-hypersonic-impact",
        name: "X [3rd Charge] - [Hypersonic Impact] 🔴",
        description: "Star Platinum lunges out for a powerful punch to the opponent’s skull, knocking them away from the impact.\n\nDamage: 20.2 | CD: 12s\nTags: Heavy Knockback (Staggering) | True Guard Break | COMBO ENDER | SEMI-MID RANGE | STAND POSITIONABLE\nResolve Cost: 0 | Resolve Gain: 9 | Endlag: 0.4s",
        videoSrc: "https://youtu.be/gRts1GZeBy4?list=PLOO2o6Kew2GOgh4ISBSjuoaUwD8toQK78&t=73",
        hasFinisher: true,
        finisherDescription: "X [🟥] - [Hypersonic Impact] Finisher: Non-Cutscene. A hitstop effect occurs right before the victim is sent flying miles away (body causes destruction).\n\nHP Required: >40hp",
        finisherVideoSrc: ""
      },
      {
        id: "on-x-3rd-charge-x-hypersonic-rush",
        name: "X [3rd Charge]+X - [Hypersonic Rush] 🔴",
        description: "Star Platinum lunges out for a powerful punch to the opponent’s skull, knocking them away from the impact.\n\nDamage: 20.2 | CD: 12s\nTags: Heavy Knockback (Staggering) | True Guard Break | COMBO ENDER | SEMI-MID RANGE | STAND POSITIONABLE\nResolve Cost: 0 | Resolve Gain: 9 | Endlag: 0.4s",
        videoSrc: "https://youtu.be/3CK-gVTZrSo?si=OcxKjUWESYKh23ID&t=116"
      },
      {
        id: "x-c-judge-you",
        name: "X [3rd Charge]+C - [“I’ll Judge You Myself!”] 🔴",
        description: "Star Platinum lunges forward and grabs the opponent before doing a series of punches with its right arm and finally uppercutting them into the air. Each charge variant does a different version upon impact…\n- Variant 1: [NON-CUTSCENE]\n- Variant 2: [SHORT CUTSCENE]\n- Variant 3: [CUTSCENE] (Gets (Skull Damage) + Grand Upper-Spike)\n\nDamage: Dependant on variant | CD: Dependant on Variant\nTags: Light Parriable[Unparriable at 3rd charge] | Guard Bypass (Active) | Super Knockback (Staggering)+Ragdoll | Grab | Hyper Armor Crash | Rebound | Uncancellable | Upper-Spike | COMBO ENDER [SUPER] | SEMI-MID RANGE | STAND POSITIONABLE\nResolve Cost: 40 | Resolve Gain: 0 | Style Rank Requirement: A+ | Endlag: 0.5s (if missed)",
        videoSrc: "https://youtu.be/FSPxigecECE?si=bVYpozcka-9BFRtu&t=16",
        videos: [
          {
            src: "https://youtu.be/wd7X1h9hirM?si=CZsZYwBAztxeGVlW&t=55",
            label: "Variant 2"
          },
          {
            src: "https://youtu.be/Uduyj0NisyQ?si=ToiDYUiIF0npJujR&t=245",
            label: "Variant 3"
          }
        ],
        hasFinisher: true,
        finisherDescription: "X+C (Variant 3) - [“I’ll Judge You Myself!”] Finisher: Cutscene. On the final uppercut hit, Star Platinum puts in more force and as a result (Ref 1), the stand releases its punch as the victim is seen in the background flying in the sky with a cartoon twinkle in the sky (Ref 2).\n\nHP Required: >65hp",
        finisherVideoSrc: "https://youtu.be/a8T6XQ2BAjs?t=4",
        finisherVideos: [
          {
            src: "https://youtu.be/SmQc--ZC63M?t=14",
            label: "Ref 2"
          }
        ]
      },
      {
        id: "x-t-beat-breath",
        name: "X+T - [“Beat In A Breath”] 🔴",
        description: "Star Platinum does a strong inhale that can pull multiple enemies towards him.\n\nDamage: 0 | CD: 10s\nTags: True Stun (0.75s) | Guard Bypass (Semi Active) | Dodge Bypass | Enemy Pull | Knockback Cancel | COMBO EXTENDER | SEMI-MID | STAND POSITIONABLE\nResolve Cost: 0 | Resolve Gain: 0 | Endlag: 0.45s (if missed)",
        videoSrc: "https://youtu.be/y5q93Stavaw?t=261",
        videos: [
          {
            src: "https://youtu.be/EhJ1JUyaBrA?t=158",
            label: "REF2"
          }
        ]
      },
      {
        id: "on-x-ora-rush",
        name: "X [▶️] - [Ora Rush] 🔴",
        description: "Star Platinum does an initial hit, and is then followed by 2 punches, a swift barrage and a finishing punch.\n\nDamage: 5.0 + 3.1*2 + 0.5*8 + 8.3 | CD: 15s\nTags: True Rush | Guardable | Heavy Knockback (Staggering) | COMBO EXTENDER/MIXUP | MID | STAND POSITIONABLE\nResolve Cost: 0 | Resolve Gain: 0 | Style Rank Requirement: B+ | Endlag: 0.45s (if missed)",
        videoSrc: "https://youtu.be/NH68yqoPg0U?t=19"
      },
      {
        id: "on-y-part-1-2-whirlwing-throw",
        name: "Y [Part 1/2] - [Whirlwing Throw] 🔴",
        description: "Star Platinum grabs the opponent and spins them around a couple times, before throwing them away (User is left behind).\n\nDamage: 9.1 | CD: 12s\nTags: Aimable(Camera) | Guardable | Knockback (Soft) | Stun (0.65s) | COMBO EXTENDER | SEMI MID RANGE\nResolve Cost: 0 | Resolve Gain: 6",
        videoSrc: "https://youtu.be/tQcAkIOVWd0?t=1"
      },
      {
        id: "on-y-part-2-2-breakneck-hold",
        name: "Y [Part 2/2] - [Breakneck Hold] 🔴",
        description: "The user and Star Platinum rush again, if caught, the stand does 1 punch with one hand while holding the enemy in the other, and ends with a stronger punch.\n\nDamage: 8.1 + 9.1 | CD: 12s\nTags: Aimable(Camera) | Guardable | Knockback (Soft) | Stun (0.65s) | COMBO EXTENDER | SEMI MID RANGE\nResolve Cost: 0 | Resolve Gain: 6",
        videoSrc: "https://youtu.be/Z67AZvXbvAM?t=388"
      },
      {
        id: "on-y-part-2-2-held-sheer-strength",
        name: "Y [Part 2/2] [Held] - [“Sheer Strength”] 🔴",
        description: "The user and Star Platinum rush again, if caught, the stand does 1 strong punch with one hand while holding the enemy in the other that knocks them away from the sheer impact.\n\nDamage: 8.1 + 9.1 | CD: 12s\nTags: Aimable(Camera) | Guardable | Knockback (Soft) | Stun (0.65s) | COMBO EXTENDER | SEMI MID RANGE\nResolve Cost: 0 | Resolve Gain: 6",
        videoSrc: "https://youtu.be/Z67AZvXbvAM?t=407"
      },
      {
        id: "on-y-part-2-2-g-star-shattering-slams",
        name: "Y [Part 2/2] + G - [Star Shattering Slams] 🔴",
        description: "Star Platinum slams the opponent's face on the ground 5 times, each creating a wider crater before throwing the victim away.\n\nDamage: 5.3 + 10.3 + 15.3 + 20.3 + 25.3 | CD: 12s\nTags: Aimable(Camera) | Guardable | Knockback (Soft) | Stun (0.65s) | COMBO EXTENDER | AOE RANGE: [30,40,50,60,85]\nResolve Cost: 0 | Resolve Gain: 6 | Style Rank Requirement: A+ | Endlag: 0.5s",
        videoSrc: "https://youtu.be/lMPBH9FVbVQ?t=1432"
      },
      {
        id: "c-immense-power",
        name: "C - [“What Immense Power!”] 🔴",
        description: "Star Platinum lunges out and drags the opponent on the ground before throwing them in the air.\n\nDamage: 5.3 | CD: 12s\nTags: Guardable | Grab | Knockback (Soft) | Stun (0.5s) | Rebound | COMBO EXTENDER/ENDER | EXTENDED CLOSE RANGE | STAND POSITIONABLE\nResolve Cost: 0 | Resolve Gain: 12 | Endlag: 0.2s",
        videoSrc: "https://youtu.be/iaCCJK-lgpg?t=74"
      },
      {
        id: "c-space-immense-power",
        name: "C+[HOLD SPACE] - [“What Immense Power!”] 🔴",
        description: "Star Platinum lunges out and drags the opponent on the ground before throwing them in the air.\n\nDamage: 5.3 | CD: 12s\nTags: Guardable | Grab | Knockback (Soft) | Stun (0.5s) | Rebound | Upper-Spike | COMBO EXTENDER/ENDER | EXTENDED CLOSE RANGE | STAND POSITIONABLE\nResolve Cost: 0 | Resolve Gain: 12 | Endlag: 0.2s",
        videoSrc: "https://youtu.be/xzqLlhCePlU?t=33"
      },
      {
        id: "on-c-hold-space-x-ora-ora",
        name: "C+[HOLD SPACE]+X - [“Ora Ora!”] 🔴",
        description: "Star Platinum catches the opponent with a critical strike to their abdomen, then another to their head.\n\nDamage: 5.3 | CD: 12s\nTags: Guardable | Grab | Knockback (Soft) | Stun (0.5s) | Rebound | Upper-Spike | COMBO EXTENDER/ENDER | EXTENDED CLOSE RANGE | STAND POSITIONABLE\nResolve Cost: 0 | Resolve Gain: 12 | Endlag: 0.2s",
        videoSrc: "https://youtu.be/tQcAkIOVWd0?t=70"
      },
      {
        id: "c-up-no-mercy",
        name: "C [⬆️] - [“No Mercy!”] 🔴",
        description: "Star Platinum does a rush. When landed, Star Platinum gut punches the enemy, holds them with another hand and does a one arm barrage to their body before an uppercut that sends them away.\n\nDamage: 8.2 + 1*15 + 9.8 | CD: 22s\nTags: Rush [True] | Knockback (Staggering) | Grand Upper-Spike | Block Bypass [Active] | Heavy Parriable | Hyper Armor | COMBO ENDER [PARTIAL CUTSCENE] | CLOSE RANGE\nResolve Cost: 30 | Resolve Gain: 0 | Style Rank Requirement: A+ | Endlag: 0.2s",
        videoSrc: "https://youtu.be/FcVlKFvZl98?t=64"
      },
      {
        id: "on-c-g-meteor-breaker",
        name: "C [⬆️]+G - [Meteor Breaker] 🔴+🟣",
        description: "After the rush, using G can result in star platinum flash-warping up and slamming down the opponent.\n\nDamage: 32.3 | CD: 25s + E CD\nTags: Follow Up [True] | Down Spike | Ground Pin | True Block Bypass [Active] | Hyper Armor | COMBO ENDER [PARTIAL CUTSCENE] | CLOSE RANGE\nResolve Cost: 20 | Resolve Gain: 0 | Style Rank Requirement: S+ | Endlag: 0.5s",
        videoSrc: "https://youtu.be/FcVlKFvZl98?t=64"
      },
      {
        id: "z-star-synchrony",
        name: "Z - [Star Synchrony] 🔴",
        description: "The user runs up and grabs the opponent, tumbling over with the victim’s neck in their arms. Then Star Platinum summons as the camera shifts to the stand’s pov, who backs away to face the user who’s choking the victim. In this move Star Platinum can use M1’s only until the user lets go. In the end, Star Platinum grabs the opponent, spins them around before throwing them away.\n\nDamage: 8.2 (grab) + 6.3 (throw) | CD: 25s\nTags: Run Up: Grab | Guard-Bypass | Light Parriable | Hyper Armor | Dodge Bypass > Move: Knockback (Staggering) + Ragdoll | Rebound | COMBO ENDER [SUPER & PARTIAL CUTSCENE] | MID RANGE\nResolve Cost: 30 | Resolve Gain: 0 | Style Rank Requirement: BB+ | Endlag: 0.5s(if missed)",
        videoSrc: "https://youtu.be/EhJ1JUyaBrA?si=YmIjXJtRq3yzKy6b&t=187",
        hasFinisher: true,
        finisherDescription: "Z - [Star Synchrony] Finisher: Cutscene. As the user grabs the victim, they do this start up (Ref 1) (Star Platinum menacingly looks out before the black screen). At the end of the barrage Star Platinum comes forward to face the victim as the camera follows their fist (Ref 2). The cutscene then ends with (Ref 3).\n\nHP Required: >45hp",
        finisherVideoSrc: "https://www.youtube.com/watch?v=FA8Nsu_kzMg",
        finisherVideos: [
          {
            src: "https://youtu.be/h1irN53vmf8?t=11",
            label: "Ref 2"
          },
          {
            src: "https://youtu.be/JJqfyQDUD7c?si=9QpezTxCFjob5Q0-&t=389",
            label: "Ref 3"
          }
        ]
      },
      {
        id: "on-z-star-shattering-combination",
        name: "Z [🔝] - [Star Shattering Combination] 🔴",
        description: "The user manifests Star Platinum as a foot and does an axe kick downwards, and upon impact, the user drops back as Star Platinum and the user does a series of punches that end in them punching the enemy together into the air.\n\nDamage: 11.2 (Kick) + 2.1*5 + 8.4 | CD: 20s\nTags: Untrue Rush | Guard Break | Heavy Knockback (Staggering) | Upper-Spike | Grounded Bypass | COMBO EXTENDER/MIXUP | EXTENDED CLOSE RANGE KICK | STAND POSITIONABLE\nResolve Cost: 0 | Resolve Gain: 0 | Style Rank Requirement: BB+ | Endlag: 0.45s (if missed)",
        videoSrc: "https://youtu.be/Ua5WGnl64ts?t=74",
        videos: [
          {
            src: "https://youtu.be/AL2SIANVi7M?t=316",
            label: "KICK"
          }
        ]
      },
      {
        id: "z-up-star-drive",
        name: "Z [⬆️/✴️] - [Star Drive] 🔴",
        description: "Star Platinum catches the enemy, throws them in the air, before catching them and pile driving them to the floor.\n\nDamage: 5.2 (grab) + 29.3 (ground hit) | CD: 20s\nTags: Camera Aimable | Hyper Armor | True Guard Bypass | Grab | Knockback (Staggering) | COMBO ENDER | CLOSE RANGE\nResolve Cost: 20 | Resolve Gain: 0 | Style Rank Requirement: C+ | Endlag: 0.4s(if missed)",
        videoSrc: "https://youtu.be/EhJ1JUyaBrA?t=125"
      },
      {
        id: "h-stellar-resolve",
        name: "H - [Stellar Resolve] 🟣",
        description: "The user awakens its inner resolve and grows more powerful, as Star platinum goes in front of the user as the user does the iconic pose and yells in rage before returning to its original stance.\n\nDamage: 1*10+25 | CD: 50s\nTags: I-frames | True Guard/Counter/Dodge/Ragdoll/Grounded Bypass | Slows if in AOE | Stun (0.9s) | Push-Back | AWAKENING MOVE + PARTIAL-CUTSCENE | SUB-MID AOE\nResolve Cost: 50 | Resolve Gain: 0 | Style Rank Requirement: A+",
        videoSrc: "https://youtu.be/l0X7d0XbTOY?t=107"
      },
      {
        id: "h-up-stellar-resolve",
        name: "H [⬆️] - [Stellar Resolve] 🟣",
        description: "The user awakens its inner resolve and grows more powerful, as Star platinum bursts out with rage.\n\nDamage: 1*10+25 | CD: 50s\nTags: I-frames | True Guard/Counter/Dodge/Ragdoll/Grounded Bypass | Slows if in AOE | Stun (0.9s) | Push-Back | AWAKENING MOVE + PARTIAL-CUTSCENE | SUB-MID AOE\nResolve Cost: 50 | Resolve Gain: 0 | Style Rank Requirement: A+",
        videoSrc: "https://youtu.be/LZpcSojBQ6E?t=96",
        videos: [
          {
            src: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcT11MOHnF5p9ucLFejDBHSoRjzb7CwfbUuBUw&s",
            label: "REF2"
          }
        ]
      },
      {
        id: "h-red-stellar-resolve",
        name: "H [🟥] - [Stellar Resolve] 🟣",
        description: "CUTSCENE (Player’s POV): The user drops to the floor on his knees then enters a flashback, with an unconscious Holly Joestar on the floor (Ref 1) and all the voices of her calling the player’s name (Ref 2) while the player looks down in anger (purple flames in the back turning yellow, while also getting faster with sparkles as well). (Cuts to fist) The user then punches the floor with Star Platinum’s arm slightly flaring and gets up, (shot of user’s back with the Joestar birthmark flashing) > stomps his foot forward (pan from foot to back to front body) and does the famous Jotaro pose (Ref 3) and summons Star Platinum who roars aloud.\n\n(To the outside): The user stays kneeling until the ground punch. Unlike the flashback, Star Platinum’s arm partially manifests and causes a massive crater, bigger than the G move, and the roar stuns players and knocks them away at the end (Ref 4).\n\nDamage: 12.2+ 1.2*7+7.3 | CD: 50s\nTags: True I-frames | True Guard/Counter/Dodge/Ragdoll/Grounded Bypass | 90% Slowed after groundslam | Knockback (Staggering) | Stun (0.55s after kb) | AWAKENING MOVE [SUPER & PARTIAL CUTSCENE] | MID+ AOE\nResolve Cost: 50 | Resolve Gain: 0 | Style Rank Requirement: S+",
        videoSrc: "https://youtu.be/DnNlFtgFBTs?si=YfgV-EAqCb_UN1ue&t=25",
        videos: [
          {
            src: "https://youtu.be/QAuHQphwJLY?si=ECtWHKLS6pNfmb57&t=122",
            label: "Ref 2"
          },
          {
            src: "https://www.youtube.com/watch?v=Zv60npBN8F4",
            label: "Ref 3"
          },
          {
            src: "https://youtu.be/eO820nABUFA?si=5WmPunq9qhawB41M&t=223",
            label: "Ref 4"
          }
        ]
      },
      {
        id: "j-destructive-uppercut",
        name: "B - [Destructive Uppercut] 🔴",
        description: "Star Platinum lunges forward and grabs the opponent, and launches them into the air before doing a second uppercut punch.\n\nDamage: 3.2 (grab)+ 21.3 (punch)+ (Torso Damage) | CD: 16s\nTags: Guardable | Grab | Knockback (Soft) | Upper-Spike | COMBO EXTENDER | EXTENDED CLOSE RANGE | STAND POSITIONABLE\nResolve Cost: 0 | Resolve Gain: 10 | Endlag: 0.3s(if missed)",
        videoSrc: "https://youtu.be/Uduyj0NisyQ?t=252",
        hasFinisher: true,
        finisherDescription: "B - [Destructive Uppercut] Finisher: Cutscene. As the victim flies in the air, Star Platinum zooms out (Ref 1) to deliver a final punch to the victim (Ref 2).\n\nHP Required: >30hp",
        finisherVideoSrc: "https://youtu.be/FSPxigecECE?t=28",
        finisherVideos: [
          {
            src: "https://youtu.be/FSPxigecECE?t=33",
            label: "Ref 2"
          }
        ]
      },
      {
        id: "j-x-destructive-impact",
        name: "B+X - [Destructive Impact] 🔴",
        description: "Star Platinum lunges forward and grabs the opponent, and launches them into the air before doing a second skull punch to send them away.\n\nDamage: 3.2 (grab)+ 26.3 (punch)+ (Skull Damage) | CD: 16s\nTags: Guardable | Grab | Knockback (Soft) | Rebound | COMBO EXTENDER | EXTENDED CLOSE RANGE | STAND POSITIONABLE\nResolve Cost: 0 | Resolve Gain: 12 | Endlag: 0.3s(if missed)",
        videoSrc: "https://youtu.be/Lkshv3m0naM?t=27",
        hasFinisher: true,
        finisherDescription: "B+X - [Destructive Impact] Finisher: Cutscene. As the victim flies in the air, the user flash steps behind the enemy and follows up with an uppercut (Ref 1).\n\nHP Required: >45hp",
        finisherVideoSrc: "https://youtu.be/lcjRn9hePps?t=85"
      },
      {
        id: "on-b-suplex",
        name: "B [🟥] - [Suplex] 🔴",
        description: "Star Platinum grabs the opponent, using M1 will have the stand slam them to the floor and using M2 ends the move with a throw into the air and a gut punch.\n\nDamage: 4.9 (grab)+ 2.1 (M1)+ 11.5(M2) | CD: 25s\nTags: Guardable | Grab | Knockback (Soft) | Upper-Spike | COMBO EXTENDER | EXTENDED CLOSE RANGE | STAND POSITIONABLE\nResolve Cost: 0 | Resolve Gain: 10 | Endlag: 0.3s(if missed)",
        videoSrc: "https://youtu.be/gm5vZg0VtTk?t=470"
      },
      {
        id: "j-wall-crushing-fist",
        name: "B [🧱] - [Crushing Fist] 🔴",
        description: "Star Platinum does a series of punches to the victim on the wall before a final punch to send them away.\n\nDamage: 25.3 + (Aimed Body Part Damage) | CD: 16s\nTags: Guard Break | Knockback (Soft) | Light Parriable | Hyper Armor | Grounded Bypass | COMBO EXTENDER | SEMI-MID RANGE\nResolve Cost: 0 | Resolve Gain: 10 | Endlag: 0.3s(if missed)",
        videoSrc: "https://youtu.be/PakcZfxIMPk?t=193"
      },
      {
        id: "j-up-sparking-fist",
        name: "B [🔼] - [Sparking Fist] 🔴",
        description: "Star Platinum and the user charges before lunging a punch forward that hits the enemy’s head before a second gut punch that sends the victim flying far away.\n\nDamage: 25.3 + (Aimed Body Part Damage) | CD: 16s\nTags: Guard Break | Knockback (Soft) | Light Parriable | Hyper Armor | Grounded Bypass | COMBO EXTENDER | SEMI-MID RANGE\nResolve Cost: 0 | Resolve Gain: 10 | Endlag: 0.3s(if missed)",
        videoSrc: "https://youtu.be/7vHBUaxFRPI?t=4"
      },
      {
        id: "j-up-red-nova",
        name: "J [🔼🟥] - [Nova Sparking Fist] 🔴",
        description: "Star Platinum and the user charges even more before lunging a punch forward. Upon impact, the stand drives their fist into the victim slowly until they blow away from the impact.\n\nDamage: 29.3 (punch)+ (Aimed Body Part Damage) | CD: 16s\nTags: True Guard Break | Heavy Knockback (Staggering) | Counter Bypass | Hyper Armor+ Crash | Grounded Bypass | COMBO ENDER | SEMI-MID RANGE\nResolve Cost: 15 | Resolve Gain: 0 | Endlag: 0.4s(if missed)",
        videoSrc: "https://youtu.be/KYZrKwy7VkI?t=108",
        hasFinisher: true,
        finisherDescription: "J [🔼🟥] - [Nova Sparking Fist] Finisher: Non-Cutscene. Upon impact, the screen goes grey for a second as the stand’s fist drives deeper into the victim's skull, until their skull explodes due to the sheer force.\n\nHP Required: >30hp",
        finisherVideoSrc: ""
      }
    ],
    moves: [
      {
        id: "so-e-blitz",
        name: "E - [Blitz Strike] 🔴",
        description: "Star Platinum zooms forward to punch the nearest opponent if they're in range.\n\nDamage: 8.5 | CD: 12s\nTags: Auto-Aim | Stun (0.7s) | Guardable | MIXUP | CLOSE RANGE+ | STAND POSITIONABLE\nResolve Cost: 0 | Resolve Gain: 10",
        videoSrc: "https://youtu.be/ixdiHoJrkq4?si=3IE2eeNOeEMeILa3&t=42"
      },
      {
        id: "so-ee-rising",
        name: "E+E - [Rising Star] 🔴",
        description: "Star Platinum follows up with an upper punch that knocks the opponent away.\n\nDamage: 7.9 | CD: 10s\nTags: Follow-Up | Knockback+Ragdoll | Guard Break | Rebound | Light Parriable | Upper-Spike | ENDER | CLOSE RANGE+ | STAND POSITIONABLE\nResolve Cost: 5 | Resolve Gain: 0",
        videoSrc: "https://youtu.be/ixdiHoJrkq4?si=Uak-lfuPswMWZrZ0&t=54"
      },
      {
        id: "so-r-skull-shredder",
        name: "R - [Skull Shredder] 🔴",
        description: "Star Platinum blitzes out, grabs and crashes the victim to the floor and them tosses them away.\n\nDamage: 9.4 + 4.2 | CD: 15s\nTags: Knockback+Ragdoll | Guardable | COMBO ENDER | CLOSE+ RANGE | STAND POSITIONABLE\nResolve Cost: 0 | Resolve Gain: 3+1",
        videoSrc: "https://drive.google.com/file/d/1ZBDqWW62xGuNOOP3iP41a3hu78h44lAb/view?usp=sharing",
        videos: [
          {
            src: "https://youtu.be/EVQkzgOdtjw?t=694",
            label: "REF2"
          }
        ]
      },
      {
        id: "so-t-neo-star",
        name: "T [♦️] - [Neo Star Breaker] 🔴",
        description: "Star Platinum charges one of its strongest punches at the victim. For every 3 seconds this is held, the move gets 50% more damage.\n\nDamage: [Minimum] 16.0 | CD: 30s (+10 seconds if past 4s charge)\nTags: Heavy Knockback+Ragdoll | True Guard Break | Counter Bypass | Dodge Bypass | COMBO ENDER | CLOSE+ RANGE | STAND POSITIONABLE | AUTO STAND SUMMON\nResolve Cost: 15 | Resolve Gain: 0 | Style Rank Requirement: BB+ | Endlag: 0.7s",
        videoSrc: "https://youtu.be/zBxzuTWiCKo?si=mgQ2ARK8AeG2a1o2&t=42",
        videos: [
          {
            src: "https://youtu.be/6aoNFrm9f1k?t=21",
            label: "REF2"
          }
        ]
      },
      {
        id: "so-y-back-off",
        name: "Y - [“Back Off!”] 🔴",
        description: "The user grabs the opponent as star platinum knocks them away.\n\nDamage: 9.2 | CD: 15s\nTags: Knockback+Soft Ragdoll | Guardable | Counter Bypass | COMBO ENDER/EXTENDER | CLOSE RANGE | AUTO STAND SUMMON\nResolve Cost: 0 | Resolve Gain: 5",
        videoSrc: "https://youtu.be/R8dzW4BOffI?t=77"
      },
      {
        id: "so-yr-understand",
        name: "Y+R - [“Do You Understand?”] 🔴",
        description: "The user grabs the opponent and restrains from behind for a couple seconds.\n\nDamage: 2.1 | CD: 15s\nTags: Knockback+Soft Ragdoll | Guardable | Counter Bypass | COMBO ENDER/EXTENDER | CLOSE RANGE | AUTO STAND SUMMON\nResolve Cost: 0 | Resolve Gain: 1",
        videoSrc: "https://youtu.be/R8dzW4BOffI?t=77"
      },
      {
        id: "so-yr-missed",
        name: "Y+R [🛑] - [“Do You Understand”] 🔴",
        description: "When Missed, Star Platinum does a strong inhale that pulls in the enemy.\n\nDamage: 0.0 | CD: 15s\nTags: True Stun (0.85s) | Guardable | Dodge Bypass | Enemy Pull | Knockback Cancel | COMBO EXTENDER/MIXUP | SEMI MID\nResolve Cost: 0 | Resolve Gain: 0",
        videoSrc: "https://youtu.be/R8dzW4BOffI?t=77"
      },
      {
        id: "so-yre-brutal",
        name: "Y+R+E - [Brutal Beatdown] 🔴",
        description: "When used, Star Platinum comes out and does a swift combo of attacks leading to an uppercut hit before throwing them away from their legs.\n\nDamage: 2.1 + X | CD: 15s\nTags: Knockback+Soft Ragdoll | Guardable | Counter Bypass | COMBO ENDER/EXTENDER | CLOSE RANGE | AUTO STAND SUMMON\nResolve Cost: 0 | Resolve Gain: 1+X | Style Rank Requirement: C+",
        videoSrc: "https://youtu.be/ItkvDX-Q0E8?t=486"
      },
      {
        id: "so-y-knockout",
        name: "Y [✴️] - [“Knockout!”] 🔴",
        description: "Star Platinum appears in front of the enemy and grabs them before slamming them vertically to the ground.\n\nDamage: 13.3 (-10% per 10 studs past 20 stud range,limit=70) | CD: 15s\nTags: Knockback+Soft Ragdoll | Guardable | Dodge Bypass | COMBO ENDER/EXTENDER | MID + RANGE\nResolve Cost: 15 | Resolve Gain: 0",
        videoSrc: "https://youtu.be/UlejUTQhFkw?t=1030"
      },
      {
        id: "so-h-platinum-fists",
        name: "H - [Platinum Fists] 🔴",
        description: "Star Platinum engulfs the user’s arms partially, acting as a damage, defence and attack speed buff, any move in the stand’s moveset used will end this mode. This mode can be toggled on and off freely.\n\nDamage: Null | CD: 10s\nTags: Move Buff | PASSIVE BUFFER | RANGE IRRELEANT\nResolve Cost: 20 + 5/s | Resolve Gain: 0 | Style Rank Requirement: B+",
        videoSrc: "https://youtu.be/vjrJTTPZ62o?t=345"
      }
    ],
    awakeningMoves: [
      {
        id: "awk-m2-crushing-grip",
        name: "M2 - [Crushing Grip] 🔴",
        description: "Star Platinum grabs the opponent and throws them away with one arm.\n\nDamage: 14.2 | CD: 10s\nTags: Guardable | Knockback (Soft) | COMBO ENDER | CLOSE RANGE | STAND POSITIONABLE\nResolve Cost: 0 | Resolve Gain: 6",
        videoSrc: "https://youtu.be/tQcAkIOVWd0?si=smEF8hGuG8k32g8K&t=539"
      },
      {
        id: "awk-m2x-crushing-rage",
        name: "M2+X (Before throw) - [Crushing Rage] 🔴",
        description: "Star Platinum grabs the opponent and slams them on the ground before tossing them away with one arm.\n\nDamage: 17.2 + 3.2 + (Torso Damage) | CD: 10s\nTags: Guardable | Knockback | Soft Ragdoll | COMBO ENDER | CLOSE RANGE | STAND POSITIONABLE\nResolve Cost: 0 | Resolve Gain: 6",
        videoSrc: "https://youtu.be/SSyTqS5C8No?t=40"
      },
      {
        id: "awk-m2xc-crushing-fury",
        name: "M2+X+C (Before throw) - [Crushing Fury] 🔴",
        description: "Star Platinum grabs the opponent and slams them on the ground, dragging them on the floor and throwing them into the air.\n\nDamage: 17.2 + 3.2 | CD: 10s\nTags: Guardable | Knockback | Soft Ragdoll | COMBO ENDER | CLOSE RANGE | STAND POSITIONABLE\nResolve Cost: 0 | Resolve Gain: 6",
        videoSrc: "https://youtu.be/SSyTqS5C8No?t=60"
      },
      {
        id: "awk-r-star-breaker",
        name: "R [♦️] - [Star Breaker] 🔴",
        description: "This move loses the charged variant, however, for every 2 seconds this is held, the move’s power is increased by 50%. Similar props to base R.\n\nDamage: 20.0 + (Skull Damage) | CD: 18s\nTags: Guard Break | True Follow-Up | Ragdoll | Heavy Knockback | Hyper Armor | Hyper Armor Crash | Heavy Parriable | Uncancellable | COMBO ENDER | CLOSE RANGE",
        videoSrc: ""
      },
      {
        id: "awk-x-lightspeed-impact",
        name: "X [3nd 🟥] [🛡️] - [Lightspeed Impact] 🔴",
        description: "Star Platinum blitzes out for a powerful lightspeed punch to the opponent’s skull, knocking them far away from the impact. Even if missed, the pressure from the wind acts as a projectile that shoots out. (New Fourth and final charge of mach impact).\n\nDamage: 40.4 | CD: 20s\nTags: Heavy Knockback+Ragdoll | True Guard Bypass | Rebound | COMBO ENDER | MID RANGE + SEMI-MID RANGE | STAND POSITIONABLE\nResolve Cost: 15 | Resolve Gain: 5 | Style Rank Requirement: B+ | Endlag: 0.8s",
        videoSrc: "https://youtu.be/lpfIu6ZN15Y?t=276&si=_8F2HqE2wYy1OXFR",
        videos: [
          {
            src: "https://youtu.be/gRts1GZeBy4?t=31",
            label: "REF2"
          }
        ]
      },
      {
        id: "awk-h-timestop",
        name: "H - [“Star Platinum!”] 🟣",
        description: "Star Platinum uses its new found power to stop the flow of time down to a standstill. By pressing H again at any point in the timestop, the user can pre-emptively end the ability. And by pressing H during another timestop, a player can move as well, if the player stops moving or stands still their “countdown” for how long they move in ts is paused. If a player’s timestop extends beyond another’s timestop’s duration. The player simply outlast the other’s timestop. More features: see the linked doc (More Features).\n\nCD: 30s (-10s for each second cut short) | Cost: 50% Stand Endurance/s\nTags: True Stun | Hyper Armor | SPECIAL MOVE [PARTIAL CUTSCENE] | AOE (HYPER LARGE SCALE) | UTILITY\nResolve Requirement: 25 | Resolve Gain Reduction: 50% | Style Rank Requirement: A+",
        videoSrc: "https://youtu.be/pSa0eV9O5oQ?t=2",
        videos: [
          {
            src: "https://www.youtube.com/shorts/FZtC52z8XRo?t=8&feature=share",
            label: "ANIM2"
          },
          {
            src: "https://youtu.be/tmMnf2CIMg0?t=24",
            label: "Utility"
          },
          {
            src: "https://docs.google.com/document/d/1E9KIOD-EWSJhtWT_VTRaGNbri5kxHTVkToBgDoRopH0/edit?tab=t.6jqm9xfj4qb2",
            label: "More Features"
          }
        ]
      },
      {
        id: "awk-hm2-grab",
        name: "H+M2/LMB - [Grab] 🔴",
        description: "Star Platinum simply grabs the opponent, clicking again throws them.\n\nDamage: 5.0 | CD: 10s\nTags: Grab | Ragdoll+Knockback | Guardable | GRAB | CLOSE RANGE\nResolve Cost: 0 | Resolve Gain: 0 | Endlag: 0.15s",
        videoSrc: "https://youtu.be/Gb36vi3tY-A?si=Njcbi-_SOvjUFQh6&t=22"
      },
      {
        id: "awk-g-neo-stardust-smash",
        name: "(G [♦️]) + G [🔳] - [Neo Stardust Smash] 🔴",
        description: "Star Platinum does a charged ground slam, if pressed again at the right time, the immense strength will cause another shockwave to erupt, as a stronger impact.\n\nDamage: 31.3 + 19.9 (shockwave) | CD: 23s\nTags: Follow-up | Guardable | Stun (First 2 hits) | Bypass Getup I-Frames | Grounded Bypass | Hyper Armor | Trip Ragdoll (final hit) | Dodge Bypass | Stage Destruction | COMBO EXTENDER | AOE (MID [DIRECT]) | MID+ SCALE [SHOCKWAVES])\nResolve Cost: 0 | Resolve Gain: 2+2+5 | Style Rank Requirement: B+",
        videoSrc: "https://youtu.be/mEnYIPJUfpo?t=164"
      },
      {
        id: "awk-gm2-meteor-launch",
        name: "G+M2 - [Meteor Launch] 🔴",
        description: "After slamming the floor, Star Platinum punches the floor again for a giant, spiked boulder to flip out from the ground. The stand then holds it and charges up to throw it a far distance.\n\nDamage: 44.2 | CD: 25s\nTags: True Guard Bypass | Counter Bypass | I-Frame Charge Up | Bypass Getup I-Frames | Insta Stand Crash | Ragdoll + Hyper Armor Bypass | Knockback + Ragdoll | Dodge Bypass | Grounded Bypass | COMBO ENDER / HEAVY PROJECTILE | MID RANGE | STAND POSITIONABLE\nResolve Cost: 0 | Resolve Gain: 20",
        videoSrc: "https://www.youtube.com/watch?v=-HgxuDuMKto",
        hasFinisher: true,
        finisherDescription: "G+M2 - [Meteor Launch] Finisher: Non-Cutscene. The victim just splats in blood upon impact.\n\nHP Required: >50hp",
        finisherVideoSrc: "https://youtu.be/443STqSgtfA?t=206"
      },
      {
        id: "awk-y-keep-change",
        name: "Y [🟥] - [“And Keep The Damn Change!”] 🔴",
        description: "Star Platinum punches the enemy, if hit successfully (The screen ui fade out as a zoom screen appears), the stand does a long, extensive barrage of punches, with stronger individual punches in-between.\n\nDamage: 5.2 + 0.7*15 + 4.3 + 6.2 + 0.5*20 + 9.2 + (Torso Damage) = 45.4 | CD: 30s\nTags: Guardable | Counter Bypass | Grab | Hyper Armor | Heavy Knockback + Ragdoll | COMBO ENDER [SUPER] | EXTENDED CLOSE RANGE | STAND POSITIONABLE\nResolve Cost: 20 | Resolve Gain: 0 | Style Rank Requirement: BB+",
        videoSrc: "https://youtu.be/aR8q48ZA-7c?t=50",
        hasFinisher: true,
        finisherDescription: "Y [🟥] - [Platinum Fists] Finisher: Cutscene. When the first hit lands, instead of the usual move, you instead get a cutscene resembling that of the Stand Proud outro, inclusive of the background. The only change is, coming down to the end of the barrage, we see a victim shot of the victim getting barraged, it cuts back to the user and Star Platinum about to punch together (Ref 1) and the glass crack effect stays the same with some impact once the cutscene ends. Once the cutscene is done the victim is flown away (Ref 2).\n\nHP Required: >50hp",
        finisherVideoSrc: "https://youtu.be/4U1fZBWMR8k?t=107",
        finisherVideos: [
          {
            src: "https://youtu.be/dOQWNEv4_6U?t=73",
            label: "Ref 2"
          }
        ]
      },
      {
        id: "awk-hy-ora-ora",
        name: "H+Y [🟥] - [“Ora Ora Ora!”] 🔴",
        description: "In timestop, the move changes to a quick partial cutscene of Star Platinum instead uppercutting the enemy and doing a knuckle crack before a swift barrage to the opponent and a finishing blow where the user moves nonchalantly to dodge the flying victim and writes a receipt and throws it before turning away.\n\nDamage: XX.XX | CD: 30s\nTags: Guardable | Counter Bypass | Grab | Hyper Armor | Heavy Knockback + Ragdoll | COMBO ENDER [SUPER + MINI CUTSCENE] | CLOSE RANGE\nResolve Cost: 20 | Resolve Gain: 0 | Style Rank Requirement: BB+",
        videoSrc: ""
      },
      {
        id: "awk-c-crusading-comet",
        name: "C - [Crusading Comet] 🔴",
        description: "The user and star platinum rams a short distance, knocking away anyone in their path.\n\nDamage: 17.2 | CD: 19s\nTags: Guard Break | Counter Bypass | Hyper Armor | Light Parriable | Hyper Armor Bypass | Knockback + Soft Ragdoll | Dodge Bypass | Grounded Bypass | COMBO EXTENDER | SEMI-MID RANGE | STAND POSITIONABLE\nResolve Cost: 0 | Resolve Gain: 7 | Endlag: 0.55s (if missed)",
        videoSrc: "https://youtu.be/TMtfCOroYWw?si=lr3ENsfk0fZgHOfy&t=51",
        videos: [
          {
            src: "https://youtu.be/SSyTqS5C8No?t=56",
            label: "REF2"
          },
          {
            src: "https://youtu.be/nTqGQ6zb7pE?list=PLIzIKYQOGaRfJnQYlcjJHJPT0at-vzzpS&t=18",
            label: "REF3"
          }
        ]
      },
      {
        id: "awk-c-run-up",
        name: "C [▶️/🟥] - [Crusading Comet] 🔴",
        description: "The user readies up and does a run up that’s quick, before using Star Platinum’s legs to go faster. Then if anyone is caught, the user grabs them and holds them with Star Platinum’s Arms in front before finally jumping and throwing the victim to the floor.\n\nDamage: 13.2 (Grab) + 8.2 (Throw) | CD: 19s\nTags: Guard Bypass (Active) | Grab | Hyper Armor Charge Up | Heavy Parriable | Insta Stand Crash | Hyper Armor Bypass | Knockback + Ragdoll | Dodge Bypass | Grounded Bypass | COMBO EXTENDER | LONG RANGE\nResolve Cost: 0 | Resolve Gain: 3+2 | Style Rank Requirement: B+ | Endlag: 0.6s (if missed)",
        videoSrc: "https://youtu.be/tMspeUifEJU?t=154",
        videos: [
          {
            src: "https://youtu.be/tQcAkIOVWd0?t=1",
            label: "Throw"
          }
        ]
      },
      {
        id: "awk-cg-destructive-rage",
        name: "C [▶️/🟥]+G - [Destructive Rage] 🔴+🟣",
        description: "After the throw, the user aims a ground slam punch at the tumbling victim. After that punch a short button qte will play where the player can do 2 extra punches to the victim, bouncing back up in the air slightly after each one (So left side, right side, then the centre). If all 3 are successful, a short cutscene will play of the user flash-warpping behind the victim and doing a final punch to the victim’s back.\n\nDamage: 17*3 + (final hit) 25.9 + (Torso Damage) | CD: 30s | Cost: 20% Stand Endurance\nTags: Grab Follow Up | Heavy Knockback+Ragdoll | Guard Bypass (Active) | Heavy Parriable | Insta Stand Crash | Hyper Armor Bypass | Dodge Bypass | Grounded Bypass | COMBO ENDER\nResolve Cost: 0 | Resolve Gain: 3+2 | Style Rank Requirement: BB+",
        videoSrc: "https://youtu.be/4LMrOMXvJ_g?t=6",
        videos: [
          {
            src: "https://youtu.be/FSPxigecECE?t=33",
            label: "Ref 2"
          },
          {
            src: "https://youtu.be/soyMVOxsy1Q?t=219",
            label: "Final Hit"
          }
        ],
        hasFinisher: true,
        finisherDescription: "C [🟥]+G - [Destructive Rage] Finisher: Cutscene Ender. The final punch is seen breaking the victim’s ribs, then zooms out dramatically to show the entire skeleton fracturing with the impact frame cracking up entirely. Then the body is seen being launched miles away.\n\nHP Required: >80hp",
        finisherVideoSrc: ""
      },
      {
        id: "awk-fh-no-pity",
        name: "F+H [⚠️] - [“I feel no pity for you at all…”] 🟣",
        description: "If triggered, The user briefly stops time and appears behind the victim, gripping their shoulder. Star platinum then shatters the victim’s shins before appearing in front the victim to deliver a gut punch that sends them flying away. If missed, Star Platinum a fist swipe and you lose 75% guard bar.\n\nDamage: 6.2 + 15.1 + (Leg Damage) . 12.3 if missed | CD: 25s + 3s Guard CD | Cost: 40% Stand Endurance\nTags: Ragdoll + Knockback | True Guard Break | Melee Counter | Missed > Stun + Push-Back | COMBO ENDER [MINI CUTSCENE + Counter] | SEMI-MID RANGE\nResolve Cost: 20 (1 bar) | Resolve Gain: 0 | Style Rank Requirement: BB+ | Endlag: 0.35s",
        videoSrc: "https://youtu.be/soyMVOxsy1Q?t=96",
        videos: [
          {
            src: "https://youtu.be/_t79LEXcVwM?t=65",
            label: "REF2"
          }
        ]
      },
      {
        id: "awk-x-ora-strike",
        name: "X [⏩] - [Ora Strike] 🔴",
        description: "As the user flashsteps, Star Platinum has already prepared a skull crushing punch to knock the victim away.\n\nDamage: 18.5 | CD: 12s\nTags: Standing Knockback | Guardable | Stun (0.35s) | COMBO EXTENDER | SEMI-MID RANGE\nResolve Cost: 0 | Resolve Gain: 8 | Endlag: 0.3s",
        videoSrc: "",
        hasFinisher: true,
        finisherDescription: "X [⏩] - [Ora Strike] Finisher: Cutscene Ender. The punch sends the victim flying as the user and Star Platinum swiftly follow up for a quick combo of punches, ending with a final one to the skull.\n\nHP Required: >20hp",
        finisherVideoSrc: "https://youtu.be/iaCCJK-lgpg?t=27"
      },
      {
        id: "awk-z-stardust-showdown",
        name: "Z - [Stardust Showdown] 🔴+🟡",
        description: "Star Platinum strikes the opponent as the camera pans to cutscene mode. The stand then delivers a series of punches to the victim before its final strike, which sends them flying away.\n\nDamage: 10.0 + 2*49 + 42 | CD: 45s\nTags: Guard Bypass (Active) | Counter Bypass | Hyper Armor Charge Up | Parriable | Insta Stand Crash | Hyper Armor Bypass | Heavy Knockback + Ragdoll | Dodge Bypass | COMBO ENDER [ULTIMATE & CUTSCENE] | CLOSE RANGE+\nResolve Cost: 40 (2 Bars) | Resolve Gain: 0 | Style Rank Requirement: SS+ | Endlag: 0.85s",
        videoSrc: "https://youtu.be/fa6uNxOPMM8?t=44",
        hasFinisher: true,
        finisherDescription: "Z - [Stardust Showdown] Finisher: Cutscene. The initial strike sends the opponent tumbling away, the scene is switched to Cairo's roads as we see the victim imitating Dio (Ref 1). The cutscene basically plays out similar to the OVA at first, with the victim about to attack right before the beatdown. The beatdown ends with Star Platinum charging up his fist (Ref 2) to deliver the strongest skull punch it can throw out (Ref 3), breaking the cutscene and ending the finisher with the victim flying away.\n\nHP Required: >150hp",
        finisherVideoSrc: "https://youtu.be/_CNrNQjWGHI?t=282",
        finisherVideos: [
          {
            src: "https://youtu.be/UlejUTQhFkw?t=983",
            label: "Ref 2"
          },
          {
            src: "https://youtu.be/PaCQ7pqESWA?t=7",
            label: "Ref 3"
          }
        ]
      },
      {
        id: "awk-hz-time-stands-still",
        name: "H+Z - [“While Time Stands Still”] 🔴+🟡",
        description: "Similar to jump force’s beatdown, however without the timestop at the start. This move will extend the timestop, however, does not grant immunity to endurance fatigue. When the beatdown is finished, time will automatically resume.\n\nDamage: 125.0 | CD: 45s\nTags: Guard Bypass (Active) | Counter Bypass | Hyper Armor Charge Up | Parriable | Insta Stand Crash | Hyper Armor Bypass | Heavy Knockback + Ragdoll | Dodge Bypass | Auto Timestop Ender | COMBO ENDER [ULTIMATE & CUTSCENE] | CLOSE RANGE+\nResolve Cost: 40 (2 Bars) | Resolve Gain: 0 | Style Rank Requirement: SSS+ | Endlag: 0.85s",
        videoSrc: "https://youtu.be/sPzXhF_-npA?t=2"
      },
      {
        id: "awk-j-supernova-strike",
        name: "J - [Supernova Strike] 🔴",
        description: "Star Platinum charges up its strongest punch (starting at 100 gigatons). Upon impact the player will be met with a button mash that increases in power by 50 gigatons. Depending on how many times the button is mashed in the 3 second window of the punch connecting with the victim. This move has 4 charges: Charged (0-6 clicks), Super Charged (6-12 clicks), Hyper Charged (12-18 clicks) and Neo Charged (18 clicks).\n\nDamage: [Base] 55.9 [Charged] 85.9 [Super] 115.9 [Ultra] 185.9 (All + Skull Damage) | CD: 80s, 40s if missed\nTags: True Guard Bypass | Counter Bypass | Hyper Armor | Heavy Parriable | Insta Stand Crash | Hyper Armor Bypass | Extreme Knockback + Ragdoll | True Damage | Dodge Bypass | COMBO ENDER [ULTIMATE & NON-CUTSCENE] | CLOSE RANGE+ | STAND POSITIONABLE\nResolve Cost: 40 (2 Bars) | Resolve Gain: 0 | Style Rank Requirement: SSS+ | Endlag: 0.65s",
        videoSrc: "https://youtu.be/F_hlkmjRZ_Q?t=19",
        videos: [
          {
            src: "https://www.youtube.com/watch?v=gqbl_hsQaH4",
            label: "REF2"
          },
          {
            src: "https://youtu.be/X3Yy9153Vvw?si=19owV8Q6OnZPyFON&t=339",
            label: "REF3"
          }
        ],
        hasFinisher: true,
        finisherDescription: "J - [Supernova Strike] Finisher: Cutscene. (Only activates with Neo Charge) The first blow knocks the victim and they fall to their knees. The stand holds the victim’s head and then downward hooks them with a 2000 gigaton punch. As the victim is laying on the floor, Star Platinum charges up (Ref 1, Ref 2) from 1000, hitting all the thousands up to 100,000 gigatons and unleashes a punch to the user’s torso (impact frame from ribs then a sudden zoom out to entire skeleton shattering) and a massive shockwave (Ref 3) surrounds the area (a short zoom out scene to a visible shockwave seen from outer space with the shockwave destroying nearby planets as a result), destroying buildings nearby on the map and knocking away anyone in the vicinity from the wind. The victim is left as a bloody plot on the floor with their body parts scattered.\n\nHP Required: >200hp",
        finisherVideoSrc: "https://youtu.be/QiWToVCPj48?t=187",
        finisherVideos: [
          {
            src: "https://youtu.be/QiWToVCPj48?t=587",
            label: "Ref 2"
          },
          {
            src: "https://youtu.be/jR6sVC5OhTw?si=FsMGPsa9WxyeZE-W&t=16",
            label: "Ref 3"
          }
        ]
      },
      {
        id: "awk-hj-swift-fist",
        name: "H+J [💠] - [Swift Fist] 🔴",
        description: "Star Platinum lunges out and does a straight jab to the opponent. Can be re-casted a total of 5 times with the last one being a mini cutscene and a lot stronger.\n\nDamage: 15.3 | CD: 0s\nTags: Guardable | Standing Knockback | Ragdoll Bypass | Stun | COMBO EXTENDER/ENDER | EXTENDED CLOSE RANGE | STAND POSITIONABLE\nResolve Cost: 0 | Resolve Gain: 5",
        videoSrc: "https://youtu.be/3m-Na1vDyqE?si=cehFlurzeMdtEGkd&t=72"
      }
    ]
  },
  { 
    id: 'the-world', name: 'The World', part: 'Part 3', color: '#F1C232', confirmed: true,
    quote: 'Invincibility, Immortality, STAND POWER!',
    description: "Desc Here", rarity: "Desc Here", standType: "Desc Here", moves: []
  },
  { 
    id: 'silver-chariot', name: 'Silver Chariot', part: 'Part 3', color: '#7CA9DE', confirmed: true,
    quote: 'Bravo OH Bravo!',
    description: "Desc Here", rarity: "Desc Here", standType: "Desc Here", moves: []
  },
  { 
    id: 'hierophant-green', name: 'Hierophant Green', part: 'Part 3', color: '#0DCB74', confirmed: true,
    quote: "It's time for your punishment, baby",
    description: "Desc Here", rarity: "Desc Here", standType: "Desc Here", moves: []
  },
  { 
    id: 'anubis', name: 'Anubis', part: 'Part 3', color: '#70237c', confirmed: true,
    quote: 'No one is stronger than you….use me and kill!',
    description: "Desc Here", rarity: "Desc Here", standType: "Desc Here", moves: []
  },
  { 
    id: 'magicians-red', name: "Magician's Red", part: 'Part 3', color: '#FF3C00', confirmed: true,
    quote: 'Hell 2 U!',
    description: "Desc Here", rarity: "Desc Here", standType: "Desc Here", moves: []
  },
  { 
    id: 'cursed-chariot', name: 'Cursed Chariot', part: 'Part 3', color: '#990000', confirmed: true,
    quote: "You're no match for two master swordsmen combined!",
    description: "Desc Here", rarity: "Desc Here", standType: "Desc Here", moves: []
  },
  { 
    id: 'horus', name: 'Horus', part: 'Part 3', color: '#3CC2FF', confirmed: true,
    quote: 'CRAWWWW!',
    description: "Desc Here", rarity: "Desc Here", standType: "Desc Here", moves: []
  },
  { 
    id: 'hermit-purple', name: 'Hermit Purple', part: 'Part 3', color: '#B651F0', confirmed: true,
    quote: 'OH MY GOD!!',
    description: "Desc Here", rarity: "Desc Here", standType: "Desc Here", moves: []
  },
  { 
    id: 'cream', name: 'Cream', part: 'Part 3', color: '#9c93c5', confirmed: true,
    quote: "One by one, one after the other, I'll scatter your atoms across my void",
    description: "Desc Here", rarity: "Desc Here", standType: "Desc Here", moves: []
  },
  { 
    id: 'emperor-hanged-man', name: 'Emperor + Hanged Man', part: 'Part 3', color: '#BF9000', secondaryColor: '#E7C279', confirmed: true,
    quote: 'Aye Aye Sir!',
    description: "Desc Here", rarity: "Desc Here", standType: "Desc Here", moves: []
  },
  { 
    id: 'shadow-the-world', name: 'Shadow The World', part: 'Part 3', color: '#A83AA6', confirmed: true,
    quote: 'What is it that you truly desire?',
    description: "Desc Here", rarity: "Desc Here", standType: "Desc Here", moves: []
  },

  // --- Part 3: 6 unconfirmed, expected ---
  { 
    id: 'the-fool', name: 'The Fool', part: 'Part 3', color: '#E7C279', confirmed: false,
    quote: "Seems like I can't let a kid who likes dogs die",
    description: "Desc Here", rarity: "Desc Here", standType: "Desc Here", moves: []
  },
  { 
    id: 'justice', name: 'Justice', part: 'Part 3', color: '#CCCCCC', confirmed: false,
    quote: 'Justice Always wins!',
    description: "Desc Here", rarity: "Desc Here", standType: "Desc Here", moves: []
  },
  { 
    id: 'death-13', name: 'Death 13', part: 'Part 3', color: '#4B2FA0', secondaryColor: '#F1C232', confirmed: false,
    quote: 'Lali-Ho',
    description: "Desc Here", rarity: "Desc Here", standType: "Desc Here", moves: []
  },
  { 
    id: 'tower-of-grey', name: 'Tower of Grey', part: 'Part 3', color: '#6FA8DC', confirmed: false,
    quote: 'M A S S A C R E',
    description: "Desc Here", rarity: "Desc Here", standType: "Desc Here", moves: []
  },
  { 
    id: 'sun', name: 'Sun', part: 'Part 3', color: '#E69138', confirmed: false,
    quote: 'THE SUN IS A DEADLY LASER',
    description: "Desc Here", rarity: "Desc Here", standType: "Desc Here", moves: []
  },
  { 
    id: 'geb', name: 'Geb', part: 'Part 3', color: '#3C7DE0', confirmed: false,
    quote: 'I do not fear death, for evil needs a saviour as well',
    description: "Desc Here", rarity: "Desc Here", standType: "Desc Here", moves: []
  },
];

function useStandsByPart(stands: Stand[]): Record<StandPart, Stand[]> {
  return useMemo(() => {
    const map = {} as Record<StandPart, Stand[]>;
    PART_ORDER.forEach((p) => (map[p] = []));
    stands.forEach((s) => {
      if (map[s.part]) map[s.part].push(s);
    });
    return map;
  }, [stands]);
}

// ============================================================================
// DATA LOADING + EDIT MODE
// Viewers: stands load from /data/stands.json (falls back to the built-in
// STANDS array above if that file is missing).
// Owner: visit any page URL with ?edit=1 and enter the password once (?edit=0 turns it off). Edits are
// kept as a draft in this browser only; "Export stands.json" downloads the file
// you then upload to public/data/stands.json in the repo to publish.
// ============================================================================

const DRAFT_KEY = 'bb-stands-draft-v1';

function useStandsData() {
  const [stands, setStandsState] = useState<Stand[]>(STANDS);
  const [editMode, setEditMode] = useState(false);
  const [hasDraft, setHasDraft] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const edit = readEditFlag();
    setEditMode(edit);
    (async () => {
      let base: Stand[] = STANDS;
      try {
        const res = await fetch('/data/stands.json', { cache: 'no-store' });
        if (res.ok) {
          const json = await res.json();
          if (Array.isArray(json) && json.length) base = json as Stand[];
        }
      } catch {
        /* no published file yet, use built-in data */
      }
      if (edit) {
        try {
          const raw = localStorage.getItem(DRAFT_KEY);
          if (raw) {
            const draft = JSON.parse(raw);
            if (Array.isArray(draft) && draft.length) {
              base = draft as Stand[];
              if (!cancelled) setHasDraft(true);
            }
          }
        } catch {
          /* ignore corrupt draft */
        }
      }
      if (!cancelled) setStandsState(groupStandsVariants(base));
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const setStands = (next: Stand[]) => {
    setStandsState(next);
    if (editMode) {
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify(next));
        setHasDraft(true);
      } catch {
        // Storage full (embedded pictures count toward it) or blocked.
        if (!(window as any).__standsDraftWarned) {
          (window as any).__standsDraftWarned = true;
          alert('This draft is too big for the browser to keep. Export data.json now so you don\'t lose your edits.');
        }
      }
    }
  };

  const resetDraft = () => {
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {}
    window.location.reload();
  };

  return { stands, editMode, hasDraft, setStands, resetDraft };
}

const inputCls =
  "w-full bg-[#0b0b0b] border border-dashed border-[#444444] text-[#e6c278] text-sm px-2 py-1.5 font-mono focus:outline-none focus:border-[#c5a059]";
const smallBtnCls =
  "px-3 py-1.5 text-[10px] font-mono uppercase tracking-wider border border-[#444444] text-[#e6c278] bg-[#0b0b0b] hover:border-[#c5a059] transition-colors";

const EditField: React.FC<{ label: string; children: React.ReactNode; className?: string }> = ({
  label,
  children,
  className = "",
}) => (
  <label className={`block ${className}`}>
    <span className="block text-[10px] font-mono uppercase tracking-widest text-[#9a9a9a] mb-1">{label}</span>
    {children}
  </label>
);

// The stand-editing buttons now live in the site-wide edit bar (SiteEditor).
// This component renders nothing itself; it just hands that bar the current
// stand actions while the Stands section is on screen.
const EditBar: React.FC<{
  stands: Stand[];
  hasDraft: boolean;
  onImport: (s: Stand[]) => void;
  onReset: () => void;
  onAdd: () => void;
}> = ({ stands, hasDraft, onImport, onReset, onAdd }) => {
  useEffect(() => {
    registerStandsToolbar({
      hasDraft,
      onAdd,
      onReset: () => {
        if (confirm('Discard your local stands draft and reload the published version?')) onReset();
      },
      onExport: () => {
        const blob = new Blob([JSON.stringify(stands, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'stands.json';
        a.click();
        URL.revokeObjectURL(url);
      },
      onImport: async (file: File) => {
        try {
          const json = JSON.parse(await file.text());
          if (Array.isArray(json)) onImport(json as Stand[]);
          else alert('That file is not a stands.json (expected a list of stands).');
        } catch {
          alert('Could not read that file as JSON.');
        }
      },
    });
  });
  useEffect(() => () => registerStandsToolbar(null), []);
  return null;
};

// ============================================================================
// SHARED CODEX BOX
// ============================================================================

const CodexBox: React.FC<CodexBoxProps> = ({
  title,
  subtitle,
  badge,
  children,
  accentColor = "border-[#2a2a2a] hover:border-[#c5a059]",
  className = "",
}) => {
  return (
    <FadeScaleIn className={className}>
      <Tilt className={`group relative bg-[#080808] border ${accentColor} transition-all duration-300 hover:shadow-[0_0_25px_rgba(197,160,89,0.18)] p-6 rounded-sm overflow-hidden h-full`}>
        <div className="absolute top-0 left-0 w-full h-[2px] bg-gradient-to-r from-transparent via-[#c5a059]/40 to-transparent group-hover:via-[#c5a059] transition-all duration-500" />

        {(title || badge) && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4 pb-3 border-b border-[#2a2a2a] group-hover:border-[#444444] transition-colors">
            <div>
              <h4 className="text-xl md:text-2xl font-['Gilda_Display',serif] text-[#e6c278] group-hover:text-white transition-colors tracking-wide">
                {title}
              </h4>
              {subtitle && <span className="text-xs font-mono text-[#9a9a9a] block mt-0.5">{subtitle}</span>}
            </div>
            {badge && (
              <span className="self-start sm:self-auto bg-[#101010] text-[#e6c278] border border-[#444444] group-hover:border-[#d9181b] text-xs font-mono px-2.5 py-1 transition-colors">
                {badge}
              </span>
            )}
          </div>
        )}
        {children}
      </Tilt>
    </FadeScaleIn>
  );
};

// ============================================================================
// HEXAGON HONEYCOMB GRID
// ============================================================================

const HEX_GRID_STYLES = `
.hexcomb { --hex-w: 168px; --hex-h: calc(var(--hex-w) * 1.1547); }
@media (max-width: 1024px) { .hexcomb { --hex-w: 132px; } }
@media (max-width: 640px)  { .hexcomb { --hex-w: 100px; } }
@media (max-width: 420px)  { .hexcomb { --hex-w: 78px; } }

.hexcomb .hex-row { display: flex; }
.hexcomb .hex-row + .hex-row { margin-top: calc(var(--hex-h) * -0.25); }
.hexcomb .hex-row-offset { margin-left: calc(var(--hex-w) / 2); }

.hexcomb .hex-tile {
  width: var(--hex-w);
  height: var(--hex-h);
  flex-shrink: 0;
  position: relative;
}

.hexcomb .hex-clip {
  clip-path: polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%);
}

.typewriter-text {
  display: inline-block;
  overflow: hidden;
  white-space: nowrap;
  width: 0;
  transition: width 0.5s steps(20, end);
}

.hex-tile:hover .typewriter-text,
.hex-tile:focus-visible .typewriter-text {
  width: 100%;
}
`;

const StandHex: React.FC<{ stand: Stand; onSelect: (s: Stand) => void; i?: number }> = ({ stand, onSelect, i = 0 }) => {
  return (
    <button
      type="button"
      onClick={() => onSelect(stand)}
      aria-label={`Open ${stand.name} — ${stand.confirmed ? 'confirmed' : 'unconfirmed'}`}
      className={`hex-tile bb-hex-in group outline-none transition-[filter] duration-300 hover:z-20 focus-visible:z-20 hover:drop-shadow-[0_0_18px_var(--stand-glow)] focus-visible:drop-shadow-[0_0_18px_var(--stand-glow)] ${
        stand.confirmed ? '' : 'opacity-[0.72]'
      }`}
      style={{ ['--stand-glow' as any]: stand.color, ['--i' as any]: i }}
    >
      <span
        className="hex-clip absolute inset-0 bg-[#181818] transition-colors duration-300 group-hover:bg-[var(--stand-glow)] group-focus-visible:bg-[var(--stand-glow)]"
      />
      <span className="hex-clip absolute inset-[2.5px] bg-[#0a0a0a] flex flex-col items-center justify-center transition-transform duration-300 group-hover:scale-[1.04]">
        
        {/* NEW FULL HEXAGON PFP - Updates conditionally if individual src is given */}
        <img 
          src={stand.pfpSrc || `INSERT STAND PFP HERE/${stand.id}.png`} 
          alt={`${stand.name} Profile`}
          className="absolute inset-0 w-full h-full object-cover opacity-[0.85] group-hover:opacity-100 transition-opacity duration-300"
        />
        
        {/* INVISIBLE TEXT CONTAINER WITH BACKGROUND BOX AND TYPEWRITER REVEAL */}
        <div className="absolute z-10 opacity-0 group-hover:opacity-100 transition-opacity duration-300 bg-[#080808]/90 border border-[var(--stand-glow)] px-3 py-1 flex items-center justify-center shadow-lg">
          <span className="font-['Cormorant_Upright',serif] text-[10px] sm:text-xs font-bold text-center leading-tight text-white typewriter-text">
            {stand.name}
          </span>
        </div>
        
        {!stand.confirmed && <HelpCircle className="absolute bottom-2 w-4 h-4 text-[#9a9a9a] z-10 drop-shadow-md" />}
      </span>
    </button>
  );
};

const PartHexSection: React.FC<{ part: StandPart; stands: Stand[]; onSelect: (s: Stand) => void }> = ({
  part,
  stands,
  onSelect,
}) => {
  const PER_ROW = 6;
  const rows: Stand[][] = [];
  for (let i = 0; i < stands.length; i += PER_ROW) rows.push(stands.slice(i, i + PER_ROW));

  return (
    <FadeScaleIn className="mb-20">
      <div className="flex items-center gap-4 mb-10">
        <span className="h-px flex-1 bg-[#2a2a2a]" />
        <h3 className="text-xl md:text-2xl font-['Cormorant_Upright',serif] font-bold uppercase tracking-[0.3em] text-[#e6c278] whitespace-nowrap text-center">
          {part}
          <span className="block sm:inline text-[#9a9a9a] text-[11px] sm:text-sm tracking-widest font-mono normal-case sm:ml-3">
            {PART_TITLES[part]}
          </span>
        </h3>
        <span className="h-px flex-1 bg-[#2a2a2a]" />
      </div>

      {stands.length === 0 ? (
        <div className="border border-dashed border-[#2a2a2a] bg-[#080808]/60 py-14 text-center">
          <Lock className="w-5 h-5 text-[#3a3a3a] mx-auto mb-3" />
          <p className="font-mono text-xs uppercase tracking-widest text-[#666666]">
            Archive Pending — No Stands Logged For This Part Yet
          </p>
        </div>
      ) : (
        <div className="hexcomb flex flex-col items-center overflow-x-auto pb-4">
          <style>{HEX_GRID_STYLES}</style>
          <div className="pt-2">
            {rows.map((row, rIdx) => (
              <div key={rIdx} className={`hex-row ${rIdx % 2 === 1 ? 'hex-row-offset' : ''}`}>
                {row.map((stand, cIdx) => (
                  <StandHex key={stand.id} stand={stand} onSelect={onSelect} i={rIdx * PER_ROW + cIdx} />
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </FadeScaleIn>
  );
};

// ============================================================================
// MOVE CARD COMPONENT
// Wide codex-style card: key badge + name header, "What it does" on the left,
// video on the right. Parses the existing move strings (name + description with
// Damage / CD / Tags / Heat lines) so no data changes are required.
// Optional per-move overrides on Move: blockable, parryable, armor.
// ============================================================================

interface MoveEditHandlers {
  onChange: (m: Move) => void;
  onDelete: () => void;
  onShift: (dir: -1 | 1) => void;
  onTransfer: (to: MoveKit) => void;
}

const stripCites = (s: string) => (s || '').replace(/\[cite:[^\]]*\]/g, '').trim();

const MOVE_ICON = '[\\u{1F534}\\u{1F535}\\u{1F7E0}-\\u{1F7EB}]';
const MOVE_ICON_TAIL = new RegExp(`(?:\\s*(?:${MOVE_ICON}|\\+))+\\s*$`, 'u');
const STAT_LINE =
  /^(Damage|CD|Cost|Heat Cost|Heat Gain|Heat Requirement|Heat Gain Reduction|Resolve Cost|Resolve Gain|Resolve Requirement|Resolve Gain Reduction|Endlag|Tags)\s*:/i;

interface ParsedHead {
  key: string;
  mods: string[];
  stance?: string;
  title: string;
  icons: string;
}

function parseMoveName(raw: string): ParsedHead {
  let s = stripCites(raw);
  let stance: string | undefined;
  const st = s.match(/^\[([^\]]+)\]\s+(?=\S.* - )/);
  if (st) {
    stance = st[1];
    s = s.slice(st[0].length);
  }
  let icons = '';
  const tail = s.match(MOVE_ICON_TAIL);
  if (tail && tail[0].trim()) {
    icons = tail[0].replace(/\s+/g, '');
    s = s.slice(0, tail.index).trim();
  }
  const idx = s.indexOf(' - ');
  let left = idx >= 0 ? s.slice(0, idx) : '';
  let right = idx >= 0 ? s.slice(idx + 3) : s;
  const mods: string[] = [];
  left = left
    .replace(/\[([^\]]*)\]/g, (m, inner) => {
      if (/^[A-Za-z\-\s]{2,}$/.test(inner)) return m; // word brackets like [SPACE] stay in the key
      mods.push(inner.trim());
      return '';
    })
    .replace(/\s*\+\s*/g, '+')
    .replace(/\s+/g, ' ')
    .trim();
  right = right.trim();
  const wrapped = right.match(/^\[(.*)\]$/);
  if (wrapped) right = wrapped[1];
  return { key: left, mods, stance, title: right, icons };
}

interface ParsedBody {
  prose: string;
  stats: [string, string][];
  tags: string[];
}

// ----------------------------------------------------------------------------
// Description model
// A move description is prose followed by stat lines (Damage | CD, Tags, Cost…).
// parseDesc splits it so the editor can change the prose / one stat at a time and
// serializeDesc writes it back in the same layout. Nothing else in the data changes.
// ----------------------------------------------------------------------------
type StatLine = { kind: 'stats'; pairs: [string, string][] } | { kind: 'tags'; tags: string[] };
interface DescModel {
  prose: string;
  lines: StatLine[];
}

function parseDesc(raw: string): DescModel {
  const prose: string[] = [];
  const lines: StatLine[] = [];
  for (const line of stripCites(raw).split('\n')) {
    const t = line.trim();
    if (!t) {
      prose.push('');
      continue;
    }
    if (STAT_LINE.test(t)) {
      if (/^Tags\s*:/i.test(t)) {
        lines.push({ kind: 'tags', tags: t.replace(/^Tags\s*:\s*/i, '').split(/\s*\|\s*/).filter(Boolean) });
      } else {
        const pairs: [string, string][] = [];
        t.split(/\s*\|\s*/).forEach((part) => {
          const i = part.indexOf(':');
          if (i > 0) pairs.push([part.slice(0, i).trim(), part.slice(i + 1).trim()]);
        });
        lines.push({ kind: 'stats', pairs });
      }
    } else {
      prose.push(line);
    }
  }
  return { prose: prose.join('\n').replace(/\n{3,}/g, '\n\n').trim(), lines };
}

function serializeDesc(m: DescModel): string {
  const out = m.lines
    .map((l) =>
      l.kind === 'tags'
        ? l.tags.length
          ? `Tags: ${l.tags.join(' | ')}`
          : ''
        : l.pairs.map(([k, v]) => `${k}: ${v}`).join(' | ')
    )
    .filter(Boolean);
  return [m.prose.trim(), out.join('\n')].filter(Boolean).join('\n\n');
}

const cloneLines = (lines: StatLine[]): StatLine[] =>
  lines.map((l) => (l.kind === 'tags' ? { kind: 'tags', tags: [...l.tags] } : { kind: 'stats', pairs: l.pairs.map(([k, v]) => [k, v] as [string, string]) }));

// Set the value of the first stat whose key matches; add it to the last stat line if it isn't there yet.
function setStat(m: DescModel, match: (k: string) => boolean, addKey: string, value: string): DescModel {
  const lines = cloneLines(m.lines);
  for (const l of lines) {
    if (l.kind !== 'stats') continue;
    const p = l.pairs.find(([k]) => match(k));
    if (p) {
      p[1] = value;
      return { ...m, lines };
    }
  }
  const last = [...lines].reverse().find((l) => l.kind === 'stats');
  if (last && last.kind === 'stats') last.pairs.push([addKey, value]);
  else lines.push({ kind: 'stats', pairs: [[addKey, value]] });
  return { ...m, lines };
}

function removeStat(m: DescModel, match: (k: string) => boolean): DescModel {
  const lines = cloneLines(m.lines).map((l) =>
    l.kind === 'stats' ? { ...l, pairs: l.pairs.filter(([k]) => !match(k)) } : l
  );
  return { ...m, lines: lines.filter((l) => l.kind === 'tags' || l.pairs.length > 0) };
}

function setTags(m: DescModel, tags: string[]): DescModel {
  const lines = cloneLines(m.lines);
  const idx = lines.findIndex((l) => l.kind === 'tags');
  if (idx >= 0) {
    if (tags.length) lines[idx] = { kind: 'tags', tags };
    else lines.splice(idx, 1);
  } else if (tags.length) {
    // keep Tags between the Damage/CD line and the cost line, like the existing data
    const firstStats = lines.findIndex((l) => l.kind === 'stats');
    lines.splice(firstStats >= 0 ? firstStats + 1 : lines.length, 0, { kind: 'tags', tags });
  }
  return { ...m, lines };
}

const COST_RE = /^(?:heat|resolve) cost$/i;
const REQ_RE = /^(?:heat|resolve) requirement$/i;
// Heat is called Resolve now. Old data still says Heat, so it's relabelled on display.
const resolveLabel = (k: string) => k.replace(/^heat\b/i, 'Resolve');

function parseMoveBody(raw: string): ParsedBody {
  const d = parseDesc(raw);
  const stats = d.lines.flatMap((l) => (l.kind === 'stats' ? l.pairs : []));
  const tagLine = [...d.lines].reverse().find((l) => l.kind === 'tags');
  return { prose: d.prose, stats, tags: tagLine && tagLine.kind === 'tags' ? tagLine.tags : [] };
}

// Name = "[stance] KEY [mods] - [Title] 🔴". The editor edits the left part and the title
// separately and glues them back together without touching anything else.
function splitName(raw: string) {
  const idx = raw.indexOf(' - ');
  const left = idx >= 0 ? raw.slice(0, idx) : '';
  let right = idx >= 0 ? raw.slice(idx + 3) : raw;
  let icons = '';
  const tail = right.match(MOVE_ICON_TAIL);
  if (tail && tail[0].trim() && tail.index !== undefined) {
    icons = tail[0];
    right = right.slice(0, tail.index);
  }
  const t = right.trim();
  const wrapped = /^\[(.*)\]$/.test(t);
  return { left, title: wrapped ? t.slice(1, -1) : t, wrapped, icons };
}

function joinName(p: { left: string; title: string; wrapped: boolean; icons: string }) {
  const t = p.wrapped ? `[${p.title}]` : p.title;
  return `${p.left ? `${p.left} - ` : ''}${t}${p.icons}`;
}

const EXTRA_BLOCK_PROPS = [
  'Block Break',
  'Block Bypass (Passive)',
  'Block Bypass (Semi Active)',
  'Block Bypass (Active)',
  'True Block Break',
  'True Block Bypass',
] as const;

function deriveProps(tags: string[], move: Move, useOverrides: boolean) {
  const clean = tags.map((t) => t.replace(/\[[^\]]*\]/g, '').trim());
  const has = (re: RegExp) => clean.some((t) => re.test(t));
  const autoBlock = has(/guardable|guard break/i) && !has(/guard[-\s]?bypass/i);
  const autoParry = has(/parri(able|yable)/i) && !has(/un-?parri/i);
  let autoArmor = 'None';
  for (const t of clean) {
    const m = t.match(/(hyper|super|regular)\s+armou?r(?!\s*(?:bypass|crash|break))/i);
    if (m) {
      autoArmor = m[0].replace(/\b\w/g, (c) => c.toUpperCase());
      break;
    }
  }
  // Extra block properties. Only the ones that map cleanly from tags are auto-detected;
  // the Passive / Semi Active / Active bypass tiers need to be set per move in edit mode.
  const autoExtras: string[] = [];
  if (clean.some((t) => /true guard break/i.test(t))) autoExtras.push('True Block Break');
  else if (clean.some((t) => /guard break/i.test(t))) autoExtras.push('Block Break');
  if (clean.some((t) => /true guard[-\s]?bypass|true guard\/.*bypass/i.test(t))) autoExtras.push('True Block Bypass');
  return {
    extras: useOverrides && move.blockExtras ? move.blockExtras : autoExtras,
    blockable: useOverrides && move.blockable !== undefined ? move.blockable : autoBlock,
    parryable: useOverrides && move.parryable !== undefined ? move.parryable : autoParry,
    armor: useOverrides && move.armor ? move.armor : autoArmor,
  };
}

// ----------------------------------------------------------------------------
// Variant grouping
// A "variant" is a move whose input has the same key as a plain move plus a
// modifier, e.g. "M2/LMB [🧱] - [You Bastard!]" under "M2/LMB - [Brute Force]".
// Different key combos (E+Y, X+T, ...) are never merged. Idempotent: moves that
// are already nested are left alone.
// ----------------------------------------------------------------------------
function groupMoveVariants(moves?: Move[]): Move[] | undefined {
  if (!moves) return moves;
  const idOf = (m: Move) => {
    if (m.standalone) return { gid: '', mods: 0 };
    const h = parseMoveName(m.name);
    return { gid: h.key ? `${h.stance || ''}|${h.key}` : '', mods: h.mods.length };
  };
  const bases = new Map<string, Move>();
  const out: Move[] = [];
  for (const m of moves) {
    const { gid, mods } = idOf(m);
    if (gid && mods === 0 && !bases.has(gid)) {
      const copy: Move = { ...m };
      bases.set(gid, copy);
      out.push(copy);
    } else {
      out.push(m);
    }
  }
  const result: Move[] = [];
  for (const m of out) {
    const { gid, mods } = idOf(m);
    const base = bases.get(gid);
    if (gid && mods > 0 && base && base !== m) {
      base.variants = [...(base.variants || []), { ...m }];
      base.hasVariant = true;
    } else {
      result.push(m);
    }
  }
  return result;
}

function groupStandsVariants(stands: Stand[]): Stand[] {
  return stands.map((s) => ({
    ...s,
    moves: groupMoveVariants(s.moves),
    standOnMoves: groupMoveVariants(s.standOnMoves),
    awakeningMoves: groupMoveVariants(s.awakeningMoves),
  }));
}

const CardLabel: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="block font-mono text-[9px] uppercase tracking-[0.25em] text-[#8a8a8a] mb-1.5">{children}</span>
);

const PropPill: React.FC<{ label: string; on: boolean; onClick?: () => void }> = ({ label, on, onClick }) => {
  const cls = `inline-flex items-center gap-1.5 px-2 py-1 border font-mono text-[11px] ${
    on ? 'border-[#c5a059] bg-[#c5a059] text-[#0c0c0c]' : 'border-[#2a2a2a] bg-[#0a0a0a] text-[#666666]'
  } ${onClick ? 'cursor-pointer hover:border-[#e6c278] transition-colors' : ''}`;
  const inner = (
    <>
      {on ? <Check className="w-3 h-3 text-[#0c0c0c]" /> : <X className="w-3 h-3 text-[#ef4444]" />}
      <span className={on || onClick ? '' : 'line-through'}>{label}</span>
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} aria-pressed={on} className={cls}>
      {inner}
    </button>
  ) : (
    <span className={cls}>{inner}</span>
  );
};


const SegRow: React.FC<{
  options: { id: string; label: string; title?: string }[];
  value: string;
  onChange: (id: string) => void;
}> = ({ options, value, onChange }) => (
  <div className="flex divide-x divide-[#2a2a2a]">
    {options.map((o) => (
      <button
        key={o.id}
        type="button"
        title={o.title}
        onClick={() => onChange(o.id)}
        className={`flex-1 px-4 py-1.5 text-sm font-['Zen_Old_Mincho',serif] whitespace-nowrap transition-colors ${
          value === o.id ? 'bg-[#2a2a2a] text-[#e6c278]' : 'text-[#9a9a9a] hover:text-[#d4d4d4]'
        }`}
      >
        {o.label}
      </button>
    ))}
  </div>
);

// Editor for a move's list of extra video references (links or files).
const VideoRefsEditor: React.FC<{
  label: string;
  refs?: VideoRef[];
  onChange: (refs: VideoRef[] | undefined) => void;
  hideAdd?: boolean;
}> = ({ label, refs = [], onChange, hideAdd }) => {
  const update = (i: number, patch: Partial<VideoRef>) =>
    onChange(refs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const blankToUndef = (v: string) => (v.trim() === '' ? undefined : v);
  return (
    <div className="space-y-2">
      <span className="block text-[10px] font-mono uppercase tracking-widest text-[#9a9a9a]">{label}</span>
      {refs.length === 0 && (
        <p className="text-[11px] font-mono text-[#666666]">Nothing added yet — drop a file or paste a link above.</p>
      )}
      {refs.map((r, i) => {
        const isImg = r.src.startsWith('data:');
        const m = r.src.trim() ? resolveVideoRef(r) : null;
        return (
          <div key={i} className="border border-dashed border-[#444444] p-2 space-y-2">
            {isImg ? (
              <div className="flex items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={r.src} alt="" className="h-12 w-12 object-cover border border-[#444444]" />
                <span className="text-[11px] font-mono text-[#d4d4d4]">
                  Embedded image · {Math.max(1, Math.round((r.src.length * 0.75) / 1024))} KB
                </span>
              </div>
            ) : (
              <input
                className={inputCls}
                placeholder="YouTube / X / Google Drive / Vimeo link, or a file path"
                value={r.src}
                onChange={(e) => update(i, { src: e.target.value })}
              />
            )}
            <div className={isImg ? '' : 'grid grid-cols-1 sm:grid-cols-3 gap-2'}>
              <input
                className={inputCls}
                placeholder="Tab label (optional)"
                value={r.label ?? ''}
                onChange={(e) => update(i, { label: blankToUndef(e.target.value) })}
              />
              {!isImg && (
                <>
                  <input
                    className={inputCls}
                    placeholder="Start — 1:23 or 83 (optional)"
                    value={r.start ?? ''}
                    onChange={(e) => update(i, { start: blankToUndef(e.target.value) })}
                  />
                  <input
                    className={inputCls}
                    placeholder="End (optional)"
                    value={r.end ?? ''}
                    onChange={(e) => update(i, { end: blankToUndef(e.target.value) })}
                  />
                </>
              )}
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-mono text-[#7c7c7c]">
                {m
                  ? `${m.provider}${m.start ? ` · starts ${formatTime(m.start)}` : ''}${
                      m.kind === 'embed' && !m.seekable ? ' · seek manually' : ''
                    }`
                  : 'Paste a link or file path'}
              </span>
              <button
                type="button"
                className={smallBtnCls}
                onClick={() => {
                  const next = refs.filter((_, j) => j !== i);
                  onChange(next.length ? next : undefined);
                }}
              >
                Remove
              </button>
            </div>
          </div>
        );
      })}
      {!hideAdd && (
        <button type="button" className={smallBtnCls} onClick={() => onChange([...refs, { src: '' }])}>
          + Add video reference
        </button>
      )}
    </div>
  );
};

// ----------------------------------------------------------------------------
// Inline-edit building blocks
// ----------------------------------------------------------------------------
const editBox =
  'bg-[#0a0a0a] border border-dashed border-[#4d4d4d] text-[#e6c278] px-2 py-1.5 focus:outline-none focus:border-[#c5a059] placeholder:text-[#666666]';

const normDraft = (s: string) => s.replace(/\r/g, '').trim().replace(/\n{3,}/g, '\n\n');

// A text box that keeps what you type (spaces, trailing newlines) even though the stored
// value gets tidied on the way back in. Only re-syncs when the value really changed elsewhere.
const DraftField: React.FC<{
  value: string;
  onCommit: (v: string) => void;
  multiline?: boolean;
  minRows?: number;
  commitOnBlur?: boolean; // commit on blur / Enter instead of every keystroke
  className?: string;
  placeholder?: string;
}> = ({ value, onCommit, multiline, minRows = 3, commitOnBlur, className = '', placeholder }) => {
  const [txt, setTxt] = useState(value);
  const sent = useRef(value);
  useEffect(() => {
    if (normDraft(value) !== normDraft(sent.current)) {
      setTxt(value);
      sent.current = value;
    }
  }, [value]);

  const change = (v: string) => {
    setTxt(v);
    if (!commitOnBlur) {
      sent.current = v;
      onCommit(v);
    }
  };
  const flush = () => {
    if (commitOnBlur && normDraft(txt) !== normDraft(sent.current)) {
      sent.current = txt;
      onCommit(txt);
    }
  };

  return multiline ? (
    <textarea
      rows={Math.max(minRows, txt.split('\n').length + 1)}
      className={`w-full resize-y ${className}`}
      value={txt}
      placeholder={placeholder}
      onChange={(e) => change(e.target.value)}
      onBlur={flush}
    />
  ) : (
    <input
      className={className}
      value={txt}
      placeholder={placeholder}
      onChange={(e) => change(e.target.value)}
      onBlur={flush}
      onKeyDown={(e) => e.key === 'Enter' && flush()}
    />
  );
};

const TagsInput: React.FC<{ tags: string[]; onChange: (t: string[]) => void }> = ({ tags, onChange }) => {
  const [txt, setTxt] = useState(tags.join(' | '));
  return (
    <input
      className={`${editBox} w-full font-mono text-xs`}
      placeholder="Guardable | Knockback | COMBO ENDER | CLOSE RANGE"
      value={txt}
      onChange={(e) => {
        setTxt(e.target.value);
        onChange(e.target.value.split('|').map((s) => s.trim()).filter(Boolean));
      }}
    />
  );
};

const QUICK_STATS: [string, string, RegExp][] = [
  ['Damage', '0', /^damage$/i],
  ['CD', '0s', /^cd$/i],
  ['Resolve Gain', '0', /^(?:heat|resolve) gain$/i],
  ['Endlag', '0s', /^endlag$/i],
];

const MoveCard: React.FC<{
  move: Move;
  standColor: string;
  edit?: MoveEditHandlers;
  kit?: MoveKit;
  standId?: string;
  kitLabels?: Record<MoveKit, string>;
}> = ({ move, standColor, edit, kit = 'standoff', standId = 'stand', kitLabels = KIT_LABEL }) => {
  const [variantIdx, setVariantIdx] = useState(0); // 0 = base move, 1.. = variants
  const [activeTab, setActiveTab] = useState<'base' | 'finisher'>('base');
  const [linkDraft, setLinkDraft] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const editing = !!edit;
  const variants = move.hasVariant ? move.variants || [] : [];
  const safeIdx = variantIdx <= variants.length ? variantIdx : 0;
  const cur: Move = safeIdx === 0 ? move : variants[safeIdx - 1];
  const shownTab = cur.hasFinisher ? activeTab : 'base';
  const isBase = shownTab === 'base';
  // In edit mode the finisher tab always edits the finisher text, even while it's still empty.
  const isFin = shownTab === 'finisher' && (editing || !!cur.finisherDescription);

  // Save a changed copy of whichever move is on screen (the base move or one of its variants).
  const commit = (nm: Move) => {
    if (!edit) return;
    if (safeIdx === 0) edit.onChange(nm);
    else edit.onChange({ ...move, variants: variants.map((x, j) => (j === safeIdx - 1 ? nm : x)) });
  };

  // Finisher text looks like: "E+M2 - [Barrage Finisher] 🔴: description..."
  const fin = useMemo(() => {
    const fd = stripCites(cur.finisherDescription || '');
    const m = fd.match(/^(.{1,120}? - .{1,100}?):\s+([\s\S]*)$/);
    return m ? { prefix: m[1], body: m[2] } : { prefix: '', body: fd };
  }, [cur.finisherDescription]);

  const descText = isFin ? fin.body : cur.description;
  const desc = useMemo(() => parseDesc(descText), [descText]);
  const body = useMemo(() => parseMoveBody(descText), [descText]);
  const nameSource = isFin ? fin.prefix || cur.name : cur.name;
  const head = useMemo(() => parseMoveName(nameSource), [nameSource]);
  const np = splitName(nameSource);
  const props = deriveProps(body.tags, cur, isBase);

  const setDesc = (d: DescModel) => {
    const text = serializeDesc(d);
    if (isFin) commit({ ...cur, finisherDescription: fin.prefix ? `${fin.prefix}: ${text}` : text });
    else commit({ ...cur, description: text });
  };
  const setName = (patch: Partial<typeof np>) => {
    let next = joinName({ ...np, ...patch });
    if (isFin) {
      if (!next.includes(' - ')) next = `FIN - ${next}`;
      commit({ ...cur, finisherDescription: `${next}: ${serializeDesc(desc)}` });
    } else {
      commit({ ...cur, name: next });
    }
  };

  const costEntry = body.stats.find(([k]) => COST_RE.test(k)) || body.stats.find(([k]) => REQ_RE.test(k));
  const costLabel = costEntry && REQ_RE.test(costEntry[0]) ? 'Resolve Requirement' : 'Resolve Cost';
  const otherPairs = body.stats.filter((s) => s !== costEntry);
  const statLabel = (k: string) => (/^cd$/i.test(k) ? 'Cooldown' : resolveLabel(k));

  const videoSrc = isBase ? cur.videoSrc : cur.finisherVideoSrc;
  const extraVideos = isBase ? cur.videos : cur.finisherVideos;
  const setPrimary = (v: string) => commit(isBase ? { ...cur, videoSrc: v } : { ...cur, finisherVideoSrc: v });
  const setExtras = (refs?: VideoRef[]) =>
    commit(isBase ? { ...cur, videos: refs } : { ...cur, finisherVideos: refs });
  const addLink = () => {
    const s = linkDraft.trim();
    if (!s) return;
    setExtras([...(extraVideos || []), { src: s }]);
    setLinkDraft('');
  };

  // Dropped / chosen files. Pictures and GIFs are stored inside the data itself (so they travel with
  // data.json); videos are too big for that, so they get a path to upload to instead.
  const MAX_EMBED_MB = 3;
  const readDataUrl = (f: File) =>
    new Promise<string>((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.onerror = () => rej(r.error);
      r.readAsDataURL(f);
    });
  const handleFiles = async (files: FileList | File[]) => {
    const added: VideoRef[] = [];
    const notes: string[] = [];
    for (const f of Array.from(files)) {
      const label = f.name.replace(/\.[^.]+$/, '');
      if (f.type.startsWith('image/')) {
        if (f.size > MAX_EMBED_MB * 1024 * 1024) {
          notes.push(
            `${f.name} is ${(f.size / 1048576).toFixed(1)} MB, over the ${MAX_EMBED_MB} MB limit for pictures stored in the page. Shrink it, or put it in /public and paste its path.`
          );
          continue;
        }
        try {
          added.push({ src: await readDataUrl(f), label });
        } catch {
          notes.push(`Couldn't read ${f.name}.`);
        }
      } else if (f.type.startsWith('video/')) {
        const path = `/videos/${standId}/${f.name}`;
        added.push({ src: path, label });
        notes.push(
          `${f.name}: videos can't be stored inside the page, so its path ${path} was added. Upload the file to public${path} in your repo for it to play.`
        );
      } else {
        notes.push(`${f.name} isn't an image or a video.`);
      }
    }
    if (added.length) setExtras([...(extraVideos || []), ...added]);
    if (notes.length) alert(notes.join('\n\n'));
  };

  const variantOptions = variants.map((v, i) => {
    const h = parseMoveName(v.name);
    return {
      id: String(i + 1),
      label: variants.length === 1 ? 'Variant' : h.mods.join(' ') || h.title || `Variant ${i + 1}`,
      title: h.title,
    };
  });

  const addVariant = () => {
    const h = parseMoveName(move.name);
    const nv: Move = {
      id: `variant-${Date.now()}`,
      name: `${h.stance ? `[${h.stance}] ` : ''}${h.key} [🔼] - [New Variant] 🔴`,
      description: 'Description here',
      videoSrc: '',
    };
    edit?.onChange({ ...move, hasVariant: true, variants: [...(move.variants || []), nv] });
    setVariantIdx((move.variants || []).length + 1);
  };

  // Block / armor overrides only exist for the normal move, so they're only editable on that tab.
  const chipEdit = editing && isBase;
  const hasOverride = cur.blockable !== undefined || cur.parryable !== undefined || !!cur.blockExtras;
  const toggleExtra = (n: string) =>
    commit({
      ...cur,
      blockExtras: props.extras.includes(n) ? props.extras.filter((x) => x !== n) : [...props.extras, n],
    });

  return (
    <div
      className={`bg-[#080808] border transition-colors ${
        editing ? 'border-[#444444]' : 'border-[#2a2a2a] hover:border-[#444444]'
      }`}
    >
      {/* Header: slot badge + name (+ edit controls) */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-[#2a2a2a] bg-[#0c0c10]">
        {editing ? (
          <div className="flex flex-wrap items-center gap-3 min-w-0 flex-1">
            <DraftField
              key={`slot-${cur.id}-${shownTab}`}
              value={np.left}
              onCommit={(v) => setName({ left: v })}
              placeholder="Slot"
              className={`${editBox} w-28 text-center font-mono text-xs`}
            />
            {cur.held && (
              <span className="font-['Cormorant_Upright',serif] italic text-sm text-[#c5a059]">(Held)</span>
            )}
            <DraftField
              key={`title-${cur.id}-${shownTab}`}
              value={np.title}
              onCommit={(v) => setName({ title: v })}
              placeholder="Move name"
              className={`${editBox} flex-1 min-w-[12rem] font-['Cormorant_Upright',serif] text-xl sm:text-2xl text-[#f0dfb2]`}
            />
            <DraftField
              key={`icons-${cur.id}-${shownTab}`}
              value={np.icons.trim()}
              onCommit={(v) => setName({ icons: v.trim() ? ` ${v.trim()}` : '' })}
              placeholder="🔴"
              commitOnBlur
              className={`${editBox} w-16 text-center`}
            />
            <label className="flex items-center gap-1.5 text-[11px] font-mono text-[#9a9a9a]">
              <input
                type="checkbox"
                checked={!!cur.held}
                onChange={(e) => commit({ ...cur, held: e.target.checked || undefined })}
              />
              Held
            </label>
            <select
              className={`${editBox} text-xs font-mono`}
              value={kit}
              onChange={(e) => edit?.onTransfer(e.target.value as MoveKit)}
              title="Which tab this move lives in"
            >
              {KIT_ORDER.map((k) => (
                <option key={k} value={k}>
                  {kitLabels[k]}
                </option>
              ))}
            </select>
            <button type="button" className={smallBtnCls} onClick={() => edit?.onShift(-1)} aria-label="Move up">↑</button>
            <button type="button" className={smallBtnCls} onClick={() => edit?.onShift(1)} aria-label="Move down">↓</button>
            <button
              type="button"
              className={smallBtnCls}
              onClick={() =>
                confirm(`Delete "${move.name}"${move.variants?.length ? ' and its variants' : ''}?`) && edit?.onDelete()
              }
            >
              Delete
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            {head.key && (
              <span className="inline-flex items-center justify-center min-w-[2.25rem] h-9 px-2 border border-[#444444] bg-[#0b0b0b] font-mono text-xs text-[#e6c278] whitespace-nowrap">
                {head.key}
              </span>
            )}
            {cur.held && (
              <span className="font-['Cormorant_Upright',serif] italic text-sm text-[#c5a059]">(Held)</span>
            )}
            <h5 className="font-['Cormorant_Upright',serif] text-xl sm:text-2xl text-[#f0dfb2] tracking-wide leading-tight">
              {head.title}
            </h5>
            {head.stance && (
              <span className="font-mono text-[9px] uppercase tracking-widest px-1.5 py-0.5 border border-[#444444] text-[#9a9a9a]">
                {head.stance}
              </span>
            )}
            {head.mods.map((m, i) => (
              <span key={i} className="font-mono text-[10px] px-1.5 py-0.5 border border-[#2a2a2a] bg-[#0b0b0b] text-[#d4d4d4]">
                {m}
              </span>
            ))}
          </div>
        )}

        <div className="flex items-center gap-3 shrink-0">
          {!editing && head.icons && <span className="text-sm leading-none">{head.icons}</span>}
          {(variants.length > 0 || cur.hasFinisher || editing) && (
            <div className="border border-[#444444] divide-y divide-[#2a2a2a] bg-[#0a0a0a]">
              {(variants.length > 0 || editing) && (
                <div className="flex divide-x divide-[#2a2a2a]">
                  {variants.length > 0 ? (
                    <SegRow
                      options={[{ id: '0', label: 'Base' }, ...variantOptions]}
                      value={String(safeIdx)}
                      onChange={(id) => setVariantIdx(Number(id))}
                    />
                  ) : (
                    <span className="px-4 py-1.5 text-sm font-['Zen_Old_Mincho',serif] bg-[#2a2a2a] text-[#e6c278]">Base</span>
                  )}
                  {editing && (
                    <button
                      type="button"
                      onClick={addVariant}
                      className="px-3 py-1.5 text-xs font-mono uppercase tracking-wider text-[#c5a059] hover:bg-[#101010] whitespace-nowrap"
                    >
                      + Variant
                    </button>
                  )}
                </div>
              )}
              {(cur.hasFinisher || editing) && (
                <div className="flex divide-x divide-[#2a2a2a]">
                  {cur.hasFinisher ? (
                    <SegRow
                      options={[
                        { id: 'base', label: 'Normal' },
                        { id: 'finisher', label: 'Finisher' },
                      ]}
                      value={shownTab}
                      onChange={(id) => setActiveTab(id as 'base' | 'finisher')}
                    />
                  ) : (
                    <span className="px-4 py-1.5 text-sm font-['Zen_Old_Mincho',serif] bg-[#2a2a2a] text-[#e6c278]">Normal</span>
                  )}
                  {editing && !cur.hasFinisher && (
                    <button
                      type="button"
                      onClick={() => {
                        commit({ ...cur, hasFinisher: true });
                        setActiveTab('finisher');
                      }}
                      className="px-3 py-1.5 text-xs font-mono uppercase tracking-wider text-[#c5a059] hover:bg-[#101010] whitespace-nowrap"
                    >
                      + Finisher
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Body: details left, media right */}
      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="p-5 min-w-0 md:border-r border-[#2a2a2a]" key={`${cur.id}-${shownTab}`}>
          <CardLabel>What it does</CardLabel>
          {editing ? (
            <DraftField
              multiline
              value={desc.prose}
              onCommit={(v) => setDesc({ ...desc, prose: v })}
              placeholder="What the move does"
              className={`${editBox} text-sm sm:text-base leading-relaxed font-['Zen_Old_Mincho',serif] text-[#d8c9a3]`}
            />
          ) : (
            <p className="text-sm sm:text-base text-[#d8c9a3] leading-relaxed font-['Zen_Old_Mincho',serif] whitespace-pre-wrap">
              {body.prose || '—'}
            </p>
          )}

          <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-4">
            <div>
              <CardLabel>{costLabel}</CardLabel>
              {editing ? (
                <DraftField
                  value={costEntry ? costEntry[1] : ''}
                  placeholder="0"
                  onCommit={(v) => {
                    if (!costEntry && !v.trim()) return;
                    setDesc(
                      setStat(desc, (k) => COST_RE.test(k) || REQ_RE.test(k), costEntry ? costEntry[0] : 'Resolve Cost', v)
                    );
                  }}
                  className={`${editBox} w-full font-mono text-sm`}
                />
              ) : (
                <span className="font-mono text-sm text-[#e6e2d4]">{costEntry ? costEntry[1] : '0'}</span>
              )}
            </div>
            <div>
              <CardLabel>Block Properties</CardLabel>
              <div className="flex flex-col items-start gap-1.5">
                <PropPill
                  label="Blockable"
                  on={props.blockable}
                  onClick={chipEdit ? () => commit({ ...cur, blockable: !props.blockable }) : undefined}
                />
                <PropPill
                  label="Parryable"
                  on={props.parryable}
                  onClick={chipEdit ? () => commit({ ...cur, parryable: !props.parryable }) : undefined}
                />
                {(chipEdit ? EXTRA_BLOCK_PROPS : EXTRA_BLOCK_PROPS.filter((n) => props.extras.includes(n))).map((n) => (
                  <PropPill
                    key={n}
                    label={n}
                    on={props.extras.includes(n)}
                    onClick={chipEdit ? () => toggleExtra(n) : undefined}
                  />
                ))}
                {chipEdit ? (
                  <>
                    <input
                      className={`${editBox} w-full text-xs mt-1`}
                      placeholder="Notes (optional)"
                      value={cur.notes || ''}
                      onChange={(e) => commit({ ...cur, notes: e.target.value || undefined })}
                    />
                    {hasOverride && (
                      <button
                        type="button"
                        className="text-[10px] font-mono uppercase tracking-wider text-[#9a9a9a] hover:text-[#e6c278]"
                        onClick={() => commit({ ...cur, blockable: undefined, parryable: undefined, blockExtras: undefined })}
                      >
                        Reset to auto (from tags)
                      </button>
                    )}
                  </>
                ) : (
                  isBase &&
                  cur.notes && <span className="text-xs italic text-[#9a9a9a] font-['Zen_Old_Mincho',serif]">{cur.notes}</span>
                )}
              </div>
            </div>
            <div>
              <CardLabel>Armor Properties</CardLabel>
              {chipEdit ? (
                <input
                  className={`${editBox} w-full text-sm font-['Zen_Old_Mincho',serif]`}
                  placeholder={props.armor}
                  value={cur.armor || ''}
                  onChange={(e) => commit({ ...cur, armor: e.target.value || undefined })}
                />
              ) : (
                <span className="font-['Zen_Old_Mincho',serif] text-sm text-[#e6c278]">{props.armor}</span>
              )}
            </div>
          </div>

          {(otherPairs.length > 0 || editing) && (
            <div className="mt-5 pt-4 border-t border-[#101010] flex flex-wrap items-center gap-x-6 gap-y-2">
              {otherPairs.map(([k, v], i) =>
                editing ? (
                  <div key={`${k}-${i}`} className="flex items-center gap-1.5">
                    <span className="font-mono text-[9px] uppercase tracking-[0.25em] text-[#8a8a8a] whitespace-nowrap">
                      {statLabel(k)}
                    </span>
                    <DraftField
                      value={v}
                      onCommit={(nv) => setDesc(setStat(desc, (x) => x === k, k, nv))}
                      className={`${editBox} w-28 font-mono text-xs`}
                    />
                    <button
                      type="button"
                      aria-label={`Remove ${k}`}
                      className="text-[#9a9a9a] hover:text-[#ef4444] text-sm leading-none"
                      onClick={() => setDesc(removeStat(desc, (x) => x === k))}
                    >
                      ×
                    </button>
                  </div>
                ) : (
                  <div key={i} className="flex items-baseline gap-2 min-w-0">
                    <span className="font-mono text-[9px] uppercase tracking-[0.25em] text-[#8a8a8a] whitespace-nowrap">
                      {statLabel(k)}
                    </span>
                    <span className="font-mono text-xs text-[#e6e2d4]">{v}</span>
                  </div>
                )
              )}
              {editing &&
                QUICK_STATS.filter(([, , re]) => !body.stats.some(([k]) => re.test(k))).map(([key, dflt]) => (
                  <button
                    key={key}
                    type="button"
                    className="font-mono text-[10px] uppercase tracking-wider px-1.5 py-0.5 border border-dashed border-[#444444] text-[#9a9a9a] hover:text-[#e6c278] hover:border-[#c5a059]"
                    onClick={() => setDesc(setStat(desc, (x) => x.toLowerCase() === key.toLowerCase(), key, dflt))}
                  >
                    + {key}
                  </button>
                ))}
            </div>
          )}

          {(body.tags.length > 0 || editing) && (
            <div className="mt-4">
              <CardLabel>Tags</CardLabel>
              {editing && <TagsInput tags={body.tags} onChange={(t) => setDesc(setTags(desc, t))} />}
              {body.tags.length > 0 && (
                <div className={`flex flex-wrap gap-1.5 ${editing ? 'mt-2' : ''}`}>
                  {body.tags.map((t, i) => (
                    <span
                      key={i}
                      className="font-mono text-[10px] uppercase tracking-wider px-1.5 py-0.5 border border-[#2a2a2a] bg-[#0b0b0b] text-[#a0a0a0]"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="p-4 bg-[#08080b] border-t md:border-t-0 border-[#2a2a2a]">
          <MediaStage
            key={`${cur.id}-${shownTab}`}
            videoSrc={videoSrc}
            posterSrc="INSERT STAND ART HERE/video-poster-placeholder.png"
            videos={extraVideos}
            variant="card"
            stageClassName="bg-[#0c0c0c] border border-[#2a2a2a] group"
            barClassName="mt-2 bg-[#0a0a0a] border border-[#2a2a2a]"
            tabActiveClassName="bg-[#2a2a2a] text-[#e6c278] border-[#c5a059]"
            tabIdleClassName="bg-[#0b0b0b] text-[#9a9a9a] border-[#151515] hover:text-[#d4d4d4]"
            background={
              <PlayCircle
                className="w-8 h-8 text-[#444444] group-hover:text-[var(--stand-glow)] transition-colors absolute z-0"
                style={{ ['--stand-glow' as any]: standColor }}
              />
            }
          />

          {editing && (
            <div className="mt-3 space-y-2" key={`media-${cur.id}-${shownTab}`}>
              <div
                role="button"
                tabIndex={0}
                onClick={() => fileRef.current?.click()}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && fileRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  if (e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
                }}
                className={`cursor-pointer border border-dashed px-3 py-5 text-center font-mono text-[11px] transition-colors ${
                  dragOver
                    ? 'border-[#c5a059] bg-[#101010] text-[#e6c278]'
                    : 'border-[#4d4d4d] bg-[#0a0a0a] text-[#9a9a9a] hover:border-[#c5a059] hover:text-[#d4d4d4]'
                }`}
              >
                Drop images or GIFs here, or click to choose
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/*,video/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length) handleFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <div className="flex gap-2">
                <input
                  className={`${editBox} flex-1 min-w-0 text-xs`}
                  placeholder="Paste a YouTube or other link, then press Enter"
                  value={linkDraft}
                  onChange={(e) => setLinkDraft(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addLink()}
                />
                <button type="button" className={smallBtnCls} onClick={addLink}>
                  Add link
                </button>
              </div>
              <VideoRefsEditor
                label={`Videos & links (${(extraVideos || []).length}) — each one becomes a tab under the player`}
                refs={extraVideos}
                onChange={setExtras}
                hideAdd
              />
              <div>
                <span className="block text-[10px] font-mono uppercase tracking-widest text-[#9a9a9a] mb-1">
                  Main clip (file path, optional)
                </span>
                <DraftField
                  commitOnBlur
                  value={videoSrc || ''}
                  onCommit={setPrimary}
                  placeholder="/videos/star-platinum/barrage.mp4"
                  className={`${editBox} w-full font-mono text-xs`}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {editing && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-dashed border-[#444444] bg-[#0a0a0a] px-5 py-3">
          <label className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-widest text-[#9a9a9a]">
            <input
              type="checkbox"
              checked={!!cur.hasFinisher}
              onChange={(e) => {
                commit({ ...cur, hasFinisher: e.target.checked });
                if (!e.target.checked) setActiveTab('base');
              }}
            />
            Has finisher
          </label>
          <label className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-widest text-[#9a9a9a]">
            <input
              type="checkbox"
              checked={!!move.hasVariant}
              onChange={(e) => {
                if (e.target.checked && !(move.variants && move.variants.length)) addVariant();
                else {
                  edit?.onChange({ ...move, hasVariant: e.target.checked });
                  if (!e.target.checked) setVariantIdx(0);
                }
              }}
            />
            Has variant
          </label>
          {move.hasVariant && (
            <button type="button" className={smallBtnCls} onClick={addVariant}>
              + Add variant
            </button>
          )}
          {safeIdx > 0 && (
            <button
              type="button"
              className={smallBtnCls}
              onClick={() => {
                if (!confirm(`Delete variant "${cur.name}"?`)) return;
                edit?.onChange({ ...move, variants: variants.filter((_, j) => j !== safeIdx - 1) });
                setVariantIdx(0);
              }}
            >
              Delete this variant
            </button>
          )}
        </div>
      )}
    </div>
  );
};

// ============================================================================
// STAND DETAIL SCREEN
// ============================================================================

const InfoField: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="p-4">
    <div className="text-[10px] font-mono uppercase tracking-widest text-[#9a9a9a] mb-1.5">{label}</div>
    <div className="text-sm font-bold text-[#e6c278]">{children}</div>
  </div>
);

const StandEditor: React.FC<{ stand: Stand; onChange: (s: Stand) => void; onDelete: () => void }> = ({
  stand,
  onChange,
  onDelete,
}) => (
  <div className="mb-8 border border-dashed border-[#c5a059]/60 bg-[#0a0a0a] p-5 space-y-4">
    <div className="flex items-center justify-between">
      <span className="text-[10px] font-mono uppercase tracking-widest text-[#34d399]">Editing {stand.name || 'stand'}</span>
      <button
        type="button"
        className={smallBtnCls}
        onClick={() => confirm(`Delete ${stand.name}? This removes it from your draft.`) && onDelete()}
      >
        Delete stand
      </button>
    </div>
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      <EditField label="Name">
        <input className={inputCls} value={stand.name} onChange={(e) => onChange({ ...stand, name: e.target.value })} />
      </EditField>
      <EditField label="Part">
        <select className={inputCls} value={stand.part} onChange={(e) => onChange({ ...stand, part: e.target.value as StandPart })}>
          {PART_ORDER.map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>
      </EditField>
      <EditField label="Aura colour">
        <div className="flex gap-2">
          <input type="color" className="h-9 w-12 bg-transparent border border-[#444444]" value={/^#[0-9a-f]{6}$/i.test(stand.color) ? stand.color : '#c5a059'} onChange={(e) => onChange({ ...stand, color: e.target.value })} />
          <input className={inputCls} value={stand.color} onChange={(e) => onChange({ ...stand, color: e.target.value })} />
        </div>
      </EditField>
      <EditField label="Rarity">
        <input className={inputCls} value={stand.rarity || ''} onChange={(e) => onChange({ ...stand, rarity: e.target.value })} />
      </EditField>
      <EditField label="Stand type" className="md:col-span-2">
        <input className={inputCls} value={stand.standType || ''} onChange={(e) => onChange({ ...stand, standType: e.target.value })} />
      </EditField>
      <EditField label="Moveset type (decides which tabs show)">
        <select
          className={inputCls}
          value={stand.movesetType || ''}
          onChange={(e) => onChange({ ...stand, movesetType: (e.target.value || undefined) as MovesetType | undefined })}
        >
          <option value="">Not set (show all tabs)</option>
          {(Object.keys(MOVESET_TYPE_LABEL) as MovesetType[]).map((t) => (
            <option key={t} value={t}>{MOVESET_TYPE_LABEL[t]}</option>
          ))}
        </select>
      </EditField>
      <EditField label="Profile image path (hexagon)">
        <input className={inputCls} placeholder="/stands/pfp/star-platinum.png" value={stand.pfpSrc || ''} onChange={(e) => onChange({ ...stand, pfpSrc: e.target.value })} />
      </EditField>
      <EditField label="Full art path">
        <input className={inputCls} placeholder="/stands/art/star-platinum.png" value={stand.fullArtSrc || ''} onChange={(e) => onChange({ ...stand, fullArtSrc: e.target.value })} />
      </EditField>
      <label className="flex items-end gap-2 pb-2 text-[10px] font-mono uppercase tracking-widest text-[#9a9a9a]">
        <input type="checkbox" checked={stand.confirmed} onChange={(e) => onChange({ ...stand, confirmed: e.target.checked })} />
        Confirmed
      </label>
    </div>
    <EditField label="Quote">
      <input className={inputCls} value={stand.quote} onChange={(e) => onChange({ ...stand, quote: e.target.value })} />
    </EditField>
    <EditField label="Overview / description">
      <textarea rows={10} className={inputCls} value={stand.description || ''} onChange={(e) => onChange({ ...stand, description: e.target.value })} />
    </EditField>
    <div>
      <div className="mb-2 text-[10px] font-mono uppercase tracking-widest text-[#9a9a9a]">Stand stats (0-100, leave blank to skip)</div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        {STAT_META.map((m) => (
          <EditField key={m.key} label={m.label}>
            <input
              type="number"
              min={0}
              max={100}
              className={inputCls}
              value={stand.stats?.[m.key] ?? ''}
              onChange={(e) => {
                const raw = e.target.value;
                const cur: Partial<StandStats> = { ...(stand.stats || {}) };
                if (raw === '') delete cur[m.key];
                else cur[m.key] = Math.max(0, Math.min(100, Number(raw)));
                onChange({ ...stand, stats: Object.keys(cur).length ? cur : undefined });
              }}
            />
          </EditField>
        ))}
      </div>
    </div>

    <EditField label="3D render video (in-game render, used by the 2D / 3D switch)">
      <input className={inputCls} placeholder="ADD STAND 3D RENDER HERE" value={stand.render3dSrc || ''} onChange={(e) => onChange({ ...stand, render3dSrc: e.target.value })} />
    </EditField>

    <div>
      <div className="mb-2 text-[10px] font-mono uppercase tracking-widest text-[#9a9a9a]">Manga page panel images (background of this profile, leave blank for a tinted blank panel)</div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <EditField key={i} label={`Panel ${i + 1}${i === 1 ? ' (defaults to Full Art)' : ''}`}>
            <input
              className={inputCls}
              placeholder="ADD IMAGE HERE"
              value={stand.pagePanels?.[i] || ''}
              onChange={(e) => {
                const next = [...(stand.pagePanels || [])];
                while (next.length < 6) next.push('');
                next[i] = e.target.value;
                onChange({ ...stand, pagePanels: next.some((v) => v.trim()) ? next : undefined });
              }}
            />
          </EditField>
        ))}
      </div>
    </div>
  </div>
);

const CopyMovesetPanel: React.FC<{
  target: Stand;
  sources: Stand[];
  onCopy: (sourceId: string, what: 'all' | MoveKit, replace: boolean) => void;
  onClose: () => void;
}> = ({ target, sources, onCopy, onClose }) => {
  const [sourceId, setSourceId] = useState(sources[0]?.id || '');
  const [what, setWhat] = useState<'all' | MoveKit>('all');
  const [replace, setReplace] = useState(false);
  return (
    <div className="mb-5 border border-dashed border-[#c5a059]/60 bg-[#0a0a0a] p-4 space-y-3">
      <div>
        <h4 className="font-['Cormorant_Upright',serif] text-xl text-[#e6c278]">Copy moveset</h4>
        <p className="text-xs font-mono text-[#9a9a9a]">Copy moves from another stand into {target.name || 'this stand'}.</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <EditField label="Copy from">
          <select className={inputCls} value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({(s.moves?.length || 0) + (s.standOnMoves?.length || 0) + (s.awakeningMoves?.length || 0)} moves)
              </option>
            ))}
          </select>
        </EditField>
        <EditField label="What to copy">
          <select className={inputCls} value={what} onChange={(e) => setWhat(e.target.value as typeof what)}>
            <option value="all">All tabs</option>
            {KIT_ORDER.map((k) => (
              <option key={k} value={k}>
                {KIT_LABEL[k]} only
              </option>
            ))}
          </select>
        </EditField>
      </div>
      <label className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-widest text-[#9a9a9a]">
        <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
        Replace the existing moves in the target first
      </label>
      <div className="flex gap-2">
        <button type="button" className={smallBtnCls} onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className={`${smallBtnCls} !bg-[#c5a059] !text-[#0c0c0c]`}
          disabled={!sourceId}
          onClick={() => {
            onCopy(sourceId, what, replace);
            onClose();
          }}
        >
          Copy
        </button>
      </div>
    </div>
  );
};

const StandStatsPanel: React.FC<{ stand: Stand }> = ({ stand }) => {
  const st = stand.stats;
  const has = !!st && Object.keys(st).length > 0;
  const vals = STAT_META.map((m) => st?.[m.key] ?? 0);
  return (
    <MangaPanel shape="c" accent={stand.color} delay={300} bodyClassName="p-6 px-9">
      <div className="mb-5 flex items-center justify-between gap-3">
        <span className="-skew-x-12 bg-white px-4 py-1">
          <h4 className="block skew-x-12 font-p5 text-2xl uppercase tracking-wide text-black">Stand Stats</h4>
        </span>
        <span className="border border-[#444444] bg-[#101010] px-2.5 py-1 font-mono text-xs text-[#e6c278]">STAND DATA</span>
      </div>

      <div className="grid items-center gap-6 md:grid-cols-[240px_1fr]">
        <div className="mx-auto h-60 w-60">
          <StandStatWheel values={vals} color={stand.color} pending={!has} />
        </div>
        <div className="divide-y divide-[#2a2a2a]">
          {STAT_META.map((m, i) => {
            const v = st?.[m.key];
            return (
              <div key={m.key} className="py-2.5">
                <div className="flex items-end justify-between gap-3">
                  <span className="font-p5 text-lg uppercase tracking-wide text-white">{m.label}</span>
                  <span className="flex items-end gap-3">
                    <span className="font-mono text-xs text-[#9a9a9a]">{v === undefined ? '— / 100' : `${v} / 100`}</span>
                    <span className="w-7 text-right font-p5 text-3xl leading-none" style={{ color: v === undefined ? '#444444' : stand.color }}>
                      {v === undefined ? '?' : gradeFor(v)}
                    </span>
                  </span>
                </div>
                <div className="bb-bar mt-1.5">
                  <div className="bb-bar-fill" style={{ ['--w' as any]: `${v ?? 0}%`, ['--bar' as any]: stand.color, ['--i' as any]: i }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {!has && (
        <p className="mt-4 font-mono text-[11px] uppercase tracking-widest text-[#9a9a9a]">
          Stats not logged yet. Add them in edit mode (?edit=1) under this stand.
        </p>
      )}

      <div className="mt-6 border-t-2 border-[#2a2a2a] pt-4">
        <div className="mb-3 font-mono text-[10px] font-bold uppercase tracking-[0.3em] text-[#c5a059]">What the stats mean</div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-3 md:grid-cols-3">
          {STAT_META.map((m) => (
            <div key={m.key}>
              <div className="font-p5 text-base uppercase tracking-wide text-white">{m.label}</div>
              <div className="text-xs leading-snug text-[#9a9a9a]">{m.meaning}</div>
            </div>
          ))}
        </div>
        <p className="mt-3 font-mono text-[10px] uppercase tracking-widest text-[#666666]">Grades: A 80+ / B 60+ / C 40+ / D 20+ / E below 20</p>
      </div>
    </MangaPanel>
  );
};

const StandDetailScreen: React.FC<{
  stand: Stand;
  onBack: () => void;
  editMode?: boolean;
  onChange?: (s: Stand) => void;
  onDelete?: () => void;
  allStands?: Stand[];
  onCopyMoves?: (sourceId: string, what: 'all' | MoveKit, replace: boolean) => void;
}> = ({ stand, onBack, editMode = false, onChange, onDelete, allStands = [], onCopyMoves }) => {
  // Which move list (Stand Off / Stand On / Awakening) is showing
  const [moveCategoryState, setMoveCategory] = useState<MoveKit>('standon');
  const visibleKits = kitsFor(stand);
  const moveCategory: MoveKit = visibleKits.includes(moveCategoryState) ? moveCategoryState : visibleKits[0];
  const [showCopy, setShowCopy] = useState(false);
  const [view3d, setView3d] = useState(false);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setView3d(false);
  }, [stand.id]);

  const kitKey = KIT_KEY[moveCategory];
  const displayedMoves = stand[kitKey];

  const setMoves = (list: Move[]) => {
    if (!onChange) return;
    onChange({ ...stand, [kitKey]: list });
  };
  const addMove = () =>
    setMoves([
      ...(displayedMoves || []),
      { id: `move-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name: 'New Move', description: 'Description here', videoSrc: '', standalone: true },
    ]);

  // Move one move to another tab (Stand Off / Stand On / Awakening).
  const transferMove = (i: number, to: MoveKit) => {
    if (!onChange || !displayedMoves || to === moveCategory) return;
    const m = displayedMoves[i];
    const destKey = KIT_KEY[to];
    onChange({
      ...stand,
      [kitKey]: displayedMoves.filter((_, j) => j !== i),
      [destKey]: [...(stand[destKey] || []), m],
    });
  };

  return (
    <div className="animate-fadeIn">
      <MangaPageBackground color={stand.color} standId={stand.id} images={stand.pagePanels} art={stand.fullArtSrc} />
      <button
        onClick={onBack}
        className="p5-slant mb-8 flex items-center gap-2 bg-white px-6 py-2 font-p5 text-base uppercase tracking-wide text-black transition-colors hover:bg-[#c5a059]"
      >
        <ChevronLeft className="w-4 h-4" />
        Back to Stand Registry
      </button>

      {editMode && onChange && onDelete && <StandEditor stand={stand} onChange={onChange} onDelete={onDelete} />}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* LEFT COLUMN */}
        <div className="lg:col-span-8 space-y-6">
          
          {/* Status strip: manga panel */}
          <MangaPanel
            shape="e"
            accent={stand.color}
          >
            <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 divide-x-0 sm:divide-x divide-[#2a2a2a]">
              <InfoField label="Rarity">
                {stand.rarity ? (
                  stand.rarity
                ) : (
                  <span className="flex items-center gap-1.5 text-[#9a9a9a] font-mono text-xs normal-case">
                    <Lock className="w-3 h-3" /> Pending Reveal
                  </span>
                )}
              </InfoField>

              <InfoField label="Part">{stand.part} — {PART_TITLES[stand.part]}</InfoField>

              <InfoField label="Stand Type">
                {stand.standType ? (
                  stand.standType
                ) : (
                  <span className="flex items-center gap-1.5 text-[#9a9a9a] font-mono text-xs normal-case">
                    <Lock className="w-3 h-3" /> Pending Reveal
                  </span>
                )}
              </InfoField>

              <InfoField label="Status">
                <span className={stand.confirmed ? 'text-[#34d399]' : 'text-[#e6c278]'}>
                  {stand.confirmed ? 'Confirmed' : 'Unconfirmed'}
                </span>
              </InfoField>
            </div>
          </MangaPanel>

          {/* Signature line: white screentone panel */}
          <MangaPanel
            shape="c"
            tone="paper"
            accent={stand.color}
            delay={120}
            bodyClassName="px-10 py-6"
          >
            <span className="absolute inset-y-0 left-0 w-2" style={{ background: stand.color }} />
            <p className="mb-3 pl-3 font-['Gilda_Display',serif] text-xl italic leading-snug text-black md:text-3xl">
              &ldquo;{stand.quote}&rdquo;
            </p>
            <span className="ml-3 inline-block -skew-x-12 bg-black px-3 py-0.5">
              <span className="block skew-x-12 font-mono text-[10px] uppercase tracking-widest text-white">
                Signature line — {PART_TITLES[stand.part]} Stand Data
              </span>
            </span>
          </MangaPanel>

          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex -skew-x-12 items-center gap-2 border-2 border-white bg-black px-3 py-1.5 font-mono text-xs shadow-[3px_3px_0_#c5a059]">
              <span className="inline-flex skew-x-12 items-center gap-2">
                <span className="h-3 w-3 rounded-full border border-white/30" style={{ background: stand.color }} />
                <span className="uppercase tracking-wider text-[#9a9a9a]">Aura Colour</span>
                <span className="text-[#e6c278]">{stand.color}</span>
              </span>
            </span>
            <span className="-skew-x-12 border-2 border-white bg-black px-3 py-1.5 font-mono text-xs uppercase tracking-wider text-[#e6c278] shadow-[3px_3px_0_#c5a059]">
              <span className="block skew-x-12">Featured Arc: {PART_TITLES[stand.part]}</span>
            </span>
            <span className="-skew-x-12 border-2 border-white bg-white px-3 py-1.5 font-mono text-xs uppercase tracking-wider text-black shadow-[3px_3px_0_#c5a059]">
              <span className="block skew-x-12">{stand.confirmed ? 'Confirmed Playable' : 'Expected — Not Yet Confirmed'}</span>
            </span>
          </div>

          {/* Overview: ink panel with speed lines */}
          <MangaPanel
            shape="d"
            speed
            accent={stand.color}
            delay={240}
            bodyClassName="p-6 pt-8"
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <span className="-skew-x-12 bg-white px-4 py-1">
                <h4 className="block skew-x-12 font-p5 text-2xl uppercase tracking-wide text-black">Stand Overview</h4>
              </span>
              <span className="border border-[#444444] bg-[#101010] px-2.5 py-1 font-mono text-xs text-[#e6c278]">CODEX ENTRY</span>
            </div>
            <p className="whitespace-pre-wrap leading-relaxed text-[#d4d4d4]">
              {stand.description || "Desc Here"}
            </p>
          </MangaPanel>

          <StandStatsPanel stand={stand} />

          <MangaPanel shape="b" accent={stand.color} delay={420} bodyClassName="flex items-start gap-3 p-4 pl-9">
            <Info className="mt-0.5 h-5 w-5 flex-shrink-0 text-[#e6c278]" />
            <p className="text-sm leading-relaxed text-[#d4d4d4]">
              <strong className="text-[#e6c278]">{stand.confirmed ? 'Pre-launch note' : 'Unconfirmed note'}:</strong>{' '}
              {stand.confirmed
                ? `${stand.name} is confirmed for ${stand.part}, and its official kit data is currently being built into the codex.`
                : `${stand.name} hasn't been officially confirmed yet — it's expected based on current plans, but details may change before reveal.`}
            </p>
          </MangaPanel>

        </div>

        {/* RIGHT COLUMN: portrait panel */}
        <div className="lg:col-span-4">
          <MangaPanel
            shape="a"
            speed
            accent={stand.color}
            delay={80}
            className="lg:sticky lg:top-24"
          >
            <div className="flex items-center justify-between bg-black/70 px-3 py-2">
              <span
                className={`px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-widest ${
                  stand.confirmed ? 'bg-[#c5a059] text-black' : 'border border-[#444444] bg-[#2a2a2a] text-[#e6c278]'
                }`}
              >
                {stand.confirmed ? 'Confirmed' : 'Unconfirmed'}
              </span>
              <span className="border border-[#444444] px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest text-[#e6c278]">
                {stand.part}
              </span>
            </div>

            <div className="relative flex aspect-[3/4] items-center justify-center overflow-hidden bg-[#0a0a0a]">
              {view3d ? (
                <>
                  <video
                    key={stand.render3dSrc || 'none'}
                    src={stand.render3dSrc || 'ADD STAND 3D RENDER HERE'}
                    autoPlay
                    loop
                    muted
                    playsInline
                    className="relative z-10 h-full w-full object-cover"
                  />
                  {(!stand.render3dSrc || /^ADD /i.test(stand.render3dSrc)) && (
                    <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 border-2 border-dashed border-[#c5a059] bg-[#0a0a0a]/90 p-6 text-center">
                      <span className="font-p5 text-2xl uppercase tracking-wide text-white">ADD STAND 3D RENDER HERE</span>
                      <span className="font-mono text-[10px] uppercase tracking-widest text-[#9a9a9a]">
                        Paste the render video link in edit mode (?edit=1)
                      </span>
                    </div>
                  )}
                </>
              ) : (
                <img
                  src={stand.fullArtSrc || `INSERT STAND ART HERE/${stand.id}.png`}
                  alt={`${stand.name} Full Art`}
                  className="relative z-10 h-full w-full object-cover transition-transform duration-700 hover:scale-[1.04]"
                />
              )}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-1/3 bg-gradient-to-t from-black/80 to-transparent" />
              <div className="absolute bottom-0 left-0 right-0 z-20 h-1.5" style={{ background: stand.color }} />
            </div>

            <div className="relative flex items-end justify-between gap-3 bg-black px-4 pb-4 pt-3">
              <div>
                <span className="-mt-8 mb-1 ml-1 inline-block -skew-x-12 bg-white px-4 py-1">
                  <h3 className="block skew-x-12 font-p5 text-2xl uppercase tracking-wide text-black">{stand.name}</h3>
                </span>
                <span className="block font-mono text-xs text-[#9a9a9a]">{PART_TITLES[stand.part]}</span>
              </div>

              {/* 2D / 3D switch */}
              <div className="flex shrink-0 items-center" data-no-site-edit>
                {(['2D', '3D'] as const).map((m) => {
                  const on = (m === '3D') === view3d;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setView3d(m === '3D')}
                      aria-pressed={on}
                      className={`-skew-x-12 border-2 px-4 py-1 font-p5 text-lg uppercase tracking-wide transition-colors ${
                        on
                          ? 'border-white bg-[#c5a059] text-black'
                          : 'border-[#444444] bg-black text-[#9a9a9a] hover:border-white hover:text-white'
                      } ${m === '3D' ? '-ml-0.5' : ''}`}
                    >
                      <span className="block skew-x-12">{m}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </MangaPanel>
        </div>
      </div>

      {/* MOVESET & ABILITIES SECTION — full width, below the two-column header area */}
      {(editMode ||
        (stand.moves && stand.moves.length > 0) ||
        (stand.standOnMoves && stand.standOnMoves.length > 0) ||
        (stand.awakeningMoves && stand.awakeningMoves.length > 0)) && (
        <div className="relative left-1/2 w-screen -translate-x-1/2 px-4 md:px-10">
        <div className="mt-10 animate-fadeIn">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-center gap-4 border-b border-[#2a2a2a] pb-4 mb-6">
            <h3 className="text-2xl font-['Gilda_Display',serif] text-[#e6c278] flex items-center gap-3">
              <Swords className="w-5 h-5" />
              Combat Abilities
            </h3>

            {/* Tabs, centred */}
            <div className="flex justify-self-center border border-[#2a2a2a] bg-[#080808] p-1">
              {visibleKits.map((k) => (
                <button
                  key={k}
                  onClick={() => setMoveCategory(k)}
                  className={`px-4 py-1.5 text-xs font-mono uppercase tracking-wider transition-all flex items-center gap-2 ${
                    moveCategory === k
                      ? 'bg-[#101010] text-[#e6c278] border border-[#c5a059]/30'
                      : 'text-[#9a9a9a] hover:text-[#d4d4d4] border border-transparent'
                  }`}
                >
                  {k === 'awakening' && <Sparkles className="w-3 h-3" />}
                  {kitLabelFor(stand, k)}
                </button>
              ))}
            </div>
            <span className="hidden sm:block" />
          </div>

          {editMode && (
            <div className="mb-5">
              <button type="button" className={smallBtnCls} onClick={() => setShowCopy((v) => !v)}>
                Copy moveset…
              </button>
            </div>
          )}
          {editMode && showCopy && onCopyMoves && (
            <CopyMovesetPanel
              target={stand}
              sources={allStands.filter((s) => s.id !== stand.id)}
              onCopy={onCopyMoves}
              onClose={() => setShowCopy(false)}
            />
          )}

          {/* Moves Grid */}
          <div className="flex flex-col gap-5">
            {displayedMoves && displayedMoves.length > 0 ? (
              displayedMoves.map((move, i) => (
                <MoveCard
                  key={move.id}
                  move={move}
                  standColor={stand.color}
                  kit={moveCategory}
                  standId={stand.id}
                  kitLabels={{ standoff: kitLabelFor(stand, 'standoff'), standon: kitLabelFor(stand, 'standon'), awakening: kitLabelFor(stand, 'awakening') }}
                  edit={
                    editMode
                      ? {
                          onTransfer: (to) => transferMove(i, to),
                          onChange: (m) => setMoves(displayedMoves.map((x, j) => (j === i ? m : x))),
                          onDelete: () => setMoves(displayedMoves.filter((_, j) => j !== i)),
                          onShift: (dir) => {
                            const k = i + dir;
                            if (k < 0 || k >= displayedMoves.length) return;
                            const next = [...displayedMoves];
                            [next[i], next[k]] = [next[k], next[i]];
                            setMoves(next);
                          },
                        }
                      : undefined
                  }
                />
              ))
            ) : moveCategory === 'standon' ? (
              // Stand On is intentionally blank for now
              <div className="min-h-[240px] bg-black border border-[#0a0a0a]" />
            ) : (
              <div className="col-span-full border border-dashed border-[#2a2a2a] bg-[#080808]/60 py-10 text-center">
                <p className="font-mono text-xs uppercase tracking-widest text-[#666666]">
                  Moveset currently being documented
                </p>
              </div>
            )}
          </div>

          {editMode && (
            <button type="button" className={`${smallBtnCls} mt-4`} onClick={addMove}>
              + Add move to {kitLabelFor(stand, moveCategory)}
            </button>
          )}
        </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// STANDS SECTION (grid <-> detail screen)
// ============================================================================

const StandsSection: React.FC<{ initialStandId?: string | null }> = ({ initialStandId }) => {
  const { stands, editMode, hasDraft, setStands, resetDraft } = useStandsData();
  const standsByPart = useStandsByPart(stands);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const appliedNav = useRef<string | null>(null);

  // Opens straight to a specific Stand's detail screen when search
  // navigation hands us a standId (AbilitiesPage forwards it here after
  // picking up the 'navigate-tab' event / pending payload).
  useEffect(() => {
    if (!initialStandId || appliedNav.current === initialStandId) return;
    if (stands.some((s) => s.id === initialStandId)) {
      appliedNav.current = initialStandId;
      setSelectedId(initialStandId);
    }
  }, [initialStandId, stands]);

  const selectedStand = selectedId ? stands.find((s) => s.id === selectedId) || null : null;

  const updateStand = (next: Stand) => setStands(stands.map((s) => (s.id === next.id ? next : s)));
  const deleteStand = (id: string) => {
    setStands(stands.filter((s) => s.id !== id));
    setSelectedId(null);
  };
  const copyMoves = (targetId: string, sourceId: string, what: 'all' | MoveKit, replace: boolean) => {
    const src = stands.find((s) => s.id === sourceId);
    const tgt = stands.find((s) => s.id === targetId);
    if (!src || !tgt) return;
    // Fresh ids so the copies never clash with moves already in the target.
    const cloneInto = (from: Move[] | undefined, existing: Move[]): Move[] => {
      const used = new Set(existing.map((m) => m.id));
      return (from || []).map((m) => {
        const copy: Move = JSON.parse(JSON.stringify(m));
        let id = `${m.id}-copy`;
        let n = 2;
        while (used.has(id)) id = `${m.id}-copy-${n++}`;
        used.add(id);
        return { ...copy, id };
      });
    };
    const next: Stand = { ...tgt };
    KIT_ORDER.forEach((k) => {
      if (what !== 'all' && what !== k) return;
      const key = KIT_KEY[k];
      const keep = replace ? [] : tgt[key] || [];
      next[key] = [...keep, ...cloneInto(src[key], keep)];
    });
    setStands(stands.map((s) => (s.id === tgt.id ? next : s)));
  };
  const addStand = () => {
    const name = window.prompt('New stand name?');
    if (!name) return;
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'stand';
    let id = base;
    let n = 2;
    while (stands.some((s) => s.id === id)) id = `${base}-${n++}`;
    setStands([...stands, { id, name, part: 'Part 3', quote: '', color: '#c5a059', confirmed: false, moves: [] }]);
    setSelectedId(id);
  };

  return (
    <>
      {selectedStand ? (
        <StandDetailScreen
          stand={selectedStand}
          onBack={() => setSelectedId(null)}
          editMode={editMode}
          onChange={updateStand}
          onDelete={() => deleteStand(selectedStand.id)}
          allStands={stands}
          onCopyMoves={(sourceId, what, replace) => copyMoves(selectedStand.id, sourceId, what, replace)}
        />
      ) : (
        <div className="animate-fadeIn">
          <FloatingPanels3D />
          <CodexBox
            title="Stand Registry"
            badge="STAND DATA"
            accentColor="border-l-4 border-l-[#c5a059] border-[#2a2a2a]"
            className="mb-14"
          >
            <p className="text-sm sm:text-base text-[#d4d4d4] leading-relaxed">
              Every Stand featured in Beyond Bizarre, organized by the part it debuts in. Hover a cell to see its
              Stand aura colour, then click through to its full codex entry. Art is being logged in per-Stand as it's
              finalized — until then, each slot holds its place in the registry.
            </p>
          </CodexBox>

          {PART_ORDER.map((part) => (
            <PartHexSection key={part} part={part} stands={standsByPart[part]} onSelect={(s) => setSelectedId(s.id)} />
          ))}
        </div>
      )}

      {editMode && (
        <EditBar stands={stands} hasDraft={hasDraft} onImport={setStands} onReset={resetDraft} onAdd={addStand} />
      )}
    </>
  );
};

// ============================================================================
// SPECS & WEAPONS SECTIONS
// ============================================================================

const PlaceholderSection: React.FC<{ title: string; badge: string; icon: React.ReactNode; blurb: string }> = ({
  title,
  badge,
  icon,
  blurb,
}) => (
  <div className="animate-fadeIn">
    <CodexBox title={title} badge={badge} accentColor="border-l-4 border-l-[#c5a059] border-[#2a2a2a]" className="mb-8">
      <p className="text-sm sm:text-base text-[#d4d4d4] leading-relaxed">{blurb}</p>
    </CodexBox>
    <div className="border border-dashed border-[#2a2a2a] bg-[#080808]/60 py-20 text-center">
      <div className="w-12 h-12 mx-auto mb-4 bg-[#0b0b0b] border border-[#444444] flex items-center justify-center">
        {icon}
      </div>
      <p className="font-mono text-xs uppercase tracking-widest text-[#666666]">
        Archive Pending — No {title} Logged Yet
      </p>
    </div>
  </div>
);

// ============================================================================
// ABILITIES PAGE (default export)
// ============================================================================

export default function AbilitiesPage() {
  const [activeTab, setActiveTab] = useState<AbilityTab>('stands');
  // Set by search navigation when the target result carries a standId
  // (Abilities > Stands entries). Forwarded to StandsSection so it opens
  // straight to that Stand's detail screen instead of the registry grid.
  const [navStandId, setNavStandId] = useState<string | null>(null);

  // Respond to search-driven navigation: SearchModal fires a 'navigate-tab'
  // window event (and stashes the same payload on window.__pendingSearchNav
  // in case this component mounts *after* the event fires, e.g. coming from
  // the Homepage tab). Mirrors the same pattern Combat.tsx uses.
  useEffect(() => {
    const applyNav = (detail: any) => {
      if (!detail || detail.tab !== 'abilities') return;
      if (detail.subTab) {
        setActiveTab(detail.subTab as AbilityTab);
      }
      setNavStandId(detail.standId || null);
    };

    const pending = (window as any).__pendingSearchNav;
    if (pending) {
      (window as any).__pendingSearchNav = null;
      applyNav(pending);
    }

    const handleNavigate = (e: Event) => applyNav((e as CustomEvent).detail);
    window.addEventListener('navigate-tab', handleNavigate);
    return () => window.removeEventListener('navigate-tab', handleNavigate);
  }, []);

  const TAB_CONFIG: { id: AbilityTab; label: string; icon: React.ReactNode }[] = [
    { id: 'stands', label: 'Stands', icon: <Sparkles className="w-4 h-4" /> },
    { id: 'specs', label: 'Specs', icon: <Swords className="w-4 h-4" /> },
    { id: 'weapons', label: 'Weapons', icon: <Wrench className="w-4 h-4" /> },
  ];

  return (
    <div className="bb-skin min-h-screen text-[#e0ded8] font-['Zen_Old_Mincho',serif] selection:bg-[#c5a059] selection:text-black px-4 pb-10 pt-20 md:px-10 md:pb-16 md:pt-24 relative overflow-hidden">
      <MangaBackdrop />
      <SfxBurst trigger={activeTab} />

    <MangaHeader
        kicker="Official Gameplay Unabridgment"
        title="Special"
        accent="Abilities"
        blurb="Master the intricacies of Combat, Movement, Stand Combat, Progression Paths, and advanced mechanics in this complete tactical manual."
        katakana="能力"
        patch="v1.00.0 — Combat Systems & Mechanics"
        wheel={[0.95, 0.8, 0.5, 0.9, 0.7, 0.85]}
      />

      <nav className="flex flex-wrap gap-2 sm:gap-4 mb-14 pb-2 border-b border-[#2a2a2a] pt-2 justify-center max-w-7xl mx-auto z-20 relative">
        {TAB_CONFIG.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex items-center space-x-2 bb-tab px-6 py-3 text-xs sm:text-sm font-medium uppercase tracking-wider whitespace-nowrap ${
              activeTab === tab.id
                ? 'bb-tab-on'
                : 'bb-tab-off'
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </nav>

      <main className="max-w-6xl mx-auto" data-no-site-edit>
        {activeTab === 'stands' && <StandsSection initialStandId={navStandId} />}
        {activeTab === 'specs' && (
          <PlaceholderSection
            title="Specs"
            badge="CHARACTER SPECS"
            icon={<Swords className="w-5 h-5 text-[#e6c278]" />}
            blurb="Character specs — base stats, scaling, and per-archetype breakdowns — will live here once that data is ready to log."
          />
        )}
        {activeTab === 'weapons' && (
          <PlaceholderSection
            title="Weapons"
            badge="WEAPON REGISTRY"
            icon={<Wrench className="w-5 h-5 text-[#e6c278]" />}
            blurb="The weapon registry — melee, ranged, and Stand-augmented gear — will live here once that data is ready to log."
          />
        )}
      </main>
    </div>
  );
}