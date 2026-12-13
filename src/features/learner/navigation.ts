import { routes, withQuery } from '@/lib/routes';
import { parseCatalogFilters, type CatalogSearchParams } from './catalog-filters';

export const COURSE_TABS = ['overview', 'modules', 'assignments', 'grades', 'announcements', 'calendar'] as const;
export type CourseTab = typeof COURSE_TABS[number];
export function courseTab(value: unknown): CourseTab {
  return COURSE_TABS.includes(value as CourseTab) ? value as CourseTab : 'overview';
}

/** Only reconstruct course links from known list filters, view and optional calendar month.
 * Never accept a destination path, identity, version, or token from a return query. */
export function courseOrigin(params: CatalogSearchParams = {}): Record<string, string> {
  const view = courseTab(params.view);
  const origin: Record<string, string> = {
    ...(params.tab === 'discover' ? { tab: 'discover' } : {}),
    ...parseCatalogFilters(params),
    ...(view === 'overview' ? {} : { view }),
  };
  if (view === 'calendar' && typeof params.month === 'string' && /^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$/.test(params.month)) {
    origin.month = params.month;
  }
  return origin;
}

export function withLearnerOrigin(href: string, params: CatalogSearchParams): string {
  const origin = courseOrigin(params);
  if (!Object.keys(origin).length) return href;
  const hashIndex = href.indexOf('#');
  const [path, fragment] = hashIndex < 0 ? [href, ''] : [href.slice(0, hashIndex), href.slice(hashIndex)];
  const [base, query] = path.split('?');
  const values = new URLSearchParams(query);
  for (const [key, value] of Object.entries(origin)) values.set(key, value);
  return withQuery(base, values) + fragment;
}

export function reviewReturn(courseId: string, params: CatalogSearchParams | undefined, locale: string) {
  const origin = courseOrigin(params);
  return origin.view === 'grades'
    ? { href: routes.learner.course(courseId, origin), label: locale === 'vi' ? 'Quay lại điểm số khóa học' : 'Back to course grades' }
    : { href: routes.learner.results(), label: locale === 'vi' ? 'Quay lại kết quả' : 'Back to results' };
}
