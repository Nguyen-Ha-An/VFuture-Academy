import { LocaleSchema } from '@/content-engine/schema/common';
import { gradingQueue, parseGradingQueueFilter } from '@/features/grading/queue';
import {
  assertWorkspacePermission,
  assertWorkspaceRequestScope,
  getGradingContext,
} from '@/features/workspace/context';
import { ApiError, ok, withHandler } from '@/lib/api';

export const GET = withHandler(async (request) => {
  const context = await getGradingContext();
  assertWorkspaceRequestScope(context, request);
  assertWorkspacePermission(context, 'submission.grade');
  const params = new URL(request.url).searchParams;
  const filter = parseGradingQueueFilter(params);
  if (context.scope.kind === 'branch') {
    if (filter.branchId && filter.branchId !== context.scope.branchId) {
      throw new ApiError(403, 'FORBIDDEN', 'Permission denied');
    }
    filter.branchId = context.scope.branchId;
  }
  const locale = LocaleSchema.parse(params.get('locale') ?? 'vi');
  const page = await gradingQueue(context.actor, filter, locale, { allSchoolOptions: context.scope.kind === 'central' });
  return ok(page, { headers: { 'Cache-Control': 'private, no-store' } });
});
