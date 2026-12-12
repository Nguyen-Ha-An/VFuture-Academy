// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';
import { staffUiTestMessages } from '@/messages/staff-ui';
vi.mock('next/navigation', () => ({ useServerInsertedHTML: () => undefined, useRouter: () => ({ push: vi.fn() }) }));
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnnouncementsWorkspace } from '@/features/instructor-grading/AnnouncementsWorkspace';
import { CanvasProvider } from '@/features/canvas/ui';
import { ScheduleWorkspace } from '@/features/instructor-grading/ScheduleWorkspace';

const branches = [{ id: 'school-1', name: 'School One' }];
const options = { courses: [{ id: 'course-1', title: 'Physics' }], versions: [{ courseId: 'course-1', courseTitle: 'Physics', courseVersionId: 'version-1', version: 2 }] };
const response = (data: unknown) => Promise.resolve({ ok: true, json: async () => ({ data }) } as Response);
beforeEach(() => { vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState({}, '', '/'); });

describe('teaching workspaces', () => {
  it.each([
    ['announcements', AnnouncementsWorkspace],
    ['schedules', ScheduleWorkspace],
  ] as const)('opens the linked authorized course in %s for the active school', async (kind, Component) => {
    window.history.replaceState({}, '', '/?branchId=school-1&courseId=course-2');
    const scopedOptions = {
      courses: [...options.courses, { id: 'course-2', title: 'Chemistry' }],
      versions: [...options.versions, {courseId:'course-2', courseTitle:'Chemistry', courseVersionId:'version-2', version:1}],
    };
    const fetchMock = vi.fn((url: string) => url.startsWith('/api/v1/teaching/options') ? response(scopedOptions)
      : kind === 'announcements' ? response({announcements:[]}) : response({assignments:[],schedules:[]}));
    vi.stubGlobal('fetch', fetchMock);
    render(<NextIntlClientProvider locale="en" messages={staffUiTestMessages(messages, 'en')}><CanvasProvider><Component branches={branches} locale="en" /></CanvasProvider></NextIntlClientProvider>);
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => kind === 'announcements'
      ? url.includes('announcements?branchId=school-1&courseId=course-2')
      : url.includes('schedules?branchId=school-1&courseVersionId=version-2'))).toBe(true));
  });

  it.each([
    ['announcements', AnnouncementsWorkspace],
    ['schedules', ScheduleWorkspace],
  ] as const)('requires an explicit selection for an unknown course in %s', async (kind, Component) => {
    window.history.replaceState({}, '', '/?branchId=school-1&courseId=not-assigned');
    const fetchMock = vi.fn((url: string) => url.startsWith('/api/v1/teaching/options') ? response(options)
      : kind === 'announcements' ? response({announcements:[]}) : response({assignments:[],schedules:[]}));
    vi.stubGlobal('fetch', fetchMock);
    render(<NextIntlClientProvider locale="en" messages={staffUiTestMessages(messages, 'en')}><CanvasProvider><Component branches={branches} locale="en" /></CanvasProvider></NextIntlClientProvider>);
    expect(await screen.findByText(/This link is unavailable/)).toBeVisible();
    expect(fetchMock.mock.calls.every(([url]) => url.includes('/teaching/options?'))).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toContain(kind === 'announcements' ? 'operation=announcement' : 'operation=schedule');
    expect(screen.getByLabelText(kind === 'announcements' ? 'Course' : 'Course version')).toHaveValue(kind === 'announcements' ? 'Select course' : 'Select version');
    expect(screen.queryByRole('button', { name: /Save/ })).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => url.includes('not-assigned'))).toBe(false);
  });

  it.each([
    ['announcements', AnnouncementsWorkspace],
    ['schedules', ScheduleWorkspace],
  ] as const)('keeps a user selection when %s options are refetched', async (kind, Component) => {
    window.history.replaceState({}, '', '/?branchId=school-1&courseId=course-1');
    const scopedOptions = { courses: [...options.courses, {id:'course-2',title:'Chemistry'}], versions: [...options.versions, {courseId:'course-2',courseTitle:'Chemistry',courseVersionId:'version-2',version:1}] };
    const fetchMock = vi.fn((url: string) => url.startsWith('/api/v1/teaching/options') ? response(scopedOptions)
      : kind === 'announcements' ? response({announcements:[]}) : response({assignments:[],schedules:[]}));
    vi.stubGlobal('fetch', fetchMock);
    const view = (locale: 'en' | 'vi') => <NextIntlClientProvider locale="en" messages={staffUiTestMessages(messages, 'en')}><CanvasProvider><Component branches={branches} locale={locale} /></CanvasProvider></NextIntlClientProvider>;
    const user = userEvent.setup();
    const {rerender} = render(view('en'));
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url.includes(kind === 'announcements' ? 'courseId=course-1' : 'courseVersionId=version-1'))).toBe(true));
    await user.click(screen.getByLabelText(kind === 'announcements' ? 'Course' : 'Course version'));
    await user.click(await screen.findByRole('option', {name: kind === 'announcements' ? 'Chemistry' : 'Chemistry · Version 1'}));
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url.includes(kind === 'announcements' ? 'courseId=course-2' : 'courseVersionId=version-2'))).toBe(true));
    rerender(view('vi'));
    await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => url.startsWith('/api/v1/teaching/options')).length).toBeGreaterThan(1));
    await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => url.includes(kind === 'announcements' ? 'courseId=course-2' : 'courseVersionId=version-2')).length).toBeGreaterThan(1));
  });

  it.each([AnnouncementsWorkspace, ScheduleWorkspace])('ignores a link for a different school', async Component => {
    window.history.replaceState({}, '', '/?branchId=other-school&courseId=course-1');
    const fetchMock = vi.fn((url: string) => url.startsWith('/api/v1/teaching/options') ? response(options)
      : response({announcements:[],assignments:[],schedules:[]}));
    vi.stubGlobal('fetch', fetchMock);
    render(<NextIntlClientProvider locale="en" messages={staffUiTestMessages(messages, 'en')}><CanvasProvider><Component branches={branches} locale="en" /></CanvasProvider></NextIntlClientProvider>);
    expect(await screen.findByText(/This link is unavailable/)).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls.some(([url]) => url.includes('other-school') || url.includes('/announcements?') || url.includes('/schedules?'))).toBe(false);
  });

  it.each([
    ['courseId=course-1', 'Select the course version'],
    ['courseId=course-1&courseVersionId=wrong', 'This link is unavailable'],
    ['courseId=course-1&courseVersionId=version-3', 'This link is unavailable'],
    ['courseId=course-1&courseId=course-2', 'This link is unavailable'],
  ])('never opens an ambiguous or mismatched schedule for %s', async (params, notice) => {
    window.history.replaceState({}, '', '/?branchId=school-1&' + params);
    const fetchMock = vi.fn((url: string) => url.includes('/options') ? response({
      courses: [...options.courses, { id: 'course-2', title: 'Chemistry' }],
      versions: [...options.versions, { ...options.versions[0], courseVersionId: 'version-2', version: 3 },
        { courseId: 'course-2', courseTitle: 'Chemistry', courseVersionId: 'version-3', version: 1 }],
    }) : response({ assignments: [], schedules: [] }));
    vi.stubGlobal('fetch', fetchMock);
    render(<NextIntlClientProvider locale="en" messages={staffUiTestMessages(messages, 'en')}><CanvasProvider><ScheduleWorkspace branches={branches} locale="en" /></CanvasProvider></NextIntlClientProvider>);
    expect(await screen.findByText(new RegExp(notice))).toBeVisible();
    expect(fetchMock.mock.calls.every(([url]) => url.includes('/options?'))).toBe(true);
    if (!params.includes('wrong') && !params.includes('&')) {
      const user = userEvent.setup();
      await user.click(screen.getByLabelText('Course version'));
      await user.click(await screen.findByRole('option', { name: 'Physics · Version 3' }));
      expect(await screen.findByText(/no assignments to schedule/)).toBeVisible();
      expect(fetchMock.mock.calls.at(-1)?.[0]).toContain('courseVersionId=version-2');
    }
  });

  it('saves a private draft then publishes it only on the explicit action', async () => {
    let published = false;
    let saved = false;
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.startsWith('/api/v1/teaching/options')) return response(options);
      if (url.includes('/publish')) { published = true; return response({}); }
      if (init?.method === 'POST') { saved = true; return response({}); }
      return response({ announcements: saved ? [{ id: 'a1', title: 'Welcome', body: 'Read chapter one', status: published ? 'published' : 'draft', revision: published ? 2 : 1 }] : [] });
    });
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    const { container } = render(<NextIntlClientProvider locale="en" messages={staffUiTestMessages(messages, "en")}><CanvasProvider><main><AnnouncementsWorkspace branches={branches} locale="en" /></main></CanvasProvider></NextIntlClientProvider>);
    expect(container.querySelectorAll('main')).toHaveLength(1);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await user.click(screen.getByLabelText('Course'));
    await user.click(await screen.findByRole('option', { name: 'Physics' }));
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Welcome' } });
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Read chapter one' } });
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Draft')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => url.includes('/publish'))).toBe(false);
    const create = fetchMock.mock.calls.find(([url, init]) => url === '/api/v1/teaching/announcements' && init?.method === 'POST');
    expect(JSON.parse(String(create?.[1]?.body))).toEqual({ branchId: 'school-1', courseId: 'course-1', title: 'Welcome', body: 'Read chapter one' });
    await user.click(screen.getByRole('button', { name: 'Publish' }));
    expect(await screen.findByText('Published')).toBeInTheDocument();
    const publication = fetchMock.mock.calls.find(([url]) => url.includes('/publish'));
    expect(JSON.parse(String(publication?.[1]?.body))).toEqual({ expectedRevision: 1 });
  });

  it('loads school versions and saves an optional deadline in Vietnam time', async () => {
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.startsWith('/api/v1/teaching/options')) return response(options);
      if (init?.method === 'PUT') return response({ schedule: { ...JSON.parse(String(init.body)), updatedAt: '2026-01-01T00:00:00Z' } });
      return response({ schedules: [], assignments: [{ itemId: 'exercise', blockId: null, title: 'First exercise' }] });
    });
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    const { container } = render(<NextIntlClientProvider locale="en" messages={staffUiTestMessages(messages, "en")}><CanvasProvider><main><ScheduleWorkspace branches={branches} locale="en" /></main></CanvasProvider></NextIntlClientProvider>);
    expect(container.querySelectorAll('main')).toHaveLength(1);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await user.click(screen.getByLabelText('Course version'));
    await user.click(await screen.findByRole('option', { name: 'Physics · Version 2' }));
    expect(fetchMock.mock.calls.some(([url]) => url.includes('locale=en'))).toBe(true);
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url.includes('/schedules?'))).toBe(true));
    await user.click(screen.getByLabelText('Assignment'));
    await user.click(await screen.findByRole('option', { name: 'First exercise' }));
    expect(fetchMock.mock.calls.some(([url]) => url.includes('/schedules?') && url.includes('locale=en'))).toBe(true);
    fireEvent.change(screen.getByLabelText('Deadline (optional)'), { target: { value: '2026-11-05T00:30' } });
    await user.click(screen.getByRole('button', { name: 'Save schedule' }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(true));
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT');
    expect(JSON.parse(String(put?.[1]?.body))).toEqual({ branchId: 'school-1', courseVersionId: 'version-1', itemId: 'exercise', blockId: null, dueAt: '2026-11-04T17:30:00.000Z', expectedUpdatedAt: null });
    await user.clear(screen.getByLabelText('Deadline (optional)'));
    await user.click(screen.getByRole('button', { name: 'Save schedule' }));
    await waitFor(() => expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(2));
    const clear = fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT')[1];
    expect(JSON.parse(String(clear[1]?.body))).toMatchObject({ dueAt: null, expectedUpdatedAt: '2026-01-01T00:00:00Z' });
  });
});
