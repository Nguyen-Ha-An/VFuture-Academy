import { createHash } from 'node:crypto';
import { z } from 'zod';
import { ApiError, withHandler, ok, parseBody } from '@/lib/api';
import { getActor } from '@/lib/permissions';
import { academyBackend } from '@/lib/identity/provider';
import { supabaseService } from '@/lib/supabase/server';
import { assertSameOrigin } from '@/features/admin/context';
import { managementDatabaseError } from '@/features/admin/management';

export const POST = withHandler(async request => {
  assertSameOrigin(request);
  const { token } = await parseBody(z.object({ token: z.string().regex(/^[a-zA-Z0-9_-]{43}$/) }).strict(), request, { maxBytes: 1024 });
  const actor = await getActor();
  if (!actor) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required');
  let googleEmail: string | null = null;
  if (academyBackend() === 'azure') {
    const session = await (await import('@/lib/identity/server')).getAzureSession();
    if (session?.user.id !== actor.userId) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required');
    googleEmail = session.verifiedGoogleEmail ?? null;
  }
  const { data, error } = await supabaseService().rpc('admin_accept_verified_invitation', {
    p_user_id: actor.userId,
    p_token_hash: createHash('sha256').update(token).digest('hex'),
    p_google_email: googleEmail,
  });
  managementDatabaseError(error);
  return ok(data, { headers: { 'Cache-Control': 'private, no-store' } });
});
