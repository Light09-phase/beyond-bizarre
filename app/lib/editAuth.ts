// app/lib/editAuth.ts
// ============================================================================
// Owner sign-in for site edit mode + the small bridge the Abilities page uses to
// hand its stand actions to the editor.
//
// SETUP (one time):
//   1. Pick a passphrase and hash it:
//        node -e "console.log(require('crypto').createHash('sha256').update('YOUR PASSPHRASE').digest('hex'))"
//   2. Put the result in .env.local:
//        NEXT_PUBLIC_EDIT_HASH=<that hex string>
//   3. Restart `next dev`. Visit any page with ?edit=1 to get the sign-in box.
//
// NOTE: this is a convenience gate for the editing UI. Anything that ships to the
// browser (including the hash) is visible to a determined visitor, so the real
// protection is that edits are only a local draft until YOU export the JSON and
// push it. Never reuse a passphrase you use anywhere else.
// ============================================================================

export const EDIT_FLAG_KEY = 'bb-edit-session';
const FAIL_KEY = 'bb-edit-fails';
// SHA-256 of the passphrase. Hardcoded so it no longer depends on .env.local.
const HASH = '104980fe29e804cc8586350bddb30b9da30a9ba6515b2ca751c0a9d0c98ec30a';

export const SESSION_CHOICES = [
  { id: '1h', label: '1 hour', ms: 1 * 3600_000 },
  { id: '12h', label: '12 hours', ms: 12 * 3600_000 },
  { id: '7d', label: '7 days', ms: 7 * 24 * 3600_000 },
] as const;

// ---------- session ----------
interface Session {
  until: number;
}

function readSession(): Session | null {
  try {
    const raw = localStorage.getItem(EDIT_FLAG_KEY);
    if (!raw) return null;
    if (raw === '1') return null; // legacy flag with no expiry: ask again once
    const s = JSON.parse(raw) as Session;
    if (typeof s?.until === 'number' && s.until > Date.now()) return s;
    localStorage.removeItem(EDIT_FLAG_KEY);
  } catch {}
  return null;
}

export function sessionInfo(): Session | null {
  if (typeof window === 'undefined') return null;
  return readSession();
}

export function startSession(ms: number) {
  try {
    localStorage.setItem(EDIT_FLAG_KEY, JSON.stringify({ until: Date.now() + ms }));
  } catch {}
}

export function extendSession(ms: number) {
  startSession(ms);
}

export function endSession() {
  try {
    localStorage.removeItem(EDIT_FLAG_KEY);
  } catch {}
}

/** True when the owner is signed in. `?edit=0` signs out. Safe to call on every render. */
export function readEditFlag(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (new URLSearchParams(window.location.search).get('edit') === '0') endSession();
  } catch {}
  return !!readSession();
}

/** True when the URL asks for editing (?edit=1) but nobody is signed in yet. */
export function wantsSignIn(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('edit') === '1' && !readSession();
  } catch {
    return false;
  }
}

export function stripEditParam() {
  const u = new URL(window.location.href);
  u.searchParams.delete('edit');
  return u.pathname + (u.search || '') + u.hash;
}

// ---------- passphrase check with throttling ----------
export type VerifyResult =
  | { ok: true }
  | { ok: false; reason: 'wrong'; left: number }
  | { ok: false; reason: 'locked'; retryIn: number }
  | { ok: false; reason: 'unconfigured' | 'insecure' };

interface Fails {
  n: number;
  until: number;
}
const readFails = (): Fails => {
  try {
    return JSON.parse(localStorage.getItem(FAIL_KEY) || '') as Fails;
  } catch {
    return { n: 0, until: 0 };
  }
};
const writeFails = (f: Fails) => {
  try {
    if (f.n === 0) localStorage.removeItem(FAIL_KEY);
    else localStorage.setItem(FAIL_KEY, JSON.stringify(f));
  } catch {}
};

export function lockRemaining(): number {
  const f = readFails();
  return Math.max(0, Math.ceil((f.until - Date.now()) / 1000));
}

async function sha256Hex(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function verifyPassphrase(pass: string): Promise<VerifyResult> {
  if (!HASH) return { ok: false, reason: 'unconfigured' };
  if (typeof crypto === 'undefined' || !crypto.subtle) return { ok: false, reason: 'insecure' };

  const locked = lockRemaining();
  if (locked > 0) return { ok: false, reason: 'locked', retryIn: locked };

  const got = await sha256Hex(pass);
  let diff = got.length ^ HASH.length;
  for (let i = 0; i < Math.max(got.length, HASH.length); i++) diff |= (got.charCodeAt(i) || 0) ^ (HASH.charCodeAt(i) || 0);

  if (diff === 0) {
    writeFails({ n: 0, until: 0 });
    return { ok: true };
  }
  const f = readFails();
  const n = (f.n || 0) + 1;
  // 5 free tries, then 15s, 30s, 60s ... capped at 10 minutes
  const extra = n - 5;
  const until = extra >= 0 ? Date.now() + Math.min(600, 15 * 2 ** extra) * 1000 : 0;
  writeFails({ n, until });
  if (until) return { ok: false, reason: 'locked', retryIn: Math.ceil((until - Date.now()) / 1000) };
  return { ok: false, reason: 'wrong', left: 5 - n };
}

// ---------- stand-actions bridge (Abilities -> editor) ----------
export interface StandsToolbar {
  hasDraft: boolean;
  onAdd: () => void;
  onReset: () => void;
  onExport: () => void;
  onImport: (file: File) => void;
}

let toolbar: StandsToolbar | null = null;
const subs = new Set<() => void>();

export function registerStandsToolbar(t: StandsToolbar | null) {
  const before = toolbar ? (toolbar.hasDraft ? 2 : 1) : 0;
  toolbar = t;
  const after = toolbar ? (toolbar.hasDraft ? 2 : 1) : 0;
  if (before !== after) subs.forEach((f) => f());
}
export const getStandsToolbar = () => toolbar;
export function subscribeStandsToolbar(cb: () => void) {
  subs.add(cb);
  return () => {
    subs.delete(cb);
  };
}