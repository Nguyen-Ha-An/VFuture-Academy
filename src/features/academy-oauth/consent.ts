import 'server-only';
import { cookies } from 'next/headers';
import { ApiError } from '@/lib/api';
import { browserCookie, callback, issuer } from './provider';
import { digest, oauthStore, secret } from './store';

export async function consentRequest(id: string, decision?: 'approve' | 'deny', user?: string) {
  const browser = (await cookies()).get(browserCookie)?.value;
  if (!browser || !/^[\w-]{43}$/.test(id)) throw new ApiError(410,'AUTHORIZATION_EXPIRED','Restart from ChatGPT');
  const code = secret();
  const params = await oauthStore<{ state: string; scopes: string[] } | null>(decision ?? 'inspect', {
    id: digest(id), browser: digest(browser), user, code: digest(code),
  });
  if (!params) throw new ApiError(410,'AUTHORIZATION_EXPIRED','Restart from ChatGPT');
  const target = new URL(callback);
  target.searchParams.set('iss', issuer());
  target.searchParams.set('state', params.state);
  if (decision === 'approve') target.searchParams.set('code', code);
  else target.searchParams.set('error','access_denied');
  return { scopes: params.scopes, redirectUrl: target.href };
}
