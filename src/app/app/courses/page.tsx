import { getLocale } from 'next-intl/server';

import type { Locale } from '@/content-engine';
import { completedPrerequisiteIds, listCatalog, listMyCourses } from '@/features/catalog/service';
import { parseCatalogContext, type CatalogSearchParams } from '@/features/learner/catalog-filters';
import { CatalogBenchView } from '@/features/workspace-ui/learner/CatalogBenchView';
import { prerequisiteLabel } from '@/features/workspace-ui/format';
import { requireUser } from '@/lib/auth';

export default async function LearnerCatalogPage({ searchParams }: { searchParams: Promise<CatalogSearchParams> }) {
  const [user, localeValue, params] = await Promise.all([requireUser(), getLocale(), searchParams]);
  const locale: Locale = localeValue === 'en' ? 'en' : 'vi';
  const { tab, ...filters } = parseCatalogContext(params);
  const actor = { userId: user.id, roles: [] };
  if (tab === 'learning') {
    const courses = await listMyCourses(actor, locale, filters);
    return <CatalogBenchView courses={courses} tab={tab} filters={filters} />;
  }

  const catalog = await listCatalog(actor, locale, filters);
  const courses = catalog.filter(course => !course.enrollment);
  const required = courses.flatMap(course => course.prerequisites ?? []);
  if (!required.length) return <CatalogBenchView courses={courses} tab={tab} filters={filters} />;

  const completed = await completedPrerequisiteIds(actor, required);
  const names = new Map(catalog.map(course => [course.id, course]));
  if (Object.values(filters).some(Boolean) && required.some(id => !completed.has(id) && !names.has(id))) {
    for (const course of await listCatalog(actor, locale)) names.set(course.id, course);
  }
  return <CatalogBenchView courses={courses.map(course => ({
    ...course,
    unmetPrerequisites: course.prerequisites?.filter(id => !completed.has(id)).map(id => prerequisiteLabel(id, names)),
  }))} tab={tab} filters={filters} />;
}
