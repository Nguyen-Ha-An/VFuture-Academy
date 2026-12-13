import { routes } from '@/lib/routes';
import { safeInternalPath } from '@/lib/safe-internal-path';

// Keep the provider's registered callback URL exact. This temporary path is a navigation
// hint only. The server still requires the independent, session-bound recovery receipt.
export const RECOVERY_RETURN_COOKIE = 'academy_recovery_return';

export function recoveryReturnPath(value?: string | null) {
  const path = safeInternalPath(value && value.length <= 2048 ? value : null);
  return path !== routes.learner.dashboard() ? path : undefined;
}

export function rememberRecoveryReturn(value: string | undefined) {
  const encoded = value && encodeURIComponent(value);
  const target = encoded && encoded.length <= 3400 ? encoded : '';
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  try {
    document.cookie = `${RECOVERY_RETURN_COOKIE}=${target}; Max-Age=${target ? 600 : 0}; Path=${routes.auth.recovery()}; SameSite=Lax${secure}`;
  } catch { /* A blocked preference cookie must not invalidate a reset. */ }
}
