import { getLocale } from 'next-intl/server';

import type { Locale } from '@/content-engine';
import { readLearnerHome } from '@/features/learner/summary';
import { listMyCourses } from '@/features/catalog/service';
import { LearnerDashboardBench } from '@/features/workspace-ui/learner/dashboard.server';
import { requireUser } from '@/lib/auth';

async function learnerContext() {
  const [user, localeValue] = await Promise.all([requireUser(), getLocale()]);
  const locale: Locale = localeValue === 'en' ? 'en' : 'vi';
  const actor = { userId: user.id, roles: [] };
  const now = new Date();
  const catalog = await listMyCourses(actor, locale);
  return { actor, locale, now, catalog, email: user.email };
}

export default async function LearnerHomePage() {
  const context = await learnerContext();
  const { actor, locale, now, catalog } = context;
  const summary = await readLearnerHome(actor, locale, undefined, now, undefined, catalog);
  const name = summary.rewards.profile.displayName || summary.rewards.profile.handle || context.email?.split('@')[0] || '';
  return <LearnerDashboardBench now={now} actor={actor} locale={locale} summary={summary} catalog={catalog} name={name} />;
}
