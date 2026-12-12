'use client';

import { staffFetch } from '@/features/workspace/staff-fetch';
import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { CanvasButton, CanvasLink, CanvasSelect, CanvasSpinner, type CanvasSelectOption } from '@/features/canvas/ui';
import type { GradingQueueFilter, GradingQueueOption, GradingQueuePage } from '@/features/grading/queue';
import { queueHref } from '@/features/grading/queue-navigation';
import { QueueTable } from '@/features/grading/ui/QueueTable';
import { readApiData, WorkspaceApiError } from '@/features/studio/ui/client';
import { StaffPageHeader } from '@/features/workspace/ui/StaffPageHeader';
import { withQuery } from '@/lib/routes';

type Props = {
  actorId: string;
  scope: string;
  fixedSchool?: { id: string; name?: string };
  filter: GradingQueueFilter | null;
  back?: string | null;
};

const statuses = ['pending', 'completed', 'all', 'submitted', 'in_review', 'approved', 'changes_requested', 'pending_manual', 'graded'] as const;

function options(rows: GradingQueueOption[], key: (row: GradingQueueOption) => string | null, label: (row: GradingQueueOption) => string) {
  const result = new Map<string, string>();
  for (const row of rows) {
    const value = key(row);
    if (value && !result.has(value)) result.set(value, label(row));
  }
  return [...result].map(([value, label]) => ({ value, label }));
}

function assessmentKey(row: GradingQueueOption) {
  return JSON.stringify([row.kind, row.courseId, row.itemId, row.assessmentId]);
}

function QueueFilters({ filter, fixedSchool, back, rows }: Pick<Props, 'fixedSchool' | 'back'> & { filter: GradingQueueFilter; rows: GradingQueueOption[] }) {
  const t = useTranslations('staffUi.grading.work');
  const labels = useTranslations('studio.grading.filters');
  const [draft, setDraft] = useState(filter);
  const available = rows.filter(row => (!draft.branchId || row.branchId === draft.branchId) && (!draft.kind || row.kind === draft.kind));
  const course = available.filter(row => !draft.courseId || row.courseId === draft.courseId);
  const versions = course.filter(row =>
    (!draft.assessmentId || row.assessmentId === draft.assessmentId) && (!draft.itemId || row.itemId === draft.itemId));
  const assessment = versions[0];
  const schools = options(rows, row => row.branchId, row => row.branchName || t('fixedSchool'));
  const schoolLabel = fixedSchool?.name || schools.find(school => school.value === fixedSchool?.id)?.label || t('fixedSchool');
  function select(label: string, value: string, choices: CanvasSelectOption[], change: (value: string) => void, disabled = false) {
    if (value && !choices.some(choice => choice.value === value)) choices.push({ value, label: t('missing') });
    return <CanvasSelect label={label} value={value} options={choices} onChange={change} disabled={disabled} />;
  }
  return <fieldset className="min-w-0 space-y-3">
    <legend className="sr-only">{t('filter')}</legend>
    <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
      {select(t('type'), draft.kind ?? '', [
        { value: '', label: t('allTypes') }, { value: 'assignment', label: t('assignment') }, { value: 'exam', label: t('exam') },
      ], value => {
        const kind = value === 'assignment' || value === 'exam' ? value : undefined;
        const keepSelection = !kind || !assessment || kind === assessment.kind;
        setDraft({ ...draft, kind, ...(keepSelection ? {} : { itemId: undefined, assessmentId: undefined, courseVersionId: undefined }) });
      })}
      {select(t('school'), fixedSchool?.id ?? draft.branchId ?? '', fixedSchool
        ? [{ value: fixedSchool.id, label: schoolLabel }]
        : [{ value: '', label: t('allSchools') }, ...schools],
      value => setDraft({ kind: draft.kind, status: draft.status, branchId: value || undefined, limit: draft.limit }), !!fixedSchool)}
      {select(labels('course'), draft.courseId ?? '', [
        { value: '', label: labels('allCourses') }, ...options(available, row => row.courseId, row => row.courseTitle),
      ], value => setDraft({ ...draft, courseId: value || undefined, assessmentId: undefined, itemId: undefined, courseVersionId: undefined }))}
      {select(t('assessment'), draft.assessmentId || draft.itemId ? (assessment ? assessmentKey(assessment) : 'missing') : '', [
        { value: '', label: t('allAssessments') },
        ...options(course, assessmentKey, row => draft.courseId ? row.itemTitle : row.courseTitle + ' · ' + row.itemTitle),
      ], value => {
        const selected = course.find(row => assessmentKey(row) === value);
        const keepVersion = !selected || course.some(row => assessmentKey(row) === value && row.courseVersionId === draft.courseVersionId);
        setDraft({
          ...draft, kind: selected?.kind ?? draft.kind, courseId: selected?.courseId ?? draft.courseId,
          itemId: selected?.itemId, assessmentId: selected?.assessmentId, courseVersionId: keepVersion ? draft.courseVersionId : undefined,
        });
      })}
      {select(t('version'), draft.courseVersionId ?? '', [
        { value: '', label: t('allVersions') },
        ...options(versions, row => row.courseVersionId, row => (draft.courseId ? '' : row.courseTitle + ' · ') + t('versionNumber', { number: row.version })),
      ], value => setDraft({ ...draft, courseId: versions.find(row => row.courseVersionId === value)?.courseId ?? draft.courseId, courseVersionId: value || undefined }))}
      {select(labels('status'), draft.status ?? 'pending',
        statuses.map(value => ({ value, label: t('statuses.' + value) })),
        value => setDraft({ ...draft, status: statuses.find(status => status === value) }))}
    </div>
    <div className="flex flex-wrap items-center gap-3">
      <CanvasButton href={queueHref({ ...draft, cursor: undefined }, back)}>{t('apply')}</CanvasButton>
      <CanvasLink href={queueHref({}, back)}>{t('clear')}</CanvasLink>
    </div>
  </fieldset>;
}

export function GradingOperations({ actorId, scope, filter, fixedSchool, back }: Props) {
  const locale = useLocale();
  const t = useTranslations('staffUi.grading.work');
  const home = useTranslations('staffUi.grading.home');
  const grading = useTranslations('studio.grading');
  const [page, setPage] = useState<GradingQueuePage | null>(null);
  const [error, setError] = useState<'invalid' | 'unavailable' | null>(filter ? null : 'invalid');
  const request = filter && withQuery('/api/v1/grading/queue', {
    ...filter, branchId: fixedSchool?.id ?? filter.branchId, scope, actorId, locale,
  });
  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    void staffFetch(request, { signal: controller.signal, cache: 'no-store' })
      .then(response => readApiData<GradingQueuePage>(response))
      .then(result => { if (!controller.signal.aborted) setPage(result); })
      .catch(cause => {
        if (!controller.signal.aborted) setError(cause instanceof WorkspaceApiError && ['INVALID_CURSOR', 'VALIDATION_ERROR'].includes(cause.code) ? 'invalid' : 'unavailable');
      });
    return () => controller.abort();
  }, [request]);

  return <section className="canvas-page w-full min-w-0 space-y-5">
    <StaffPageHeader title={t('title')} actions={back ? <CanvasLink href={back}>{t('back')}</CanvasLink> : undefined} />
    {error ? <>
      <p role="alert">{error === 'invalid' ? t('invalid') : home('gradeNextUnavailable')}</p>
      <CanvasButton href={queueHref(error === 'invalid' ? {} : filter ?? {}, back)}>{error === 'invalid' ? t('clear') : t('retry')}</CanvasButton>
    </> : page && filter ? <>
      <QueueFilters rows={page.options} filter={filter} fixedSchool={fixedSchool} back={back} />
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <p role="status" className="text-sm font-medium">{t('matches', { total: page.total })}</p>
        {page.previousCursor !== null || page.nextCursor !== null ? <nav aria-label={t('paging')} className="flex flex-wrap gap-2">
          {page.previousCursor !== null && <CanvasButton variant="outline" href={queueHref({ ...filter, cursor: page.previousCursor || undefined }, back)}>{t('previous')}</CanvasButton>}
          {page.nextCursor && <CanvasButton variant="outline" href={queueHref({ ...filter, cursor: page.nextCursor }, back)}>{t('next')}</CanvasButton>}
        </nav> : null}
      </div>
      {page.items.length ? <QueueTable items={page.items} back={queueHref(filter, back)} /> : <p>{t('empty')}</p>}
    </> : <CanvasSpinner renderTitle={grading('loading')} />}
  </section>;
}
