import { getLocale } from 'next-intl/server';

import { gradingQueue } from '@/features/grading/queue';
import { GradingHomeView } from '@/features/grading/ui/GradingHomeView';
import { gradingPageContext } from '@/features/workspace/context';
import { can } from '@/lib/permissions';
import { workspaceNavigationFor } from '@/lib/workspace-navigation';

export const dynamic = 'force-dynamic';

export default async function GradingPage() {
  const [context, locale] = await Promise.all([gradingPageContext(), getLocale()]);
  if (!can(context.actor, 'submission.grade', context.scope)) {
    const destination = workspaceNavigationFor('grading', context.permissions).find(item => item.key !== 'home');
    return <GradingHomeView destination={destination && { key: destination.key, href: destination.href }} />;
  }
  const page = await gradingQueue(context.actor, {
    ...(context.scope.kind === 'branch' ? { branchId: context.scope.branchId } : {}),
    status: 'pending', limit: 5,
  }, locale === 'vi' ? 'vi' : 'en').catch(() => null);
  return <GradingHomeView workload={page && { items: page.items, summary: page.summary }} />;
}
