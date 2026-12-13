import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import './learner-routes.css';
import './course-library.css';
import { useLocale, useTranslations } from 'next-intl';
import { PATHWAYS } from '@/content-engine/schema/course';
import type { CatalogFilters } from '@/features/catalog/service';
import { routes } from '@/lib/routes';
import { filterStateKey } from '@/lib/search-params';
import { coursePartLabel } from '../format';
import { canvasCopy } from './canvas-copy';
import { BenchState } from '../ui/BenchState';
import { PageHeader } from '../ui/PageHeader';
import { EmptyBench, StateTag } from '../ui/primitives';
import { Segmented } from '../ui/Segmented';
import { catalogFilterChips, type ChipTranslate } from './directory/chips';
import { DirectoryPage } from './directory/DirectoryPage';
import { FilterLink, type FilterField } from './directory/FilterBar';

const filterOptions = [
  ['level', ['foundation', 'specialization']],
  ['pathway', PATHWAYS],
  ['difficulty', ['beginner', 'intermediate', 'advanced']],
  ['language', ['vi', 'en']],
] as const;

export type CatalogBenchCourse = {
  id: string;
  title: string;
  summary?: string;
  level: string;
  difficulty: string;
  pathway: string;
  code?: string;
  estimatedMinutes?: number;
  languages: unknown[];
  enrollment: { status: unknown } | null;
  /** Prerequisite part labels the learner has not completed, when the read model provides them. */
  unmetPrerequisites?: string[];
};

type Tab = 'learning' | 'discover';

/** A course card always opens the version selected by the enrollment-aware course page. */
function CatalogTable({ courses, listContext, caption }: { courses: CatalogBenchCourse[]; listContext: Record<string, string | undefined>; caption: string }) {
  const t = useTranslations('learner.catalog');
  const bench = useTranslations('bench.learner.catalog');
  const enums = useTranslations('learner.enums');
  const copy = canvasCopy(useLocale());
  return <div className="canvas-catalog-grid" role="list" aria-label={caption}>{courses.map(course => {
    const completed = course.enrollment?.status === 'completed';
    const languages = course.languages.filter((language): language is 'vi' | 'en' => language === 'vi' || language === 'en').map(language => language.toUpperCase()).join('/');
    const meta = [
        enums(`level.${course.level}` as 'level.foundation'),
        enums(`difficulty.${course.difficulty}` as 'difficulty.beginner'),
        course.estimatedMinutes ? t('minutes', { count: course.estimatedMinutes }) : null,
        languages || null,
      ].filter((entry): entry is string => Boolean(entry));
    const href = routes.learner.course(course.id, listContext);
    return <article key={course.id} role="listitem" className="canvas-panel canvas-course-card" data-pathway={course.pathway}>
      <div className="course-library-meta">
        <span className="canvas-course-color">{coursePartLabel(course)}</span>
        <StateTag tone={course.enrollment ? 'signal' : 'neutral'}>
          {completed ? t('completed') : course.enrollment ? t('enrolled') : t('notEnrolled')}
        </StateTag>
      </div>
      <div className="canvas-course-body">
        <h3><Link href={href}>{course.title}</Link></h3>
        <p className="canvas-muted">{meta.join(' · ')}</p>
        {course.summary && <p className="canvas-catalog-summary">{course.summary}</p>}
        {course.unmetPrerequisites?.length ? <p className="canvas-muted course-library-needs">{bench('needs', { parts: course.unmetPrerequisites.join(', ') })}</p> : null}
        <Link href={href} className="canvas-course-next" aria-label={t('openCourse', { title: course.title })}>
          {copy.viewCourse}<ArrowRight size={18} aria-hidden="true" />
        </Link>
      </div>
    </article>;
  })}</div>;
}

/** /app/courses on the directory kit: segmented Learning/Discover, filters, results line, spec tables. */
export function CatalogBenchView({ courses, tab, filters }: { courses: CatalogBenchCourse[]; tab: Tab; filters: CatalogFilters }) {
  const t = useTranslations('learner.catalog');
  const bench = useTranslations('bench.learner.catalog');
  const directory = useTranslations('learner.directory');
  const enums = useTranslations('learner.enums');
  const focus = useTranslations('learner.focus');
  const listContext = { tab, ...filters };
  const queryForTab = (target: Tab) => ({ tab: target, ...filters });
  const yourCourses = courses.filter(course => course.enrollment?.status === 'active' || course.enrollment?.status === 'completed');
  const inProgress = yourCourses.filter(course => course.enrollment?.status !== 'completed');
  const completed = yourCourses.filter(course => course.enrollment?.status === 'completed');
  const availableCourses = courses.filter(course => !course.enrollment);
  const selected = tab === 'learning' ? yourCourses : availableCourses;
  const activeCount = Object.values(filters).filter(Boolean).length;
  const clearHref = routes.learner.courses({ tab });
  const fields = filterOptions.map(([name, options]): FilterField => ({
    kind: 'select',
    name,
    label: t(name),
    value: filters[name],
    allLabel: t('all'),
    options: options.map(option => ({ value: option, label: enums(`${name}.${option}` as 'level.foundation') })),
  }));

  return <div className="canvas-page canvas-learning canvas-catalog"><DirectoryPage
    header={<PageHeader as="section" kicker={bench('kicker')} title={tab === 'learning' ? focus('courses') : t('title')} titleId="catalog-title" lead={tab === 'discover' ? t('description') : undefined} />}
    tabs={<Segmented label={focus('courses')} items={(['learning', 'discover'] as const).map(key => ({ key, label: focus(key === 'learning' ? 'learningTab' : 'discoverTab'), href: routes.learner.courses(queryForTab(key)), current: tab === key }))} />}
    filters={{
      label: t('filters'),
      summary: activeCount ? directory('filtersSummary', { count: activeCount }) : directory('filters'),
      fields,
      hidden: { tab },
      stateKey: filterStateKey({ tab, ...filters }),
      activeCount,
      clearHref,
      columns: 4,
      resultsId: 'catalog-results',
    }}
    results={{
      id: 'catalog-results',
      count: t('results', { count: selected.length }),
      chips: catalogFilterChips(filters, tab, enums as unknown as ChipTranslate),
      chipsLabel: directory('activeFilters'),
      removeLabel: label => directory('removeFilter', { label }),
    }}
    // With no list there is no h2 above the empty state, so its title is the page's h2.
    empty={selected.length === 0 && (activeCount > 0
      ? <BenchState kind="filtered" titleAs="h2" title={bench('noMatchTitle')} body={bench('noMatchBody')} actions={<FilterLink href={clearHref} className="vf-btn vf-btn-lg">{directory('clear')}</FilterLink>} />
      : <EmptyBench headingLevel={2} title={tab === 'learning' ? t('yourCoursesEmpty') : t('availableCoursesEmpty')} action={<Link href={routes.learner.courses(queryForTab(tab === 'learning' ? 'discover' : 'learning'))} className="vf-btn vf-btn-lg">{tab === 'learning' ? focus('discoverTab') : focus('learningTab')}</Link>} />)}
  >
    {tab === 'learning' ? <>
      <section aria-labelledby="your-courses-heading">
        <div className="vf-block-head"><h2 id="your-courses-heading" className="vf-h3">{t('yourCourses')}</h2></div>
        {inProgress.length > 0 ? <CatalogTable courses={inProgress} listContext={listContext} caption={t('yourCourses')} /> : null}
      </section>
      {completed.length > 0 ? <details className="vf-l-disclosure course-library-completed" open={!inProgress.length}>
        <summary>{focus('completedCourses')} ({completed.length})</summary>
        <CatalogTable courses={completed} listContext={listContext} caption={focus('completedCourses')} />
      </details> : null}
    </> : <section aria-labelledby="available-courses-heading">
      <div className="vf-block-head"><h2 id="available-courses-heading" className="vf-h3">{t('availableCourses')}</h2></div>
      <CatalogTable courses={availableCourses} listContext={listContext} caption={t('availableCourses')} />
    </section>}
  </DirectoryPage></div>;
}
