'use client';

// "Unlock editing" box: gold frame, passphrase field with show/hide + caps-lock
// warning, attempts counter, lockout countdown, and a session-length dropdown.

import { useEffect, useRef, useState } from 'react';
import {
  SESSION_CHOICES,
  lockRemaining,
  startSession,
  stripEditParam,
  verifyPassphrase,
} from '@/app/lib/editAuth';
import { Dropdown, Icon } from './editorUI';

export default function EditSignIn() {
  const [pass, setPass] = useState('');
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [shake, setShake] = useState(0);
  const [lock, setLock] = useState(0);
  const [session, setSession] = useState<string>('12h');
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
    setLock(lockRemaining());
  }, []);

  // lockout countdown
  useEffect(() => {
    if (lock <= 0) return;
    const t = setInterval(() => setLock(lockRemaining()), 500);
    return () => clearInterval(t);
  }, [lock > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const cancel = () => {
    window.location.replace(stripEditParam());
  };

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy || !pass || lock > 0) return;
    setBusy(true);
    setMsg('');
    const r = await verifyPassphrase(pass);
    setBusy(false);
    if (r.ok) {
      const ms = SESSION_CHOICES.find((c) => c.id === session)?.ms ?? 12 * 3600_000;
      startSession(ms);
      window.location.replace(stripEditParam());
      return;
    }
    setShake((n) => n + 1);
    setPass('');
    input.current?.focus();
    if (r.reason === 'wrong') setMsg(`Wrong passphrase. ${r.left} ${r.left === 1 ? 'try' : 'tries'} left before a cooldown.`);
    else if (r.reason === 'locked') {
      setLock(r.retryIn);
      setMsg('Too many attempts.');
    } else if (r.reason === 'unconfigured')
      setMsg('No passphrase is set up yet. Add NEXT_PUBLIC_EDIT_HASH to .env.local (see app/lib/editAuth.ts) and restart.');
    else setMsg('Sign-in needs HTTPS or localhost.');
  };

  return (
    <div
      data-site-editor-ignore
      className="bb-ed-fade fixed inset-0 z-[200] flex items-center justify-center bg-black/80 p-4 backdrop-blur-[2px]"
      onKeyDown={(e) => e.key === 'Escape' && cancel()}
    >
      <div className="p5-stars pointer-events-none absolute inset-0 opacity-50" />
      <form
        key={shake}
        onSubmit={submit}
        className={`relative w-full max-w-sm border-2 border-[#c5a059] bg-[#090909] p-6 shadow-[0_0_50px_rgba(197,160,89,0.28),8px_8px_0_rgba(197,160,89,0.25)] ${
          shake ? 'bb-ed-shake' : 'bb-ed-pop'
        }`}
      >
        <div className="absolute right-0 top-0 h-0 w-0 border-l-[34px] border-t-[34px] border-l-transparent border-t-[#c5a059]" />

        <div className="mb-5 flex items-center gap-3">
          <span className="relative flex h-10 w-10 items-center justify-center border border-[#c5a059] bg-[#c5a059]/10 text-[#e6c278]">
            <Icon.lock />
            {lock > 0 && <span className="bb-ed-ping absolute inset-0 border border-[#f87171]" />}
          </span>
          <div>
            <h2 className="font-p5 text-2xl uppercase tracking-wide text-white">Unlock editing</h2>
            <p className="font-mono text-[10px] uppercase tracking-widest text-[#9a9a9a]">Owner sign-in</p>
          </div>
        </div>

        <label className="block">
          <span className="mb-1 block font-mono text-[10px] uppercase tracking-widest text-[#9a9a9a]">Passphrase</span>
          <div className="relative">
            <input
              ref={input}
              type={show ? 'text' : 'password'}
              value={pass}
              disabled={busy || lock > 0}
              autoComplete="current-password"
              spellCheck={false}
              onChange={(e) => setPass(e.target.value)}
              onKeyUp={(e) => setCaps(e.getModifierState?.('CapsLock') ?? false)}
              className="w-full border border-[#3a3a3a] bg-[#0b0b0b] py-2.5 pl-3 pr-10 font-mono text-sm text-[#e6c278] outline-none transition-colors focus:border-[#c5a059] disabled:opacity-50"
            />
            <button
              type="button"
              tabIndex={-1}
              aria-label={show ? 'Hide passphrase' : 'Show passphrase'}
              onClick={() => setShow((s) => !s)}
              className="absolute right-0 top-0 flex h-full w-10 items-center justify-center text-[#9a9a9a] transition-colors hover:text-[#e6c278]"
            >
              <Icon.eye off={show} />
            </button>
          </div>
        </label>

        <div className="mt-2 min-h-[2.4rem] font-mono text-[10px] leading-relaxed">
          {caps && <p className="text-[#fbbf24]">Caps Lock is on.</p>}
          {lock > 0 ? (
            <p className="text-[#f87171]">Locked. Try again in {lock}s.</p>
          ) : (
            msg && <p className="text-[#f87171]">{msg}</p>
          )}
        </div>

        <div className="mt-2 flex items-center gap-2">
          <span className="font-mono text-[10px] uppercase tracking-widest text-[#9a9a9a]">Stay signed in</span>
          <Dropdown
            up
            value={session}
            onPick={setSession}
            label={SESSION_CHOICES.find((c) => c.id === session)?.label}
            items={SESSION_CHOICES.map((c) => ({ id: c.id, label: c.label }))}
            className="w-32"
          />
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={cancel}
            className="border border-[#3a3a3a] bg-[#0b0b0b] px-4 py-2 font-mono text-[10px] uppercase tracking-wider text-[#e6c278] transition-colors hover:border-[#c5a059]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || !pass || lock > 0}
            className="bg-[#c5a059] px-5 py-2 font-mono text-[10px] font-bold uppercase tracking-wider text-black transition-all hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy ? 'Checking…' : 'Unlock'}
          </button>
        </div>
      </form>
    </div>
  );
}
