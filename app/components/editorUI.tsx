'use client';
// Small shared pieces for the editor + sign-in: Dropdown, Section (animated accordion), icons.

import { useEffect, useRef, useState } from 'react';

export const Icon = {
  chevron: (p: { open?: boolean }) => (
    <svg width="12" height="12" viewBox="0 0 12 12" className={`transition-transform duration-200 ${p.open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M2 4.2 6 8l4-3.8" />
    </svg>
  ),
  eye: (p: { off?: boolean }) => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
      {p.off && <path d="M3 3l18 18" />}
    </svg>
  ),
  lock: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="10" width="16" height="11" rx="1.5" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </svg>
  ),
  undo: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
    </svg>
  ),
  redo: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m15 14 5-5-5-5" />
      <path d="M20 9H10a6 6 0 0 0 0 12h3" />
    </svg>
  ),
};

// ---------- Dropdown (button + popover list) ----------
export interface DropItem {
  id: string;
  label: string;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
}

export function Dropdown({
  label,
  items,
  value,
  onPick,
  align = 'left',
  up = false,
  className = '',
  buttonClassName = '',
}: {
  label: React.ReactNode;
  items: DropItem[];
  value?: string;
  onPick: (id: string) => void;
  align?: 'left' | 'right';
  up?: boolean;
  className?: string;
  buttonClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc, true);
    return () => document.removeEventListener('mousedown', onDoc, true);
  }, [open]);

  const onKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === 'Escape') {
      e.stopPropagation();
      setOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHi((h) => (h + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHi((h) => (h - 1 + items.length) % items.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const it = items[hi];
      if (it && !it.disabled) {
        onPick(it.id);
        setOpen(false);
      }
    }
  };

  return (
    <div ref={root} className={`relative inline-block ${className}`} onKeyDown={onKey}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`flex w-full items-center justify-between gap-2 border border-[#3a3a3a] bg-[#0b0b0b] px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider text-[#e6c278] transition-colors hover:border-[#c5a059] focus:border-[#c5a059] focus:outline-none ${buttonClassName}`}
      >
        <span className="truncate">{label}</span>
        <Icon.chevron open={open} />
      </button>
      {open && (
        <ul
          role="listbox"
          className={`bb-ed-pop absolute z-50 min-w-full w-max max-w-[18rem] border border-[#c5a059] bg-[#0a0a0a] py-1 shadow-[0_8px_30px_rgba(0,0,0,0.7)] ${
            up ? 'bottom-full mb-1' : 'top-full mt-1'
          } ${align === 'right' ? 'right-0' : 'left-0'}`}
        >
          {items.map((it, i) => (
            <li key={it.id} role="option" aria-selected={it.id === value}>
              <button
                type="button"
                disabled={it.disabled}
                onMouseEnter={() => setHi(i)}
                onClick={() => {
                  onPick(it.id);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-4 px-3 py-1.5 text-left font-mono text-[10px] uppercase tracking-wider transition-colors disabled:opacity-40 ${
                  hi === i ? 'bg-[#c5a059]/15' : ''
                } ${it.danger ? 'text-[#f87171]' : it.id === value ? 'text-[#34d399]' : 'text-[#e6c278]'}`}
              >
                <span>{it.label}</span>
                {it.hint && <span className="text-[9px] normal-case tracking-normal text-[#707070]">{it.hint}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------- Section: accordion row with animated height ----------
export function Section({
  title,
  badge,
  open,
  onToggle,
  children,
}: {
  title: string;
  badge?: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="border-t border-[#1f1f1f]">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between px-3 py-2 font-mono text-[10px] uppercase tracking-[0.2em] text-[#bcbcbc] transition-colors hover:bg-[#c5a059]/5 hover:text-[#e6c278]"
      >
        <span className="flex items-center gap-2">
          <span className={`h-1.5 w-1.5 rotate-45 transition-colors ${open ? 'bg-[#c5a059]' : 'bg-[#3a3a3a]'}`} />
          {title}
          {badge}
        </span>
        <Icon.chevron open={open} />
      </button>
      <div className="bb-ed-rows" data-open={open}>
        <div>
          <div className="space-y-2 px-3 pb-3 pt-1">{children}</div>
        </div>
      </div>
    </div>
  );
}
