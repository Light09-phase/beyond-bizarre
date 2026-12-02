'use client';

// ============================================================================
// SITE EDITOR PANEL (loaded only for the signed-in owner)
//  - collapsible dock with animated sections (Tools / Changes / Stands / Data / Session)
//  - click-to-edit anything: text, images, videos, links (images get pan / zoom / fit)
//  - undo / redo (Ctrl+Z, Ctrl+Shift+Z), "show edited elements", locate + revert per change
//  - edits are a draft in this browser until you export site-content.json
// Shortcuts: Alt+P pick/browse, Alt+E collapse dock, Esc closes the edit box.
// ============================================================================

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  DEFAULT_ADJ,
  type ImgAdjust,
  type Overrides,
  clone,
  count,
  findEdited,
  getOr,
  isDefaultAdj,
  isIgnored,
  normalize,
  originalAttr,
  originalText,
  styleFor,
  DRAFT_KEY,
} from '@/app/lib/siteOverrides';
import {
  SESSION_CHOICES,
  endSession,
  extendSession,
  getStandsToolbar,
  sessionInfo,
  stripEditParam,
  subscribeStandsToolbar,
} from '@/app/lib/editAuth';
import { Dropdown, Icon, Section } from './editorUI';

// ---------------------------------------------------------------------------
// Working out what was clicked
// ---------------------------------------------------------------------------
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'NOSCRIPT', 'INPUT', 'SELECT', 'OPTION', 'TITLE']);

interface Target {
  kind: 'text' | 'media';
  rect: DOMRect;
  orig: string;
  node?: Text;
  link?: { el: Element; orig: string };
  mediaTag?: string;
}

function textNodeAt(x: number, y: number, hit: Element): Text | null {
  const usable = (n: Node | null | undefined): n is Text =>
    !!n &&
    n.nodeType === Node.TEXT_NODE &&
    !!(n.nodeValue || '').trim() &&
    !!n.parentElement &&
    !SKIP_TAGS.has(n.parentElement.tagName) &&
    !isIgnored(n.parentElement);

  const d = document as any;
  let node: Node | null = null;
  if (d.caretPositionFromPoint) node = d.caretPositionFromPoint(x, y)?.offsetNode ?? null;
  else if (d.caretRangeFromPoint) node = d.caretRangeFromPoint(x, y)?.startContainer ?? null;

  if (usable(node) && hit.contains(node)) {
    const r = document.createRange();
    r.selectNodeContents(node);
    const b = r.getBoundingClientRect();
    if (x >= b.left - 12 && x <= b.right + 12 && y >= b.top - 12 && y <= b.bottom + 12) return node;
  }
  for (const c of Array.from(hit.childNodes)) if (usable(c)) return c;
  return null;
}

function mediaAt(x: number, y: number): HTMLElement | null {
  let best: HTMLElement | null = null;
  let area = Infinity;
  document.querySelectorAll<HTMLElement>('img,video').forEach((el) => {
    if (isIgnored(el)) return;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || x < r.left || x > r.right || y < r.top || y > r.bottom) return;
    if (!(el.hasAttribute('src') || el.querySelector('source[src]'))) return;
    if (r.width * r.height < area) {
      area = r.width * r.height;
      best = el;
    }
  });
  return best;
}

function resolveTarget(x: number, y: number, hit: Element | null): Target | null {
  if (!hit || isIgnored(hit)) return null;
  const node = textNodeAt(x, y, hit);
  if (node) {
    const r = document.createRange();
    r.selectNodeContents(node);
    const a = node.parentElement?.closest('a[href]') ?? null;
    return {
      kind: 'text',
      node,
      orig: originalText(node),
      rect: r.getBoundingClientRect(),
      link: a ? { el: a, orig: originalAttr(a, 'href') } : undefined,
    };
  }
  const media = mediaAt(x, y);
  if (media) {
    const srcEl = media.hasAttribute('src') ? media : (media.querySelector('source[src]') as HTMLElement);
    const a = media.closest('a[href]');
    return {
      kind: 'media',
      mediaTag: media.tagName.toLowerCase(),
      orig: originalAttr(srcEl, 'src'),
      rect: media.getBoundingClientRect(),
      link: a ? { el: a, orig: originalAttr(a, 'href') } : undefined,
    };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Little UI atoms
// ---------------------------------------------------------------------------
const inputCls =
  'w-full bg-[#0b0b0b] border border-[#3a3a3a] text-[#e6c278] text-sm px-2.5 py-2 font-mono transition-colors focus:outline-none focus:border-[#c5a059]';
const btn =
  'px-3 py-1.5 text-[10px] font-mono uppercase tracking-wider border border-[#3a3a3a] text-[#e6c278] bg-[#0b0b0b] hover:border-[#c5a059] hover:bg-[#c5a059]/10 transition-colors disabled:opacity-35 disabled:hover:border-[#3a3a3a] disabled:hover:bg-[#0b0b0b]';
const gold =
  'px-3 py-1.5 text-[10px] font-mono uppercase tracking-wider bg-[#c5a059] text-black font-bold hover:bg-white transition-colors disabled:opacity-40';

const Field: React.FC<{ label: string; right?: React.ReactNode; children: React.ReactNode }> = ({ label, right, children }) => (
  <label className="block">
    <span className="mb-1 flex items-center justify-between font-mono text-[10px] uppercase tracking-widest text-[#9a9a9a]">
      <span>{label}</span>
      {right}
    </span>
    {children}
  </label>
);

const Seg: React.FC<{ value: string; onChange: (v: string) => void; options: { id: string; label: string }[] }> = ({ value, onChange, options }) => (
  <div className="grid auto-cols-fr grid-flow-col border border-[#3a3a3a] bg-[#0b0b0b] p-0.5">
    {options.map((o) => (
      <button
        key={o.id}
        type="button"
        onClick={() => onChange(o.id)}
        className={`px-2 py-1.5 font-mono text-[10px] uppercase tracking-wider transition-all ${
          value === o.id ? 'bg-[#c5a059] font-bold text-black' : 'text-[#bcbcbc] hover:text-[#e6c278]'
        }`}
      >
        {o.label}
      </button>
    ))}
  </div>
);

const Switch: React.FC<{ on: boolean; onChange: (v: boolean) => void; label: string }> = ({ on, onChange, label }) => (
  <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex w-full items-center justify-between py-1 font-mono text-[10px] uppercase tracking-wider text-[#bcbcbc] hover:text-[#e6c278]">
    <span>{label}</span>
    <span className={`relative h-4 w-8 border transition-colors ${on ? 'border-[#c5a059] bg-[#c5a059]/25' : 'border-[#3a3a3a] bg-[#0b0b0b]'}`}>
      <span className={`absolute top-0.5 h-2.5 w-2.5 transition-all ${on ? 'left-[18px] bg-[#c5a059]' : 'left-0.5 bg-[#555]'}`} />
    </span>
  </button>
);

// ---------------------------------------------------------------------------
// Edit box
// ---------------------------------------------------------------------------
const EditBox: React.FC<{
  target: Target;
  ov: Overrides;
  onSave: (v: { text?: string; src?: string; link?: string; adj?: ImgAdjust }) => void;
  onRevert: () => void;
  onClose: () => void;
}> = ({ target, ov, onSave, onRevert, onClose }) => {
  const key = target.orig.trim();
  const isText = target.kind === 'text';
  const [text, setText] = useState(getOr(ov.text, key));
  const [src, setSrc] = useState(getOr(ov.src, target.orig));
  const [link, setLink] = useState(target.link ? getOr(ov.href, target.link.orig) : '');
  const [adj, setAdj] = useState<ImgAdjust>({ ...DEFAULT_ADJ, ...(ov.img[target.orig] || {}) });
  const [tab, setTab] = useState<'content' | 'framing'>('content');
  const dragRef = useRef<{ px: number; py: number; x: number; y: number } | null>(null);

  const aspect = target.rect.width > 0 && target.rect.height > 0 ? target.rect.width / target.rect.height : 16 / 9;
  const frameW = Math.min(420, 240 * aspect);
  const st = styleFor(adj);
  const changed = isText ? text.trim() !== key : src.trim() !== target.orig || !isDefaultAdj(adj) || (target.link ? link !== getOr(ov.href, target.link.orig) : false);

  const save = () => onSave({ text, src, link: target.link ? link : undefined, adj });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }); // re-bind each render so save() sees current state

  const onDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { px: e.clientX, py: e.clientY, x: adj.x, y: adj.y };
  };
  const onDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const w = e.currentTarget.clientWidth || 1;
    const h = e.currentTarget.clientHeight || 1;
    const clamp = (n: number) => Math.min(100, Math.max(0, n));
    setAdj((a) => ({
      ...a,
      x: Math.round(clamp(d.x - (((e.clientX - d.px) / w) * 100) / a.z) * 10) / 10,
      y: Math.round(clamp(d.y - (((e.clientY - d.py) / h) * 100) / a.z) * 10) / 10,
    }));
  };
  const kindLabel = isText ? 'Text' : target.mediaTag === 'video' ? 'Video' : 'Image';

  return (
    <div className="bb-ed-fade fixed inset-0 z-[210] flex items-center justify-center bg-black/75 p-4" onClick={onClose}>
      <div
        className="bb-ed-pop max-h-[92vh] w-full max-w-lg overflow-y-auto border border-[#c5a059] bg-[#090909] shadow-[0_0_40px_rgba(197,160,89,0.25),6px_6px_0_rgba(197,160,89,0.2)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#1f1f1f] px-5 py-3">
          <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-widest text-[#34d399]">
            <span className="h-2 w-2 rotate-45 bg-[#34d399]" />
            Edit {kindLabel.toLowerCase()}
            {changed && <span className="ml-1 rounded-sm bg-[#fbbf24]/15 px-1.5 py-0.5 text-[9px] text-[#fbbf24]">unsaved</span>}
          </div>
          {!isText && (
            <div className="w-44">
              <Seg
                value={tab}
                onChange={(v) => setTab(v as 'content' | 'framing')}
                options={[
                  { id: 'content', label: 'Source' },
                  { id: 'framing', label: 'Framing' },
                ]}
              />
            </div>
          )}
        </div>

        <div className="space-y-4 p-5">
          {isText ? (
            <>
              <Field label="Original">
                <p className="max-h-20 overflow-y-auto border border-[#1f1f1f] bg-[#0b0b0b] px-2.5 py-2 font-mono text-xs leading-relaxed text-[#707070]">{key}</p>
              </Field>
              <Field label="New text" right={<span className="text-[#707070]">{text.length} chars</span>}>
                <textarea autoFocus rows={5} className={inputCls} value={text} onChange={(e) => setText(e.target.value)} />
              </Field>
            </>
          ) : tab === 'content' ? (
            <Field label={`${kindLabel} path or link`}>
              <input autoFocus className={inputCls} value={src} onChange={(e) => setSrc(e.target.value)} />
            </Field>
          ) : (
            src && (
              <div className="space-y-3">
                <div className="font-mono text-[10px] uppercase tracking-widest text-[#9a9a9a]">Drag the picture to move it</div>
                <div
                  className="relative mx-auto cursor-grab touch-none select-none overflow-hidden border border-[#c5a059] bg-black active:cursor-grabbing"
                  style={{ width: frameW, aspectRatio: String(aspect) }}
                  onPointerDown={onDragStart}
                  onPointerMove={onDragMove}
                  onPointerUp={() => (dragRef.current = null)}
                  onPointerCancel={() => (dragRef.current = null)}
                >
                  {target.mediaTag === 'video' ? (
                    <video src={src} muted autoPlay loop playsInline className="pointer-events-none h-full w-full" style={{ objectFit: (st.fit || 'cover') as any, objectPosition: st.pos, transformOrigin: st.to, transform: st.tr }} />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={src} alt="" draggable={false} className="pointer-events-none h-full w-full" style={{ objectFit: (st.fit || 'cover') as any, objectPosition: st.pos, transformOrigin: st.to, transform: st.tr }} />
                  )}
                </div>
                <div className="grid grid-cols-[4.5rem_1fr_3rem] items-center gap-x-3 gap-y-2 font-mono text-[10px] uppercase tracking-wider text-[#9a9a9a]">
                  <span>Zoom</span>
                  <input type="range" min={1} max={4} step={0.01} value={adj.z} onChange={(e) => setAdj({ ...adj, z: Number(e.target.value) })} className="accent-[#c5a059]" />
                  <span className="text-right text-[#e6c278]">{adj.z.toFixed(2)}x</span>
                  <span>Left / right</span>
                  <input type="range" min={0} max={100} step={0.5} value={adj.x} onChange={(e) => setAdj({ ...adj, x: Number(e.target.value) })} className="accent-[#c5a059]" />
                  <span className="text-right text-[#e6c278]">{Math.round(adj.x)}</span>
                  <span>Up / down</span>
                  <input type="range" min={0} max={100} step={0.5} value={adj.y} onChange={(e) => setAdj({ ...adj, y: Number(e.target.value) })} className="accent-[#c5a059]" />
                  <span className="text-right text-[#e6c278]">{Math.round(adj.y)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#9a9a9a]">Fit</span>
                  <Dropdown
                    className="w-40"
                    value={adj.fit}
                    onPick={(v) => setAdj({ ...adj, fit: v as ImgAdjust['fit'] })}
                    label={{ '': 'Default', cover: 'Fill + crop', contain: 'Show all', fill: 'Stretch' }[adj.fit]}
                    items={[
                      { id: '', label: 'Default' },
                      { id: 'cover', label: 'Fill + crop' },
                      { id: 'contain', label: 'Show all' },
                      { id: 'fill', label: 'Stretch' },
                    ]}
                  />
                  <button type="button" className={btn} onClick={() => setAdj({ ...DEFAULT_ADJ })}>Reset framing</button>
                </div>
              </div>
            )
          )}

          {target.link && (tab === 'content' || isText) && (
            <Field label="Link URL (sits inside a link)">
              <input className={inputCls} value={link} onChange={(e) => setLink(e.target.value)} />
            </Field>
          )}

          <p className="font-mono text-[10px] leading-relaxed text-[#707070]">
            {isText ? 'Changes every place this exact text appears.' : 'Changes every place this file is used, framing included.'} Ctrl+Enter saves.
          </p>
        </div>

        <div className="flex flex-wrap justify-end gap-2 border-t border-[#1f1f1f] px-5 py-3">
          <button type="button" className={btn} onClick={onClose}>Cancel</button>
          <button type="button" className={btn} onClick={onRevert}>Revert to original</button>
          <button type="button" className={gold} onClick={save}>Save</button>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------
type Row = { id: string; kind: 'text' | 'src' | 'href' | 'img'; key: string; value: string };

const KIND_LABEL: Record<Row['kind'], string> = { text: 'Text', src: 'Media', href: 'Link', img: 'Framing' };
const short = (s: string, n = 34) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export default function SiteEditorPanel({
  ov,
  commit,
  hasDraft,
}: {
  ov: Overrides;
  commit: (o: Overrides) => void;
  hasDraft: boolean;
}) {
  const [open, setOpen] = useState(true);
  const [picking, setPicking] = useState(true);
  const [showEdits, setShowEdits] = useState(false);
  const [sections, setSections] = useState<Record<string, boolean>>({ tools: true, changes: true });
  const [target, setTarget] = useState<Target | null>(null);
  const [toast, setToast] = useState<{ msg: string; tone: 'ok' | 'warn' } | null>(null);
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [, tick] = useState(0);

  const hoverRef = useRef<HTMLDivElement>(null);
  const chipRef = useRef<HTMLSpanElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const standsFileRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const past = useRef<Overrides[]>([]);
  const future = useRef<Overrides[]>([]);
  const ovRef = useRef(ov);
  ovRef.current = ov;

  const standsState = useSyncExternalStore(
    subscribeStandsToolbar,
    () => {
      const t = getStandsToolbar();
      return t ? (t.hasDraft ? 2 : 1) : 0;
    },
    () => 0
  );

  const flash = useCallback((msg: string, tone: 'ok' | 'warn' = 'ok') => {
    setToast({ msg, tone });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2000);
  }, []);

  // every user change goes through here so it can be undone
  const change = useCallback(
    (next: Overrides, msg?: string) => {
      past.current = [...past.current.slice(-49), clone(ovRef.current)];
      future.current = [];
      commit(next);
      tick((n) => n + 1);
      if (msg) flash(msg);
    },
    [commit, flash]
  );
  const undo = useCallback(() => {
    const p = past.current.pop();
    if (!p) return;
    future.current.push(clone(ovRef.current));
    commit(p);
    tick((n) => n + 1);
    flash('Undone');
  }, [commit, flash]);
  const redo = useCallback(() => {
    const f = future.current.pop();
    if (!f) return;
    past.current.push(clone(ovRef.current));
    commit(f);
    tick((n) => n + 1);
    flash('Redone');
  }, [commit, flash]);

  // shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
      if (e.altKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setPicking((p) => !p);
      } else if (e.altKey && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (!typing && !target && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        e.shiftKey ? redo() : undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [target, undo, redo]);

  // pick mode: hover frame (with type chip) + click to edit
  useEffect(() => {
    const box = hoverRef.current;
    if (!picking) {
      if (box) box.style.display = 'none';
      return;
    }
    let raf = 0;
    let lx = 0;
    let ly = 0;
    let lt: Element | null = null;
    const draw = () => {
      raf = 0;
      const b = hoverRef.current;
      if (!b) return;
      const t = resolveTarget(lx, ly, lt);
      if (!t) {
        b.style.display = 'none';
        return;
      }
      Object.assign(b.style, {
        display: 'block',
        left: `${t.rect.left - 3}px`,
        top: `${t.rect.top - 3}px`,
        width: `${t.rect.width + 6}px`,
        height: `${t.rect.height + 6}px`,
      });
      if (chipRef.current) chipRef.current.textContent = t.link ? `${t.kind === 'text' ? 'Text' : t.mediaTag} · link` : t.kind === 'text' ? 'Text' : t.mediaTag === 'video' ? 'Video' : 'Image';
    };
    const onMove = (e: MouseEvent) => {
      lx = e.clientX;
      ly = e.clientY;
      lt = e.target as Element;
      if (!raf) raf = requestAnimationFrame(draw);
    };
    const onClick = (e: MouseEvent) => {
      const el = e.target as Element;
      if (el.closest('[data-site-editor-ignore],[data-no-site-edit]')) return;
      e.preventDefault();
      e.stopPropagation();
      const t = resolveTarget(e.clientX, e.clientY, el);
      if (t) setTarget(t);
      else flash('Nothing editable there', 'warn');
    };
    document.addEventListener('mousemove', onMove, true);
    document.addEventListener('click', onClick, true);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('mousemove', onMove, true);
      document.removeEventListener('click', onClick, true);
    };
  }, [picking, flash]);

  // outline every edited element
  useEffect(() => {
    if (!showEdits) return;
    const els = findEdited(ov).map((f) => f.el);
    els.forEach((e) => e.classList.add('bb-ed-edited'));
    return () => els.forEach((e) => e.classList.remove('bb-ed-edited'));
  }, [showEdits, ov]);

  // ---- save / revert for the edit box ----
  const save = (v: { text?: string; src?: string; link?: string; adj?: ImgAdjust }) => {
    if (!target) return;
    const next = clone(ov);
    const set = (m: Record<string, string>, k: string, val: string) => {
      if (val === k) delete m[k];
      else m[k] = val;
    };
    if (target.kind === 'text') set(next.text, target.orig.trim(), v.text ?? '');
    else {
      set(next.src, target.orig, (v.src ?? '').trim());
      if (v.adj && !isDefaultAdj(v.adj)) next.img[target.orig] = v.adj;
      else delete next.img[target.orig];
    }
    if (target.link && v.link !== undefined) set(next.href, target.link.orig, v.link.trim());
    change(next, 'Saved to draft');
    setTarget(null);
  };
  const revert = () => {
    if (!target) return;
    const next = clone(ov);
    if (target.kind === 'text') delete next.text[target.orig.trim()];
    else {
      delete next.src[target.orig];
      delete next.img[target.orig];
    }
    if (target.link) delete next.href[target.link.orig];
    change(next, 'Reverted');
    setTarget(null);
  };

  // ---- changes list ----
  const rows: Row[] = useMemo(() => {
    const r: Row[] = [];
    Object.entries(ov.text).forEach(([k, v]) => r.push({ id: `t:${k}`, kind: 'text', key: k, value: v }));
    Object.entries(ov.src).forEach(([k, v]) => r.push({ id: `s:${k}`, kind: 'src', key: k, value: v }));
    Object.entries(ov.href).forEach(([k, v]) => r.push({ id: `h:${k}`, kind: 'href', key: k, value: v }));
    Object.entries(ov.img).forEach(([k, v]) => r.push({ id: `i:${k}`, kind: 'img', key: k, value: `${v.z.toFixed(2)}x · ${Math.round(v.x)}/${Math.round(v.y)}${v.fit ? ' · ' + v.fit : ''}` }));
    return r;
  }, [ov]);
  const visible = rows.filter(
    (r) =>
      (filter === 'all' || r.kind === filter) &&
      (!query || r.key.toLowerCase().includes(query.toLowerCase()) || r.value.toLowerCase().includes(query.toLowerCase()))
  );

  const removeRow = (r: Row) => {
    const next = clone(ov);
    if (r.kind === 'text') delete next.text[r.key];
    if (r.kind === 'src') delete next.src[r.key];
    if (r.kind === 'href') delete next.href[r.key];
    if (r.kind === 'img') delete next.img[r.key];
    change(next, 'Reverted');
  };
  const locate = (r: Row) => {
    const kind = r.kind === 'img' ? 'src' : r.kind;
    const hit = findEdited({ ...ov, text: r.kind === 'text' ? ov.text : {}, src: kind === 'src' ? { [r.key]: '' } : {}, href: r.kind === 'href' ? ov.href : {} }).find((f) => f.key === r.key);
    if (!hit) return flash('Not on this page (try another tab)', 'warn');
    hit.el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    hit.el.classList.add('bb-ed-flash');
    setTimeout(() => hit.el.classList.remove('bb-ed-flash'), 2400);
  };

  // ---- data actions ----
  const download = (name: string, data: string) => {
    const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };
  const exportJson = () => JSON.stringify({ version: 1, ...ov }, null, 2);
  const doImport = async (file?: File) => {
    if (!file) return;
    try {
      const json = JSON.parse(await file.text());
      if (json && typeof json === 'object' && !Array.isArray(json)) change(normalize(json), 'Imported');
      else flash('That is not a site-content.json', 'warn');
    } catch {
      flash('Could not read that file', 'warn');
    }
  };
  const onDataPick = async (id: string) => {
    if (id === 'download') {
      download('site-content.json', exportJson());
      flash('Exported site-content.json');
    } else if (id === 'copy') {
      try {
        await navigator.clipboard.writeText(exportJson());
        flash('JSON copied');
      } catch {
        flash('Clipboard blocked', 'warn');
      }
    } else if (id === 'import') fileRef.current?.click();
    else if (id === 'reset') {
      if (!confirm('Discard your local draft and reload the published version?')) return;
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {}
      window.location.reload();
    }
  };

  // ---- session ----
  const sess = sessionInfo();
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  const left = sess ? Math.max(0, sess.until - Date.now()) : 0;
  const leftLabel = left > 86_400_000 ? `${Math.floor(left / 86_400_000)}d ${Math.floor((left % 86_400_000) / 3_600_000)}h` : `${Math.floor(left / 3_600_000)}h ${Math.floor((left % 3_600_000) / 60_000)}m`;
  const signOut = () => {
    endSession();
    window.location.replace(stripEditParam());
  };

  const toggle = (k: string) => setSections((s) => ({ ...s, [k]: !s[k] }));
  const n = count(ov);
  const stands = getStandsToolbar();

  return (
    <div data-site-editor-ignore>
      {/* hover frame */}
      <div ref={hoverRef} style={{ display: 'none' }} className="pointer-events-none fixed z-[105]">
        <div className="bb-ed-ants absolute inset-0" />
        <div className="absolute inset-0 bg-[#c5a059]/10" />
        <span ref={chipRef} className="absolute -top-5 left-0 whitespace-nowrap bg-[#c5a059] px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider text-black" />
      </div>

      {/* dock */}
      {open ? (
        <div className="bb-ed-pop fixed bottom-4 left-4 z-[100] w-[min(21rem,calc(100vw-2rem))] border border-[#c5a059] bg-[#090909]/95 shadow-[0_0_30px_rgba(197,160,89,0.22),5px_5px_0_rgba(197,160,89,0.18)] backdrop-blur-sm">
          <div className="flex items-center justify-between gap-2 px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <span className="relative flex h-2.5 w-2.5">
                <span className={`bb-ed-ping absolute inset-0 rounded-full ${hasDraft ? 'bg-[#34d399]' : 'bg-[#9a9a9a]'}`} />
                <span className={`relative h-2.5 w-2.5 rounded-full ${hasDraft ? 'bg-[#34d399]' : 'bg-[#9a9a9a]'}`} />
              </span>
              <span className="truncate font-p5 text-lg uppercase tracking-wide text-white">Site editor</span>
              <span className="border border-[#c5a059]/60 px-1.5 font-mono text-[10px] text-[#e6c278]">{n}</span>
            </div>
            <div className="flex items-center gap-1">
              <button type="button" className={`${btn} !px-2`} onClick={undo} disabled={!past.current.length} title="Undo (Ctrl+Z)" aria-label="Undo"><Icon.undo /></button>
              <button type="button" className={`${btn} !px-2`} onClick={redo} disabled={!future.current.length} title="Redo (Ctrl+Shift+Z)" aria-label="Redo"><Icon.redo /></button>
              <button type="button" className={`${btn} !px-2`} onClick={() => setOpen(false)} title="Collapse (Alt+E)" aria-label="Collapse">–</button>
            </div>
          </div>

          <div className="max-h-[60vh] overflow-y-auto">
            <Section title="Tools" open={!!sections.tools} onToggle={() => toggle('tools')}>
              <Seg value={picking ? 'pick' : 'browse'} onChange={(v) => setPicking(v === 'pick')} options={[{ id: 'pick', label: 'Pick & edit' }, { id: 'browse', label: 'Browse site' }]} />
              <Switch on={showEdits} onChange={setShowEdits} label="Outline edited items" />
              <p className="font-mono text-[9px] leading-relaxed text-[#707070]">Alt+P switches mode. Click any text, image, video or link while picking.</p>
            </Section>

            <Section title="Changes" badge={<span className="text-[#707070]">{visible.length}/{rows.length}</span>} open={!!sections.changes} onToggle={() => toggle('changes')}>
              <div className="flex gap-2">
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search changes" className={`${inputCls} !py-1.5 !text-xs`} />
                <Dropdown
                  align="right"
                  value={filter}
                  onPick={setFilter}
                  className="w-24 shrink-0"
                  label={filter === 'all' ? 'All' : KIND_LABEL[filter as Row['kind']]}
                  items={[{ id: 'all', label: 'All' }, ...(['text', 'src', 'href', 'img'] as const).map((k) => ({ id: k, label: KIND_LABEL[k] }))]}
                />
              </div>
              <ul className="max-h-48 space-y-1 overflow-y-auto pr-0.5">
                {visible.length === 0 && <li className="py-3 text-center font-mono text-[10px] uppercase tracking-widest text-[#555]">{rows.length ? 'No matches' : 'No changes yet'}</li>}
                {visible.map((r) => (
                  <li key={r.id} className="group flex items-center gap-2 border border-[#1f1f1f] bg-[#0b0b0b] px-2 py-1.5 transition-colors hover:border-[#c5a059]/60">
                    <span className="shrink-0 bg-[#c5a059]/15 px-1 font-mono text-[8px] uppercase tracking-wider text-[#e6c278]">{KIND_LABEL[r.kind]}</span>
                    <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-[#bcbcbc]" title={`${r.key}  →  ${r.value}`}>
                      <span className="text-[#707070]">{short(r.key.split('/').pop() || r.key, 16)}</span> → {short(r.value, 20)}
                    </span>
                    <button type="button" className="font-mono text-[10px] text-[#9a9a9a] opacity-0 transition-opacity hover:text-[#e6c278] group-hover:opacity-100" onClick={() => locate(r)} title="Locate on this page">◎</button>
                    <button type="button" className="font-mono text-[10px] text-[#9a9a9a] opacity-0 transition-opacity hover:text-[#f87171] group-hover:opacity-100" onClick={() => removeRow(r)} title="Revert this change">✕</button>
                  </li>
                ))}
              </ul>
            </Section>

            {standsState > 0 && (
              <Section title="Stands" badge={standsState === 2 ? <span className="text-[#34d399]">draft</span> : undefined} open={!!sections.stands} onToggle={() => toggle('stands')}>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" className={btn} onClick={() => stands?.onAdd()}>+ Stand</button>
                  <button type="button" className={btn} onClick={() => standsFileRef.current?.click()}>Import</button>
                  <button type="button" className={gold} onClick={() => stands?.onExport()}>Export stands.json</button>
                  <button type="button" className={btn} onClick={() => stands?.onReset()}>Reset stands</button>
                </div>
              </Section>
            )}

            <Section title="Data" open={!!sections.data} onToggle={() => toggle('data')}>
              <div className="flex gap-2">
                <button type="button" className={`${gold} flex-1`} onClick={() => onDataPick('download')}>Export site-content.json</button>
                <Dropdown
                  up
                  align="right"
                  label="More"
                  className="w-24"
                  onPick={onDataPick}
                  items={[
                    { id: 'copy', label: 'Copy JSON' },
                    { id: 'import', label: 'Import file…' },
                    { id: 'reset', label: 'Reset draft', danger: true },
                  ]}
                />
              </div>
              <p className="font-mono text-[9px] leading-relaxed text-[#707070]">Drop the exported file into public/data/ and push to publish.</p>
            </Section>

            <Section title="Session" badge={<span className="text-[#707070]">{leftLabel} left</span>} open={!!sections.session} onToggle={() => toggle('session')}>
              <div className="flex gap-2">
                <Dropdown
                  up
                  label="Extend…"
                  className="flex-1"
                  onPick={(id) => {
                    const c = SESSION_CHOICES.find((x) => x.id === id);
                    if (c) {
                      extendSession(c.ms);
                      tick((v) => v + 1);
                      flash(`Signed in for ${c.label}`);
                    }
                  }}
                  items={SESSION_CHOICES.map((c) => ({ id: c.id, label: c.label }))}
                />
                <button type="button" className={btn} onClick={signOut}>Sign out</button>
              </div>
            </Section>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          title="Open site editor (Alt+E)"
          className="bb-ed-pop fixed bottom-4 left-4 z-[100] flex items-center gap-2 border border-[#c5a059] bg-[#090909] px-3 py-2 font-mono text-[10px] uppercase tracking-wider text-[#e6c278] shadow-[0_0_20px_rgba(197,160,89,0.3)] transition-colors hover:bg-[#c5a059] hover:text-black"
        >
          <span className="h-2 w-2 rotate-45 bg-current" />
          Editor · {n}
        </button>
      )}

      <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { doImport(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={standsFileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) getStandsToolbar()?.onImport(f); e.target.value = ''; }} />

      {target && <EditBox target={target} ov={ov} onSave={save} onRevert={revert} onClose={() => setTarget(null)} />}

      {toast && (
        <div key={toast.msg} className={`bb-ed-pop fixed bottom-4 left-1/2 z-[220] -translate-x-1/2 border bg-[#0b0b0b] px-4 py-2 font-mono text-xs ${toast.tone === 'warn' ? 'border-[#fbbf24] text-[#fbbf24]' : 'border-[#34d399] text-[#34d399]'}`}>
          {toast.msg}
        </div>
      )}
    </div>
  );
}
