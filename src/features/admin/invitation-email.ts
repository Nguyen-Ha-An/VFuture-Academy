import 'server-only';
import { env } from '@/lib/env';
import type { InvitationCreated, ManagedInvitation } from './management-contracts';

export async function invitationResponse(
  request: Request, invitation: ManagedInvitation, token: string,
): Promise<InvitationCreated> {
  const inviteUrl = new URL(`/invite/${token}`, env.NEXT_PUBLIC_APP_URL).href;
  const fallback = { ...invitation, inviteUrl, emailSubmitted: false };
  const host = process.env.ACADEMY_INVITATION_FUNCTION_HOST;
  const key = process.env.ACADEMY_INVITATION_FUNCTION_KEY;
  if (!host || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)?\.azurewebsites\.net$/.test(host) || !key ||
      !inviteUrl.startsWith('https://academy.vfuturelabs.org/invite/') ||
      process.env.VERCEL_ENV !== 'production') return fallback;

  // The write has committed. A mail timeout must never trigger another issue or rotation.
  try {
    const { id, email, expiresAt, roleId } = invitation;
    const locale = /(?:^|;\s*)locale=en(?:;|$)/.test(request.headers.get('cookie') ?? '') ? 'en' : 'vi';
    const response = await fetch(`https://${host}/api/invitations/send`, {
      method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/json', 'x-functions-key': key },
      body: JSON.stringify({ id, email, expiresAt, roleId, token, locale }),
    });
    return { ...fallback, emailSubmitted: response.status === 202 };
  } catch {
    return fallback;
  }
}
