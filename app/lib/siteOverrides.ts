// app/lib/siteOverrides.ts
// The engine behind the site editor: loads /data/site-content.json, applies it on
// top of the page (text / image src / link href / image framing), and keeps it
// applied as React re-renders. Viewers only pay for this when the file actually
// contains overrides; the editor UI itself is code-split (SiteEditorPanel).

import { useCallback, useEffect, useRef, useState } from 'react';

export interface ImgAdjust {
  x: number;
  y: number;
  z: number;
  fit: '' | 'cover' | 'contain' | 'fill';
}
export interface Overrides {
  text: Record<string, string>;
  src: Record<string, string>;
  href: Record<string, string>;
  img: Record<string, ImgAdjust>;
}

export const DEFAULT_ADJ: ImgAdjust = { x: 50, y: 50, z: 1, fit: '' };
export const isDefaultAdj = (a: ImgAdjust) => a.x === 50 && a.y === 50 && a.z === 1 && a.fit === '';
export const EMPTY: Overrides = { text: {}, src: {}, href: {}, img: {} };
export const DRAFT_KEY = 'bb-site-draft-v1';
export const PUBLISHED_URL = '/data/site-content.json';

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'NOSCRIPT', 'INPUT', 'SELECT', 'OPTION', 'TITLE']);
export const SRC_SEL = 'img[src],video[src],source[src]';

const has = (m: Record<string, string>, k: string) => Object.prototype.hasOwnProperty.call(m, k);
export const getOr = (m: Record<string, string>, k: string) => (has(m, k) ? m[k] : k);
export const isIgnored = (el: Element | null) => !!el?.closest('[data-site-editor-ignore],[data-no-site-edit]');
export const count = (o: Overrides) =>
  Object.keys(o.text).length + Object.keys(o.src).length + Object.keys(o.href).length + Object.keys(o.img).length;
export const clone = (o: Overrides): Overrides => ({ text: { ...o.text }, src: { ...o.src }, href: { ...o.href }, img: { ...o.img } });

export function normalize(j: any): Overrides {
  const pick = (o: any): Record<string, string> =>
    o && typeof o === 'object'
      ? (Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === 'string')) as Record<string, string>)
      : {};
  const img: Record<string, ImgAdjust> = {};
  if (j?.img && typeof j.img === 'object') {
    for (const [k, v] of Object.entries<any>(j.img)) {
      if (!v || typeof v !== 'object') continue;
      const num = (n: any, d: number, lo: number, hi: number) => (typeof n === 'number' && isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d);
      const a: ImgAdjust = {
        x: num(v.x, 50, 0, 100),
        y: num(v.y, 50, 0, 100),
        z: num(v.z, 1, 1, 4),
        fit: ['cover', 'contain', 'fill'].includes(v.fit) ? v.fit : '',
      };
      if (!isDefaultAdj(a)) img[k] = a;
    }
  }
  return { text: pick(j?.text), src: pick(j?.src), href: pick(j?.href), img };
}

// ----------------------------------------------------------------------------
// Applying overrides to the live DOM (original values are remembered so edits can be reverted)
// ----------------------------------------------------------------------------
const textRec = new WeakMap<Text, { orig: string; shown: string }>();
const attrRec = new WeakMap<Element, Record<string, { orig: string; shown: string }>>();
const adjRec = new WeakMap<HTMLElement, { fit: string; pos: string; tr: string; to: string }>();

export const originalText = (n: Text) => {
  const cur = n.nodeValue ?? '';
  const r = textRec.get(n);
  return r && cur === r.shown ? r.orig : cur;
};
export const originalAttr = (el: Element, attr: string) => {
  const cur = el.getAttribute(attr) ?? '';
  const r = attrRec.get(el)?.[attr];
  return r && cur === r.shown ? r.orig : cur;
};

function applyText(node: Text, map: Record<string, string>) {
  const parent = node.parentElement;
  if (!parent || SKIP_TAGS.has(parent.tagName) || isIgnored(parent)) return;
  const cur = node.nodeValue ?? '';
  const orig = originalText(node);
  const key = orig.trim();
  let shown = orig;
  if (key && has(map, key)) {
    const lead = orig.match(/^\s*/)![0];
    const trail = orig.match(/\s*$/)![0];
    shown = lead + map[key] + trail;
  }
  if (cur !== shown) node.nodeValue = shown;
  textRec.set(node, { orig, shown });
}

function applyAttr(el: Element, attr: string, map: Record<string, string>) {
  if (isIgnored(el) || !el.hasAttribute(attr)) return;
  const cur = el.getAttribute(attr) as string;
  const orig = originalAttr(el, attr);
  const shown = has(map, orig) ? map[orig] : orig;
  if (cur !== shown) {
    el.setAttribute(attr, shown);
    if (el.tagName === 'SOURCE') (el.parentElement as HTMLMediaElement | null)?.load?.();
  }
  const recs = attrRec.get(el) ?? {};
  recs[attr] = { orig, shown };
  attrRec.set(el, recs);
}

export function styleFor(a: ImgAdjust) {
  return { fit: a.fit, pos: `${a.x}% ${a.y}%`, tr: a.z !== 1 ? `scale(${a.z})` : '', to: `${a.x}% ${a.y}%` };
}

function applyAdjust(el: HTMLElement, map: Record<string, ImgAdjust>) {
  if (isIgnored(el)) return;
  const a = map[originalAttr(el, 'src')];
  let rec = adjRec.get(el);
  if (!a) {
    if (rec) {
      el.style.objectFit = rec.fit;
      el.style.objectPosition = rec.pos;
      el.style.transform = rec.tr;
      el.style.transformOrigin = rec.to;
      adjRec.delete(el);
    }
    return;
  }
  if (!rec) {
    rec = { fit: el.style.objectFit, pos: el.style.objectPosition, tr: el.style.transform, to: el.style.transformOrigin };
    adjRec.set(el, rec);
  }
  const st = styleFor(a);
  el.style.objectFit = st.fit || rec.fit;
  el.style.objectPosition = st.pos;
  el.style.transformOrigin = st.to;
  el.style.transform = st.tr || rec.tr;
}

function applyElementAttrs(el: Element, ov: Overrides) {
  if (el.matches(SRC_SEL)) applyAttr(el, 'src', ov.src);
  if (el.matches('a[href]')) applyAttr(el, 'href', ov.href);
  if (el.matches('img[src],video[src]')) applyAdjust(el as HTMLElement, ov.img);
}

export function applyTree(root: Node, ov: Overrides) {
  if (root.nodeType === Node.TEXT_NODE) return applyText(root as Text, ov.text);
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  const el = root as Element;
  if (isIgnored(el)) return;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let n: Node | null;
  while ((n = walker.nextNode())) applyText(n as Text, ov.text);
  applyElementAttrs(el, ov);
  el.querySelectorAll(`${SRC_SEL},a[href]`).forEach((e) => applyElementAttrs(e, ov));
}

/** Elements on the page currently showing an override (used by "show edits" + "locate"). */
export function findEdited(ov: Overrides) {
  const out: { kind: 'text' | 'src' | 'href'; key: string; el: Element }[] = [];
  const texts = new Set(Object.keys(ov.text));
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n: Node | null;
  while ((n = walker.nextNode())) {
    const p = (n as Text).parentElement;
    if (!p || isIgnored(p) || SKIP_TAGS.has(p.tagName)) continue;
    const key = originalText(n as Text).trim();
    if (key && texts.has(key)) out.push({ kind: 'text', key, el: p });
  }
  document.querySelectorAll(SRC_SEL).forEach((e) => {
    const k = originalAttr(e, 'src');
    if (!isIgnored(e) && Object.prototype.hasOwnProperty.call(ov.src, k)) out.push({ kind: 'src', key: k, el: e });
  });
  document.querySelectorAll('a[href]').forEach((e) => {
    const k = originalAttr(e, 'href');
    if (!isIgnored(e) && Object.prototype.hasOwnProperty.call(ov.href, k)) out.push({ kind: 'href', key: k, el: e });
  });
  return out;
}

// ----------------------------------------------------------------------------
// Hook: load + apply + keep applied
// ----------------------------------------------------------------------------
/** `edit` is null until we know whether the owner is signed in (avoids a double fetch). */
export function useSiteOverrides(edit: boolean | null) {
  const [ov, setOv] = useState<Overrides>(EMPTY);
  const [hasDraft, setHasDraft] = useState(false);
  const ovRef = useRef<Overrides>(EMPTY);

  const commit = useCallback((next: Overrides) => {
    ovRef.current = next;
    setOv(next);
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(next));
      setHasDraft(true);
    } catch {
      /* storage full or blocked */
    }
    applyTree(document.body, next);
  }, []);

  useEffect(() => {
    if (edit === null) return;
    let cancelled = false;
    let mo: MutationObserver | null = null;
    let queue: MutationRecord[] = [];
    let raf = 0;

    const flush = () => {
      raf = 0;
      const cur = ovRef.current;
      const recs = queue;
      queue = [];
      for (const r of recs) {
        if (r.type === 'childList') r.addedNodes.forEach((n) => applyTree(n, cur));
        else if (r.type === 'characterData') applyTree(r.target, cur);
        else if (r.target instanceof Element) applyElementAttrs(r.target, cur);
      }
    };

    const startObserver = () => {
      if (mo) return;
      mo = new MutationObserver((records) => {
        if (!count(ovRef.current)) return;
        queue.push(...records);
        if (!raf) raf = requestAnimationFrame(flush); // batch, don't run per mutation
      });
      mo.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['src', 'href'],
      });
    };

    (async () => {
      let base: Overrides = EMPTY;
      try {
        // published file is static: let the browser/CDN cache it, revalidate in the background
        const res = await fetch(PUBLISHED_URL, { cache: edit ? 'no-store' : 'default' });
        if (res.ok) base = normalize(await res.json());
      } catch {
        /* no published file yet */
      }
      if (edit) {
        try {
          const raw = localStorage.getItem(DRAFT_KEY);
          if (raw) {
            base = normalize(JSON.parse(raw));
            if (!cancelled) setHasDraft(true);
          }
        } catch {
          /* ignore corrupt draft */
        }
      }
      if (cancelled) return;
      ovRef.current = base;
      setOv(base);
      // viewers with an empty file never get an observer at all; the editor always does
      if (edit || count(base)) startObserver();
      if (count(base)) applyTree(document.body, base);
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      mo?.disconnect();
    };
  }, [edit]);

  return { ov, commit, hasDraft, setHasDraft };
}
