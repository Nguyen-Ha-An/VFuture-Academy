'use client';

import { useSyncExternalStore } from 'react';
import { safeInternalPath } from '@/lib/safe-internal-path';

function subscribe(listener: () => void) {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

// A fragment never reaches middleware. Browsers can carry it onto the login page
// after a redirect. Only restore simple activity/section IDs, never auth payloads.
export function useAuthDestination(requested: string | null) {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => '');
  const path = safeInternalPath(requested);
  if (!requested || !path.startsWith('/app/') || path.includes('#') || path.length + hash.length > 2048) return path;
  return /^#[a-zA-Z0-9_.-]{1,128}$/.test(hash) ? path + hash : path;
}
