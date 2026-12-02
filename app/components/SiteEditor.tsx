'use client';

// ============================================================================
// SITE-WIDE EDITOR (host)
// Render once in app/page.tsx. For visitors this only applies the published
// /data/site-content.json (and does nothing at all if that file is empty).
// The editor UI and the sign-in box are separate chunks that only download when
// ?edit=1 is used or an owner session exists.
// ============================================================================

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { readEditFlag, wantsSignIn } from '@/app/lib/editAuth';
import { useSiteOverrides } from '@/app/lib/siteOverrides';

const Panel = dynamic(() => import('./SiteEditorPanel'), { ssr: false });
const SignIn = dynamic(() => import('./EditSignIn'), { ssr: false });

export default function SiteEditor() {
  const [mode, setMode] = useState<'unknown' | 'viewer' | 'signin' | 'owner'>('unknown');

  useEffect(() => {
    setMode(readEditFlag() ? 'owner' : wantsSignIn() ? 'signin' : 'viewer');
  }, []);

  const { ov, commit, hasDraft } = useSiteOverrides(mode === 'unknown' ? null : mode === 'owner');

  if (mode === 'signin') return <SignIn />;
  if (mode === 'owner') return <Panel ov={ov} commit={commit} hasDraft={hasDraft} />;
  return null;
}
