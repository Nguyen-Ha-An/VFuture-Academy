// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import vn from '@/messages/vi.json';
import { staffUiTestMessages } from '@/messages/staff-ui';
import type { GradingQueueItem, GradingQueuePage } from '@/features/grading/queue';
import { GradingOperations } from '@/features/instructor-grading/GradingOperations';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const assignment: GradingQueueItem = {
  id: 'submission', learnerName: 'Nguyễn An', branchId: 'school', branchName: 'School A', courseId: 'science',
  courseTitle: 'Science', courseVersionId: 'version', version: 2, kind: 'assignment', itemId: 'lesson', assessmentId: 'block',
  itemTitle: 'Survey', status: 'submitted', submittedAt: '2026-09-11T12:00:00Z', late: true, attemptNo: 2,
};
const exam: GradingQueueItem = {
  ...assignment, id: 'attempt', learnerName: 'Mai Anh', itemId: 'quiz', assessmentId: 'quiz', itemTitle: 'Final',
  kind: 'exam', status: 'pending_manual', submittedAt: '2026-09-11T09:00:00Z',
};
const data: GradingQueuePage = {
  items: [exam, assignment], options: [exam, assignment], total: 10, summary: { pending: 10, completed: 3, exams: 2, assignments: 8 },
  nextCursor: 'after', previousCursor: '',
};
function mockPage(page: GradingQueuePage) {
  const fetchMock = vi.fn().mockImplementation(async () => Response.json({ data: page }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
function href(name: string, root: HTMLElement = document.body) {
  return new URL(within(root).getByRole('link', { name }).getAttribute('href')!, 'http://example.test');
}

describe('mixed grading queue', () => {
  it('uses the active actor and school and preserves the page and report return across both workbench links', async () => {
    const fetchMock = mockPage(data);
    render(<NextIntlClientProvider locale="vi" timeZone="UTC" messages={staffUiTestMessages(vn, 'vi')}>
      <GradingOperations actorId="teacher" scope="branch:school" fixedSchool={{ id: 'school' }}
        filter={{ courseId: 'science', status: 'pending', cursor: 'start' }} back="/grading/reports" />
    </NextIntlClientProvider>);
    const first = await screen.findByRole('row', { name: /Mai Anh/ });
    const second = screen.getByRole('row', { name: /Nguyễn An/ });
    expect(first).toHaveTextContent('Chờ chấm tay');
    expect(second).toHaveTextContent('Phiên bản 2');
    expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Trường' })).toHaveValue('School A');
    const request = new URL(fetchMock.mock.calls[0][0], 'http://example.test');
    expect(request.pathname).toBe('/api/v1/grading/queue');
    expect(Object.fromEntries(request.searchParams)).toMatchObject({ actorId: 'teacher', branchId: 'school', scope: 'branch:school',
      cursor: 'start', courseId: 'science', locale: 'vi', status: 'pending' });
    const attempt = href('Chấm bài', first);
    expect(attempt.pathname).toBe('/grading/exams/attempt');
    expect(href('Chấm bài', second).pathname).toBe('/grading/assignments/submission');
    const back = new URL(attempt.searchParams.get('back')!, 'http://example.test');
    expect(Object.fromEntries(back.searchParams)).toEqual({ courseId: 'science', status: 'pending', cursor: 'start', back: '/grading/reports' });
    expect(href('Trang trước').searchParams.has('cursor')).toBe(false);
    expect(href('Trang sau').searchParams.get('cursor')).toBe('after');
  });

  it('changes assessment and version together without carrying a stale page cursor', async () => {
    mockPage(data);
    const user = userEvent.setup();
    render(<NextIntlClientProvider locale="en" timeZone="UTC" messages={staffUiTestMessages(en)}>
      <GradingOperations actorId="teacher" scope="central" filter={{ cursor: 'start', status: 'pending' }} />
    </NextIntlClientProvider>);
    await user.click(await screen.findByRole('combobox', { name: 'Assessment' }));
    await user.click(screen.getByRole('option', { name: /Science · Survey/ }));
    await user.click(screen.getByRole('combobox', { name: 'Version' }));
    await user.click(screen.getByRole('option', { name: 'Version 2' }));
    expect(Object.fromEntries(href('Apply filters').searchParams)).toEqual({ kind: 'assignment', courseId: 'science',
      itemId: 'lesson', assessmentId: 'block', courseVersionId: 'version', status: 'pending' });
    expect(href('Reset').search).toBe('');
  });

  it('keeps an invalid URL distinct from an empty queue and does not broaden its scope', async () => {
    const fetchMock = mockPage(data);
    render(<NextIntlClientProvider locale="en" messages={staffUiTestMessages(en)}>
      <GradingOperations actorId="teacher" scope="central" filter={null} />
    </NextIntlClientProvider>);
    expect(screen.getByRole('alert')).toHaveTextContent('invalid');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
