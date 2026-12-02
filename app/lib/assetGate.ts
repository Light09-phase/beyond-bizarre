// app/lib/assetGate.ts
// Lets the page transition (StarWipe) stay up until the NEW page has actually
// loaded what it needs, instead of lifting after a fixed time.
//
//  - Anything that fetches data before it can render calls beginHold() and
//    invokes the returned release() once its state is set (see Ability.tsx).
//  - After that the gate waits for every real <img> that is on screen (or within
//    ~1.5 screens of it) to load + decode, re-scanning until nothing new shows up.
//  - It never waits forever: `max` is a hard cap, so a broken link can't trap you.

let holds = 0;
const waiters = new Set<() => void>();

export function beginHold(): () => void {
  holds += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds -= 1;
    if (holds <= 0) {
      holds = 0;
      waiters.forEach((w) => w());
      waiters.clear();
    }
  };
}

const REAL_SRC = /^(https?:|\/|data:|blob:)/i;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

function pendingImages(): HTMLImageElement[] {
  const vh = window.innerHeight || 800;
  const out: HTMLImageElement[] = [];
  document.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') || '';
    if (!REAL_SRC.test(src) || img.complete) return;
    // lazy images far below the fold are not part of "what you see on arrival"
    if (img.loading === 'lazy' && img.getBoundingClientRect().top > vh * 1.5) return;
    out.push(img);
  });
  return out;
}

function waitImage(img: HTMLImageElement) {
  return new Promise<void>((resolve) => {
    const done = () => {
      // decode off-thread so the first paint after the wipe doesn't hitch
      (img.decode ? img.decode() : Promise.resolve()).catch(() => {}).then(() => resolve());
    };
    img.addEventListener('load', done, { once: true });
    img.addEventListener('error', () => resolve(), { once: true });
    if (img.complete) done();
  });
}

export async function waitForPageReady({ min = 250, max = 9000 }: { min?: number; max?: number } = {}) {
  const t0 = performance.now();

  const work = (async () => {
    await frame();
    await frame(); // let React mount the new tab first
    let quiet = 0;
    while (quiet < 2) {
      if (holds > 0) {
        await Promise.race([new Promise<void>((r) => waiters.add(r)), sleep(120)]);
        quiet = 0;
        continue;
      }
      const pending = pendingImages();
      if (pending.length) {
        await Promise.all(pending.map(waitImage));
        quiet = 0;
      } else {
        await sleep(70);
        quiet += 1;
      }
    }
    try {
      await (document as any).fonts?.ready;
    } catch {}
  })();

  await Promise.race([work, sleep(max)]);
  const left = min - (performance.now() - t0);
  if (left > 0) await sleep(left);
}
