'use client';

import { staffFetch } from '@/features/workspace/staff-fetch';
import { FileText, LoaderCircle, ShieldAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { studioAttemptFilters, type StudioAttemptFilter, type StudioAttemptCounts } from '@/features/exams/types';

import { CanvasButton as Button, CanvasDataTable, CanvasTabs } from '@/features/canvas/ui';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { CanvasSelect } from '@/features/canvas/ui';
import { DataCard, EmptyState, StatusBadge } from '@/features/staff-ui/components';
import { readApiData, workspaceErrorMessage } from '@/features/studio/ui/client';
import { routes } from '@/lib/routes';
import { safeHttpsUrl } from './safe-url';
import type {
  BranchOption,
  CourseOption,
  ExamAttempt,
  ExamOption,
  ExamReleaseResult,
  PendingManualQuestion,
} from './types';

export function ExamAttemptsTable({
  attempts,
  canGrade,
  detailHref,
  onGrade,
}: {
  attempts: ExamAttempt[];
  canGrade: boolean;
  detailHref?: (attempt: ExamAttempt) => string;
  onGrade?: (attempt: ExamAttempt) => void;
}) {
  const locale = useLocale();
  const t = useTranslations('studio.exams');
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  return <CanvasDataTable
    caption={t('title')}
    rows={attempts}
    rowKey={(attempt) => attempt.attemptId}
    stackedBelow={64}
    columns={[
      { key: 'learner', label: t('table.learner'), render: (attempt) => attempt.learnerName },
      { key: 'attempt', label: t('table.attempt'), render: (attempt) => attempt.attemptNo },
      { key: 'status', label: t('table.status'), render: (attempt) => <StatusBadge kind="examAttempt" value={attempt.status} label={t(`status.${attempt.status}`)} /> },
      { key: 'late', label: t('table.late'), render: (attempt) => attempt.late ? t('yes') : t('no') },
      { key: 'percent', label: t('table.percent'), render: (attempt) => attempt.status !== 'graded' || attempt.percent === null ? '—' : `${attempt.percent}%` },
      { key: 'result', label: locale === 'vi' ? 'Kết quả' : 'Results', render: (attempt) => <>
        {attempt.status === 'pending_manual'
          ? <span className="text-muted-foreground">{locale === 'vi' ? 'Đang chấm' : 'Grading'}</span>
          : attempt.status !== 'graded' ? '—'
          : attempt.resultAvailableAt
            ? <span>{locale === 'vi' ? 'Đã hoàn tất' : 'Complete'}</span>
            : (attempt.review?.score ?? !!attempt.releasedAt)
              ? <span>{locale === 'vi' ? 'Đã công bố (cũ)' : 'Released (legacy)'}</span>
              : attempt.review?.waitingForScoreRelease === false
                ? <span>{locale === 'vi' ? 'Ẩn điểm theo cài đặt' : 'Score hidden by policy'}</span>
                : <span className="text-muted-foreground">{locale === 'vi' ? 'Chờ công bố (cũ)' : 'Awaiting legacy release'}</span>}
        {attempt.status === 'graded' && (attempt.review?.answers ?? !!attempt.releasedAt) ? <span className="mt-1 block text-xs text-muted-foreground">{locale === 'vi' ? 'Đã công bố đáp án' : 'Answer key released'}</span> : null}
      </> },
      { key: 'integrity', label: t('table.integrity'), render: (attempt) => attempt.integrityEventCount },
      { key: 'submitted', label: t('table.submittedAt'), render: (attempt) => attempt.submittedAt ? <time dateTime={attempt.submittedAt}>{date.format(new Date(attempt.submittedAt))}</time> : '—' },
      ...(canGrade ? [{ key: 'action', label: t('table.action'), render: (attempt: ExamAttempt) => {
        if (attempt.status !== 'pending_manual' && attempt.status !== 'graded') return '—';
        const label = attempt.status === 'pending_manual' ? t('manualGradeAction') : locale === 'vi' ? 'Xem bài' : 'View attempt';
        return detailHref
          ? <Button size="sm" variant="outline" href={detailHref(attempt)}>{label}</Button>
          : <Button size="sm" variant="outline" onClick={() => onGrade?.(attempt)}>{label}</Button>;
      } }] : []),
    ]}
  />;
}

export function ReleaseExamDialog({
  canRelease,
  hasReleasableAttempts,
  onRelease,
  scope,
}: {
  canRelease: boolean;
  hasReleasableAttempts: boolean;
  onRelease: () => Promise<ExamReleaseResult>;
  scope?: string;
}) {
  const t = useTranslations('studio.exams');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ExamReleaseResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!canRelease) return null;

  async function release() {
    setBusy(true);
    setError(null);
    try {
      setResult(await onRelease());
    } catch (cause) {
      setError(workspaceErrorMessage(cause, t('releaseError')));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (!next) { setResult(null); setError(null); } }}>
      <DialogTrigger asChild><Button disabled={!hasReleasableAttempts}>{t('releaseAction')}</Button></DialogTrigger>
        <DialogContent showCloseButton={false} aria-busy={busy} className="gap-5 p-5 sm:p-6">
          <DialogHeader className="text-left">
            <DialogTitle className="text-balance leading-normal">{t('releaseTitle')}</DialogTitle>
            <DialogDescription className="text-pretty leading-normal">{t('releaseDescription')}</DialogDescription>
          </DialogHeader>
          {scope ? <p className="break-words rounded-md border border-border bg-muted/50 px-3 py-2 text-sm font-medium leading-normal">{scope}</p> : null}
          {result ? (
            <div aria-live="polite" className="rounded-md border border-border bg-muted/50 p-4 text-sm leading-normal tabular-nums">
              <p className="font-semibold text-foreground">{t('releaseSummary', { released: result.released.length })}</p>
              <ul className="mt-3 grid gap-2 border-t border-border pt-3 text-muted-foreground sm:grid-cols-2">
                <li>{t('skippedForbidden', { count: result.skipped.forbidden })}</li>
                <li>{t('skippedUnassigned', { count: result.skipped.unassigned })}</li>
                <li>{t('skippedAlreadyReleased', { count: result.skipped.alreadyReleased.length })}</li>
                <li>{t('skippedNotReleasable', { count: result.skipped.notReleasable.length })}</li>
              </ul>
            </div>
          ) : null}
          {error ? <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm leading-normal text-destructive-soft-foreground">{error}</p> : null}
          <DialogFooter>
            <DialogClose asChild><Button variant="outline" disabled={busy} className="w-full sm:w-auto">{t('close')}</Button></DialogClose>
            {!result ? <Button disabled={busy} className="w-full sm:w-auto" onClick={() => void release()}>{busy ? t('releasing') : t('confirmRelease')}</Button> : null}
          </DialogFooter>
        </DialogContent>
    </Dialog>
  );
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

type ManualFile = { assetId: string; name: string };
type ManualLink = { url: string; label: string };

function urlLike(value: string): boolean {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

function manualFile(value: unknown): ManualFile | null {
  if (typeof value === 'string' && value.length > 0 && !urlLike(value)) {
    return { assetId: value, name: value };
  }
  const file = record(value);
  return typeof file?.assetId === 'string' && file.assetId.length > 0
    ? { assetId: file.assetId, name: typeof file.name === 'string' && file.name ? file.name : file.assetId }
    : null;
}

function manualLink(value: unknown): ManualLink | null {
  const link = record(value);
  const rawUrl = typeof value === 'string' ? value : link?.url;
  const url = safeHttpsUrl(rawUrl);
  if (!url) return null;
  return { url, label: typeof link?.label === 'string' && link.label ? link.label : url };
}

function FileLinks({ files }: { files: ManualFile[] }) {
  const t = useTranslations('studio.exams');
  if (!files.length) return null;
  return (
    <ul className="space-y-2">
      {files.map((file, index) => (
        <li key={`${file.assetId}-${index}`}>
          <a className="flex min-h-11 items-center gap-3 rounded-md border border-border px-3 text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" href={`/api/v1/media/${encodeURIComponent(file.assetId)}`} target="_blank" rel="noopener noreferrer">
            <FileText aria-hidden="true" className="size-4" />{file.name}<span className="sr-only">{t('signedFile')}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export function ManualAnswer({ question }: { question: PendingManualQuestion }) {
  const t = useTranslations('studio.exams');
  const answer = record(question.answer);
  const code = typeof answer?.code === 'string' ? answer.code : null;
  const answerTexts = typeof question.answer === 'string'
    ? (question.answer.length > 0 ? [question.answer] : [])
    : typeof answer?.text === 'string'
      ? (answer.text.length > 0 ? [answer.text] : [])
      : question.type === 'essay' && Array.isArray(question.answer)
        ? question.answer.filter((value): value is string => typeof value === 'string' && value.length > 0)
        : [];
  const primitiveUploadValues = question.type === 'upload_answer' && Array.isArray(question.answer)
    ? question.answer
    : [];
  const links = [
    ...(Array.isArray(answer?.links) ? answer.links : []),
    ...primitiveUploadValues,
  ].flatMap((value) => manualLink(value) ?? []);
  const files = [
    ...(Array.isArray(answer?.files) ? answer.files : []),
    ...primitiveUploadValues,
  ].flatMap((value) => manualFile(value) ?? []);
  const rendered = answerTexts.length > 0 || code !== null || links.length > 0 || files.length > 0;
  const fallback = JSON.stringify(question.answer, null, 2) ?? String(question.answer);
  return (
    <div className="space-y-3">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t('learnerAnswer')}</h4>
      {answerTexts.map((answerText, index) => <p key={index} className="whitespace-pre-wrap rounded-md border border-border bg-background p-3 text-sm">{answerText}</p>)}
      {code !== null ? <pre className="max-h-64 overflow-auto rounded-lg bg-neutral-950 p-4 text-xs text-neutral-100"><code>{code}</code></pre> : null}
      {links.length ? <ul className="space-y-1">{links.map((link, index) => <li key={`${link.url}-${index}`}><a href={link.url} target="_blank" rel="noopener noreferrer" className="break-all text-sm text-primary underline underline-offset-4">{link.label}</a></li>)}</ul> : null}
      <FileLinks files={files} />
      {!rendered
        ? <pre className="max-h-52 overflow-auto rounded-md bg-muted p-3 text-xs">{fallback}</pre>
        : null}
    </div>
  );
}

type AttemptsResponse = {
  attempts: ExamAttempt[];
  skipped: { unassigned: number };
  pageSize?: number;
  counts?: StudioAttemptCounts;
};

function keyFor(exam?: ExamOption) {
  return exam ? `${exam.courseVersionId}:${exam.itemId}` : '';
}

function matchesStatus(attempt: ExamAttempt, filter: StudioAttemptFilter) {
  return filter === 'all' || attempt.status === filter
    || (filter === 'released' && attempt.status === 'graded' && !!attempt.releasedAt);
}

export function ExamsWorkspace({
  branches,
  courses,
  exams,
  gradingBranchIds,
  releaseBranchIds,
  canRelease,
  embedded = false,
}: {
  branches: BranchOption[];
  courses: CourseOption[];
  exams: ExamOption[];
  gradingBranchIds: string[] | null;
  releaseBranchIds?: string[] | null;
  canRelease: boolean;
  embedded?: boolean;
}) {
  const t = useTranslations('studio.exams');
  const vi = useLocale() === 'vi';
  const courseChoices = courses.filter((course) => exams.some((exam) => exam.courseId === course.id));
  const [selection, setSelection] = useState<{
    branchId: string; courseId: string; examKey: string; status: StudioAttemptFilter; page: number;
  } | null>(null);
  const [response, setResponse] = useState<{ key: string; data: AttemptsResponse } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState<{ key: string; message: string } | null>(null);
  const { branchId, courseId, examKey, status: workFilter, page } = selection
    ?? { branchId: '', courseId: '', examKey: '', status: 'all', page: 1 };

  useEffect(() => {
    function sync() {
      const query = new URLSearchParams(window.location.search);
      const branch = query.has('branchId') ? branches.find((b) => b.id === query.get('branchId')) : branches[0];
      const selected = exams.find((exam) => query.has('courseVersionId')
        ? exam.courseVersionId === query.get('courseVersionId') && exam.itemId === query.get('itemId')
        : keyFor(exam) === query.get('exam'));
      const requestedCourse = query.get('courseId');
      const course = requestedCourse
        ? courses.find((c) => c.id === requestedCourse)?.id ?? ''
        : selected?.courseId ?? courses.find((c) => exams.some((exam) => exam.courseId === c.id))?.id ?? '';
      const exact = query.has('courseVersionId') || query.has('itemId') || query.has('exam');
      const unique = ['branchId', 'courseId', 'courseVersionId', 'itemId', 'exam'].every((key) => query.getAll(key).length <= 1);
      const exam = unique && branch
        ? (exact ? selected : exams.find((e) => e.courseId === course))
        : undefined;
      const requestedPage = Number(query.get('examPage'));
      setSelection({
        branchId: branch?.id ?? '', courseId: course, examKey: keyFor(exam),
        status: studioAttemptFilters.find((status) => status === query.get('examStatus')) ?? 'all',
        page: Number.isInteger(requestedPage) && requestedPage > 0 && requestedPage <= 1_000_000 ? requestedPage : 1,
      });
    }
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, [branches, courses, exams]);

  const examChoices = exams.filter((exam) => exam.courseId === courseId);
  const selectedExam = examChoices.find((exam) => keyFor(exam) === examKey);
  const selectedBranchName = branches.find((branch) => branch.id === branchId)?.name;
  const canGradeSelectedBranch = !!selectedBranchName && (gradingBranchIds === null || gradingBranchIds.includes(branchId));
  const canReleaseSelectedBranch = !!selectedBranchName && canRelease
    && (releaseBranchIds == null || releaseBranchIds.includes(branchId));
  const canAccessSelectedBranch = canGradeSelectedBranch || canReleaseSelectedBranch;
  const scopeKey = JSON.stringify([branchId, examKey, canGradeSelectedBranch, canReleaseSelectedBranch]);
  const key = JSON.stringify([scopeKey, workFilter, page, revision]);
  const data = response?.key === key ? response.data : null;
  const error = failure?.key === key ? failure.message : null;
  const loading = !!selectedExam && canAccessSelectedBranch && !data && !error;
  const attempts = data?.attempts ?? [];
  const visibleAttempts = attempts.filter((attempt) => matchesStatus(attempt, workFilter));
  const count = (filter: StudioAttemptFilter) => data?.counts?.[filter] ?? attempts.filter((a) => matchesStatus(a, filter)).length;
  const pageCount = Math.max(1, Math.ceil(count(workFilter) / (data?.pageSize ?? 50)));
  const skippedUnassigned = data?.skipped.unassigned ?? 0;
  const hasReleasableAttempts = (data?.counts?.releasable ?? attempts.filter((attempt) =>
    attempt.status === 'graded' && attempt.releasedAt === null).length) > 0;
  const workFilters = [
    { value: 'all', label: vi ? 'Tất cả lượt thi' : 'All attempts' },
    { value: 'pending_manual', label: vi ? 'Chờ chấm' : 'Waiting to grade' },
    { value: 'graded', label: vi ? 'Đã chấm' : 'Graded' },
    { value: 'in_progress', label: vi ? 'Đang thi' : 'In progress' },
    { value: 'released', label: vi ? 'Đã công bố' : 'Released' },
  ] as const;
  const loadErrorFallback = t('loadError');
  const selectedExamLabel = selectedExam
    ? t('examOption', { title: selectedExam.itemTitle, version: selectedExam.version })
    : null;
  const releaseExplanation = vi
    ? 'Hoàn tất chấm sẽ chia sẻ điểm và phản hồi. Công bố áp dụng cho mọi trang theo cài đặt xem lại của bài thi.'
    : 'Completing grading shares scores and feedback. Release applies across all pages according to the exam review settings.';
  const noAccessMessage = branches.length
    ? (vi ? 'Bạn không có quyền xem lượt thi trong chi nhánh này.' : 'You cannot view exam attempts in this branch.')
    : (vi ? 'Chưa có chi nhánh khả dụng.' : 'No branches are available.');

  useEffect(() => {
    if (!selection || !selectedExam || !canAccessSelectedBranch) return;
    const query = new URLSearchParams(window.location.search);
    query.delete('exam');
    query.set('branchId', branchId);
    query.set('courseId', courseId);
    query.set('courseVersionId', selectedExam.courseVersionId);
    query.set('itemId', selectedExam.itemId);
    if (workFilter === 'all') query.delete('examStatus');
    else query.set('examStatus', workFilter);
    if (page === 1) query.delete('examPage');
    else query.set('examPage', String(page));
    window.history.replaceState(window.history.state, '', `${window.location.pathname}?${query}`);
  }, [selection, selectedExam, canAccessSelectedBranch, branchId, courseId, workFilter, page]);

  useEffect(() => {
    if (!selectedExam || !canAccessSelectedBranch) return;
    const controller = new AbortController();
    const params = new URLSearchParams({
      branchId, courseVersionId: selectedExam.courseVersionId, status: workFilter, page: String(page),
    });
    void staffFetch(`/api/v1/studio/exams/${encodeURIComponent(selectedExam.itemId)}/attempts?${params}`, { signal: controller.signal })
      .then((response) => readApiData<AttemptsResponse>(response))
      .then((result) => {
        if (controller.signal.aborted) return;
        const lastPage = Math.max(1, Math.ceil((result.counts?.[workFilter] ?? 0) / (result.pageSize ?? 50)));
        if (page > lastPage) {
          setSelection((current) => current && { ...current, page: lastPage });
          return;
        }
        setFailure(null);
        setResponse({ key, data: result });
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setFailure({ key, message: workspaceErrorMessage(cause, loadErrorFallback) });
      });
    return () => controller.abort();
  }, [branchId, canAccessSelectedBranch, selectedExam, loadErrorFallback, key, page, workFilter]);

  function changeSelection(patch: Partial<NonNullable<typeof selection>>) {
    setFailure(null);
    setNotice(null);
    setRevision((value) => value + 1);
    setResponse(null);
    setSelection((current) => current && { ...current, page: 1, status: 'all', ...patch });
  }

  async function releaseExam(): Promise<ExamReleaseResult> {
    if (!selectedExam || !canReleaseSelectedBranch || !hasReleasableAttempts) throw new Error('Release unavailable');
    const result = await readApiData<ExamReleaseResult>(await staffFetch(`/api/v1/studio/exams/${encodeURIComponent(selectedExam.itemId)}/release`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ branchId, courseVersionId: selectedExam.courseVersionId }),
    }));
    setNotice({ key: scopeKey, message: t('releaseSummary', { released: result.released.length }) });
    setRevision((value) => value + 1);
    return result;
  }

  // The workbench's back link returns to the list the grader is on (queue or assessments), with
  // the filters this workspace keeps in the URL; rows only render after the client fetch.
  const currentListHref = () => typeof window === 'undefined'
    ? routes.grading.assessments({ branchId, courseId, exam: examKey })
    : `${window.location.pathname}${window.location.search}`;

  return (
    <div className="canvas-page mx-auto max-w-7xl min-w-0 space-y-6">
      {!embedded ? (
        <header className="border-b border-border pb-6">
          <div className="min-w-0">
            <p className="text-xs font-medium leading-normal text-muted-foreground">{t('eyebrow')}</p>
            <h1 tabIndex={-1} className="mt-1 text-2xl font-bold leading-[1.4] tracking-tight text-balance">{t('title')}</h1>
            <p className="mt-1 max-w-2xl text-sm leading-normal text-muted-foreground text-pretty">{t('description')}</p>
          </div>
        </header>
      ) : null}
      <div aria-live="polite" className="sr-only">{notice?.key === scopeKey ? notice.message : ''}</div>
      <DataCard
        title={selectedExamLabel ?? t('title')}
        description={selectedExamLabel ? [selectedBranchName, canReleaseSelectedBranch ? releaseExplanation : null].filter(Boolean).join(' · ') : undefined}
        actions={selectedExamLabel && canReleaseSelectedBranch ? (
          <ReleaseExamDialog
            key={scopeKey}
            canRelease={canReleaseSelectedBranch}
            hasReleasableAttempts={hasReleasableAttempts}
            onRelease={releaseExam}
            scope={[selectedBranchName, selectedExamLabel].filter(Boolean).join(' · ')}
          />
        ) : undefined}
        aria-busy={loading}
        toolbar={<section aria-label={t('filters.label')} className="grid min-w-0 gap-3 md:grid-cols-3">
          <CanvasSelect label={t('filters.branch')} value={branchId} onChange={(value) => changeSelection({ branchId: value, examKey: keyFor(selectedExam ?? examChoices[0]) })} options={branches.map(branch => ({ value: branch.id, label: branch.name }))} />
          <CanvasSelect label={t('filters.course')} value={courseId} onChange={(value) => changeSelection({ courseId: value, examKey: keyFor(exams.find((e) => e.courseId === value)) })} options={courseChoices.map(course => ({ value: course.id, label: course.title }))} />
          <CanvasSelect label={t('filters.exam')} value={examKey} onChange={(value) => changeSelection({ examKey: value })} options={examChoices.map(exam => ({ value: `${exam.courseVersionId}:${exam.itemId}`, label: t('examOption', { title: exam.itemTitle, version: exam.version }) }))} />
        </section>}
      >
        {selection && (!canAccessSelectedBranch || !branches.length) ? <EmptyState className="m-4" icon={<ShieldAlert />} title={noAccessMessage} /> : null}
        {loading && canAccessSelectedBranch ? <p className="flex items-center gap-2 px-6 py-4 text-sm leading-normal text-muted-foreground"><LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />{t('loading')}</p> : null}
        {error && canAccessSelectedBranch ? <p role="alert" className="m-6 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm leading-normal text-destructive-soft-foreground">{error}</p> : null}
        {skippedUnassigned > 0 && canAccessSelectedBranch ? <p className="m-6 flex items-center gap-2 rounded-md border border-warning-border bg-warning p-3 text-sm leading-normal text-warning-foreground"><ShieldAlert aria-hidden="true" className="size-4 shrink-0" />{t('unassignedSkipped', { count: skippedUnassigned })}</p> : null}
        {!loading && canAccessSelectedBranch && !selectedExam ? <EmptyState className="m-4" icon={<FileText />} title={examChoices.length ? (vi ? 'Chọn bài thi và phiên bản để tiếp tục.' : 'Choose an exam and version to continue.') : (vi ? 'Chưa có bài thi trong phạm vi này.' : 'No exams are available in this scope.')} /> : null}
        {!loading && canAccessSelectedBranch && selectedExam && !count('all') && !error ? <EmptyState className="m-4" icon={<FileText />} title={t('empty')} /> : null}
        {count('all') > 0 && canAccessSelectedBranch ? <CanvasTabs
          screenReaderLabel={vi ? 'Công việc chấm bài thi' : 'Exam grading work'}
          onRequestTabChange={(_event, data) => changeSelection({ status: workFilters[data.index].value })}
        >{workFilters.map((filter) => <CanvasTabs.Panel key={filter.value} renderTitle={`${filter.label} (${count(filter.value)})`} isSelected={workFilter === filter.value} padding="none">
          {visibleAttempts.length
            ? <ExamAttemptsTable attempts={visibleAttempts} canGrade={canGradeSelectedBranch} detailHref={(attempt) => routes.grading.exam(attempt.attemptId, { branchId, courseId, exam: examKey, back: currentListHref() })} />
            : <EmptyState className="m-4" icon={<FileText />} title={vi ? 'Không có lượt thi trong trạng thái này.' : 'No attempts in this state.'} />}
        </CanvasTabs.Panel>)}</CanvasTabs> : null}
        {data && pageCount > 1 ? <nav aria-label={vi ? 'Trang lượt thi' : 'Exam attempt pages'} className="flex flex-wrap items-center justify-end gap-3 border-t border-border p-4">
          <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => changeSelection({ status: workFilter, page: page - 1 })}>{vi ? 'Trang trước' : 'Previous page'}</Button>
          <span className="text-sm tabular-nums">{vi ? `Trang ${page} / ${pageCount}` : `Page ${page} of ${pageCount}`}</span>
          <Button size="sm" variant="outline" disabled={page >= pageCount} onClick={() => changeSelection({ status: workFilter, page: page + 1 })}>{vi ? 'Trang sau' : 'Next page'}</Button>
        </nav> : null}
      </DataCard>
    </div>
  );
}
