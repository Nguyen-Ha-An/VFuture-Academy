import 'server-only';
import { cookies } from 'next/headers';
import { ADMIN_SCOPE_COOKIE, parseScopeKey } from '@/lib/admin-scope';
import { readWorkspaceTheme } from '@/features/workspace-ui/theme.server';
import { staffIdentity } from './identity.server';
import type { StaffChrome } from './types';

export async function readStaffChrome(): Promise<StaffChrome> {
  const [theme, identity] = await Promise.all([
    readWorkspaceTheme().catch(() => 'system' as const),
    staffIdentity(),
  ]);
  const saved = (await cookies()).get(ADMIN_SCOPE_COOKIE)?.value ?? '';
  return { theme, identity, savedScope: parseScopeKey(saved) ? saved : '' };
}
