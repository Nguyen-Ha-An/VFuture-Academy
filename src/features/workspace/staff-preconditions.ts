import 'server-only';
import { ApiError } from '@/lib/api-error';
import { scopeKey } from '@/lib/admin-scope';
import { getAdminWorkspaceContext } from '@/features/admin/context';
import { getStudioContext, getGradingContext } from './context';
import { assertSavedScopePrecondition } from './scope-preconditions';

/** Resolve the source workspace independently of the route's action gate.
 * Teaching still uses several historical /studio endpoints, and the school
 * detail page may manage teachers in a school selected from Central. */
export async function assertStaffPreconditions(request: Request) {
  const workspace = request.headers.get('x-vfuture-staff-workspace');
  const resolve = workspace === 'studio' ? getStudioContext
    : workspace === 'grading' ? getGradingContext
    : workspace === 'admin' ? getAdminWorkspaceContext : null;
  if (!resolve) throw new ApiError(400, 'INVALID_WORKSPACE', 'Unknown workspace');
  const context = await resolve();
  if (request.headers.get('x-vfuture-staff-actor') !== context.actor.userId) {
    throw new ApiError(409, 'ACTOR_CHANGED', 'Your account changed. Reload this page.');
  }
  if (request.headers.get('x-vfuture-staff-scope') !== scopeKey(context.scope)) {
    throw new ApiError(409, 'SCOPE_CHANGED', 'Your school changed. Reload this page.');
  }
  await assertSavedScopePrecondition(request);
}
