// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { getByRole } from '@testing-library/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ComponentProps, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/messages/en.json';
import { staffUiTestMessages } from '@/messages/staff-ui';
import type { GradingHomeOverview } from '@/features/grading/ui/GradingHomeView';
import type { GradingWorkbenchHeader } from '@/features/grading/detail';

const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  overview: vi.fn(),
  workbench: vi.fn(async (): Promise<GradingWorkbenchHeader> => ({ titles: null, nextHref: Promise.resolve(null) })),
  forbidden: vi.fn(() => { throw new Error('forbidden:403'); }),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ forbidden: mocks.forbidden, redirect: vi.fn(), notFound: vi.fn() }));
vi.mock('next-intl/server', () => ({
  getLocale: vi.fn(async () => 'en'),
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock('@/features/workspace/context', () => ({ gradingPageContext: mocks.context }));
vi.mock('@/features/grading/queue', () => ({ gradingQueue: mocks.overview }));
vi.mock('@/features/grading/detail', () => ({ gradingWorkbenchHeader: mocks.workbench }));
vi.mock('@/lib/supabase/server', () => ({ supabaseService: vi.fn() }));
vi.mock('@/features/reporting/ui/LearningReports', () => ({ LearningReports: vi.fn(() => null) }));
vi.mock('@/features/instructor-grading/GradingWorkbench', () => ({ GradingWorkbench: vi.fn(() => null) }));

import GradingOverviewPage from '@/app/grading/page';
import LearningReportsPage from '@/app/grading/reports/page';
import GradingAssignmentPage from '@/app/grading/assignments/[id]/page';
import GradingExamPage from '@/app/grading/exams/[id]/page';
import type { Permission } from '@/lib/permissions';

afterEach(() => document.body.replaceChildren());

function context(permissions: Permission[], scope: 'central' | 'branch' = 'branch') {
  return {
    workspace: 'grading' as const,
    actor: {
      userId: 'teacher-1', roles: [],
      authorization: {
        source: 'database' as const, accountStatus: 'active' as const,
        memberships: [{ branchId: 'school-a', status: 'active' as const }],
        assignments: [{
          roleDefinitionId: 'role',
          scope: scope === 'central' ? { kind: 'central' as const } : { kind: 'branch' as const, branchId: 'school-a' },
          permissions,
        }],
      },
    },
    scope: scope === 'central' ? { kind: 'central' as const } : { kind: 'branch' as const, branchId: 'school-a' },
    options: [], branches: [], permissions,
    entries: { studio: null, grading: '/grading', admin: null },
  };
}

function overviewFixture(): GradingHomeOverview {
  return {
    summary: { pending: 9, completed: 1, exams: 1, assignments: 8 },
    items: Array.from({ length: 6 }, (_, i) => ({
      id: 'work-' + i, learnerName: 'Learner ' + i, kind: i ? 'assignment' : 'exam', itemId: 'lesson',
      courseTitle: 'Tư duy thiết kế', itemTitle: 'Bài tập 1', courseId: 'design', courseVersionId: 'version',
      assessmentId: 'assessment', version: 1, branchId: 'school-a', branchName: 'School A',
      status: i ? 'submitted' : 'pending_manual', submittedAt: '2026-09-21T09:00:00.000Z', attemptNo: 1, late: null,
    })),
  };
}

function markup(page: ReactElement) {
  const provider = {
    locale: 'en', messages: staffUiTestMessages(en, 'en'), timeZone: 'UTC', now: new Date('2026-09-25T12:00:00.000Z'),
  } as Omit<ComponentProps<typeof NextIntlClientProvider>, 'children'> as ComponentProps<typeof NextIntlClientProvider>;
  return renderToStaticMarkup(createElement(NextIntlClientProvider, provider, page));
}

describe('Teaching home', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.overview.mockResolvedValue(overviewFixture());
  });

  it('opens the queue without duplicating the navigation', async () => {
    mocks.context.mockResolvedValue(context(['submission.grade']));

    const html = markup(await GradingOverviewPage());

    expect(html).toContain('/grading/queue');
    expect(html).not.toContain('/grading/assessments');
    expect(html).not.toContain('/grading/reports');
  });

  it('shows a report-only operator reports alone', async () => {
    mocks.context.mockResolvedValue(context(['report.branch.read']));

    const html = markup(await GradingOverviewPage());

    expect(html).toContain('/grading/reports');
    expect(html).not.toContain('/grading/queue');
    expect(html).not.toContain('/grading/assessments');
    expect(html).not.toContain('Grade next');
    expect(mocks.overview).not.toHaveBeenCalled();
  });

  it('never offers a Studio or Administration destination', async () => {
    mocks.context.mockResolvedValue(context(['submission.grade', 'exam.release', 'report.branch.read']));

    const html = markup(await GradingOverviewPage());

    expect(html).not.toContain('/studio');
    expect(html).not.toContain('/admin');
  });

  it('uses the first five from the scoped queue and opens the oldest manual exam first', async () => {
    const staff = context(['submission.grade']);
    mocks.context.mockResolvedValue(staff);
    const html = markup(await GradingOverviewPage());
    expect(mocks.overview).toHaveBeenCalledWith(staff.actor, { branchId: 'school-a', status: 'pending', limit: 5 }, 'en');
    document.body.innerHTML = html;
    expect(getByRole(document.body, 'link', { name: 'Grade next' })).toHaveAttribute('href', '/grading/exams/work-0?branchId=school-a&back=%2Fgrading');
    expect(html).toContain('9 submissions waiting to grade');
    expect(html).toContain('/grading/assignments/work-4');
    expect(html).not.toContain('/grading/assignments/work-5');
    expect(html).not.toContain('Grading throughput');
    expect(html).not.toContain('Recently graded');
    expect(html).not.toContain('Shortcuts');
  });

  it('disables Grade next with a reason when nothing is waiting', async () => {
    mocks.context.mockResolvedValue(context(['submission.grade']));
    mocks.overview.mockResolvedValue({ items: [], summary: { pending: 0, completed: 1, exams: 0, assignments: 0 } });
    document.body.innerHTML = markup(await GradingOverviewPage());
    const gradeNext = getByRole(document.body, 'button', { name: 'Grade next' });
    expect(gradeNext).toBeDisabled();
    expect(gradeNext).not.toHaveAttribute('href');
    expect(gradeNext).toHaveAccessibleDescription('Nothing is waiting to be graded.');
  });

  it('distinguishes failed reads from an empty workload', async () => {
    mocks.context.mockResolvedValue(context(['submission.grade']));
    mocks.overview.mockRejectedValueOnce(new Error('offline'));
    const html = markup(await GradingOverviewPage());
    expect(html).toContain('The grading queue could not be read.');
    expect(html).not.toContain('0 submissions');
  });
});

describe('learning reports page authorization', () => {
  beforeEach(() => vi.clearAllMocks());

  it('accepts a branch report reader and keeps its filters', async () => {
    mocks.context.mockResolvedValue(context(['report.branch.read']));

    const page = await LearningReportsPage({ searchParams: Promise.resolve({ from: '2026-09-01', branchId: 'school-a', nonsense: 'x' }) });

    expect(page.props.initialFilters).toEqual({ from: '2026-09-01', branchId: 'school-a' });
    expect(page.props.canGrade).toBe(false);
  });

  it('accepts the retained legacy analytics permission', async () => {
    mocks.context.mockResolvedValue(context(['analytics.branch.read']));

    await expect(LearningReportsPage({ searchParams: Promise.resolve({}) })).resolves.toBeTruthy();
  });

  it('requires a global report permission at Central scope', async () => {
    mocks.context.mockResolvedValue(context(['report.branch.read'], 'central'));

    await expect(LearningReportsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow('forbidden:403');
  });

  it('refuses a grader who cannot read reports', async () => {
    mocks.context.mockResolvedValue(context(['submission.grade']));

    await expect(LearningReportsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow('forbidden:403');
  });
});

describe('grading workbench pages', () => {
  beforeEach(() => vi.clearAllMocks());

  it('opens an assignment workbench with no exam release control', async () => {
    mocks.context.mockResolvedValue(context(['submission.grade']));

    const page = await GradingAssignmentPage({ params: Promise.resolve({ id: 'submission-1' }) });

    expect(page.props).toMatchObject({
      kind: 'assignments', id: 'submission-1', scope: 'branch:school-a', locale: 'en', canRelease: false,
    });
  });

  it('opens an exam workbench and offers release only to a release holder', async () => {
    mocks.context.mockResolvedValue(context(['submission.grade', 'exam.release']));
    const released = await GradingExamPage({ params: Promise.resolve({ id: 'attempt-1' }) });
    expect(released.props).toMatchObject({ kind: 'exams', id: 'attempt-1', canRelease: true });

    mocks.context.mockResolvedValue(context(['submission.grade']));
    const withheld = await GradingExamPage({ params: Promise.resolve({ id: 'attempt-1' }) });
    expect(withheld.props.canRelease).toBe(false);
  });

  it('passes the server-resolved titles and next link, read once with the URL filters and scope', async () => {
    mocks.context.mockResolvedValue(context(['submission.grade']));
    mocks.workbench.mockResolvedValueOnce({
      titles: { course: 'Tư duy thiết kế', item: 'Bài tập 1' },
      nextHref: Promise.resolve('/grading/assignments/submission-2?branchId=school-a'),
    });
    const search = { branchId: 'school-a', back: '/grading/queue?status=pending' };

    const page = await GradingAssignmentPage({ params: Promise.resolve({ id: 'submission-1' }), searchParams: Promise.resolve(search) });

    expect(mocks.workbench).toHaveBeenCalledTimes(1);
    expect(mocks.workbench).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'assignments', id: 'submission-1', locale: 'en', search, scopeBranchId: 'school-a',
    }));
    expect(page.props).toMatchObject({ titles: { course: 'Tư duy thiết kế', item: 'Bài tập 1' } });
    // "Next in queue" is streamed: the page hands the workbench the pending promise, unawaited.
    await expect(page.props.nextHref).resolves.toBe('/grading/assignments/submission-2?branchId=school-a');
  });

  it('reads the exam workbench context for the attempt', async () => {
    mocks.context.mockResolvedValue(context(['submission.grade'], 'central'));
    const page = await GradingExamPage({ params: Promise.resolve({ id: 'attempt-1' }) });
    expect(mocks.workbench).toHaveBeenCalledWith(expect.objectContaining({ kind: 'exams', id: 'attempt-1', scopeBranchId: null }));
    expect(page.props.titles).toBeNull();
    await expect(page.props.nextHref).resolves.toBeNull();
  });
});
