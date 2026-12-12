import { forbidden } from 'next/navigation';
import { parseGradingQueueFilter } from '@/features/grading/queue';
import { GradingOperations } from '@/features/instructor-grading/GradingOperations';
import { safeInternalHref } from '@/features/instructor-grading/safe-url';
import { gradingPageContext } from '@/features/workspace/context';
import { scopeKey } from '@/lib/admin-scope';
import { can } from '@/lib/permissions';

type Search = Record<string, string | string[] | undefined>;

export default async function GradingQueuePage({ searchParams }: { searchParams?: Promise<Search> }) {
  const context = await gradingPageContext();
  if (!can(context.actor, 'submission.grade', context.scope)) forbidden();
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams ?? {})) {
    for (const entry of Array.isArray(value) ? value : [value]) if (entry) params.append(key, entry);
  }
  const fixedSchool = context.scope.kind === 'branch' ? context.scope.branchId : undefined;
  let filter;
  try {
    filter = parseGradingQueueFilter(params);
  } catch {
    filter = null;
  }
  if (fixedSchool && filter?.branchId && filter.branchId !== fixedSchool) forbidden();
  const scope = scopeKey(context.scope);
  const back = safeInternalHref(params.get('back'));
  return <GradingOperations
    key={JSON.stringify([context.actor.userId, scope, filter, back])}
    actorId={context.actor.userId} scope={scope} filter={filter} back={back}
    fixedSchool={fixedSchool ? { id: fixedSchool, name: context.branches.find(branch => branch.id === fixedSchool)?.name } : undefined}
  />;
}
