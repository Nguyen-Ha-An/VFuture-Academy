// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';
const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/features/canvas/ui', () => ({
  CanvasButton: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props}>{children}</button>,
  CanvasSelect: ({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: { value: string; label: string }[] }) => <label>{label}<select value={value} onChange={event => onChange(event.target.value)}>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>,
  CanvasCheckbox: ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) => <label><input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} />{label}</label>,
}));
import { CourseTeachersManager } from '@/features/teaching/ui/CourseTeachersManager';
const ok = (data: unknown) => new Response(JSON.stringify({ data }), { status: 200 });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it('loads all teacher pages and reloads the latest revision after a conflict', async () => {
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/teaching/teacher-summaries?')) {
      const reload = url.includes('courseId=c');
      return ok({ courses: [{ courseId: 'c', branchId: 'school', title: 'Course', revision: reload ? 2 : 1,
        teachers: reload ? [{ userId: 'b', displayName: 'Be', role: 'primary' }] : [] }], hasMore: false });
    }
    if (url.includes('teacher-options')) return url.includes('page=2') ? ok({ teachers: [{ userId: 'b', displayName: 'Be', handle: null }], hasMore: false }) : ok({ teachers: [{ userId: 'a', displayName: 'An', handle: null }], hasMore: true });
    if (init?.method === 'PUT') return new Response('', { status: 409 });
    throw new Error('Unexpected endpoint');
  });
  vi.stubGlobal('fetch', fetcher);
  render(<NextIntlClientProvider locale="en" messages={messages}><CourseTeachersManager branchId="school" locale="en" /></NextIntlClientProvider>);
  const edit = await screen.findByRole('button', { name: 'Edit' });
  expect(fetcher).toHaveBeenCalledTimes(1);
  fireEvent.click(edit);
  fireEvent.change(await screen.findByLabelText('Primary teacher'), { target: { value: 'a' } });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Be' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save assignments' }));
  await screen.findByText(/latest version has been loaded/);
  const put = fetcher.mock.calls.find(([, init]) => init?.method === 'PUT')!;
  expect(JSON.parse(String(put[1]?.body))).toEqual({ branchId: 'school', expectedRevision: 1, teachers: [{ userId: 'a', role: 'primary' }, { userId: 'b', role: 'assistant' }] });
  await waitFor(() => expect(screen.getByLabelText('Primary teacher')).toHaveValue('b'));
});

it.each(['success', 'conflict', 'conflict-reload-error'] as const)('prevents switching courses during a deferred %s save and reload', async outcome => {
  let release!: (response: Response) => void;
  const pending = new Promise<Response>(resolve => { release = resolve; });
  let releaseReload!: (response: Response) => void;
  const pendingReload = new Promise<Response>(resolve => { releaseReload = resolve; });
  let courseAReads = 0;
  const row = (id: string, revision = 1) => ({ courseId: id, title: 'Course ' + id.toUpperCase(), branchId: 'school', revision, teachers: [] });
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/teaching/teacher-summaries?')) {
      courseAReads++;
      return url.includes('courseId=a') ? pendingReload : ok({ courses: [row('a'), row('b')], hasMore: true });
    }
    if (url.includes('teacher-options')) return ok({ teachers: [], hasMore: false });
    if (init?.method === 'PUT') return pending;
    throw new Error('Unexpected endpoint');
  });
  vi.stubGlobal('fetch', fetcher);
  render(<NextIntlClientProvider locale="en" messages={messages}><CourseTeachersManager branchId="school" locale="en" /></NextIntlClientProvider>);
  const edits = await screen.findAllByRole('button', { name: 'Edit' });
  expect(fetcher).toHaveBeenCalledTimes(1);
  fireEvent.click(edits[0]!);
  await screen.findByLabelText('Primary teacher');
  fireEvent.click(screen.getByRole('button', { name: 'Save assignments' }));
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  expect(edits[1]).toBeDisabled();
  fireEvent.click(edits[1]!);
  expect(screen.getByRole('heading', { name: 'Assign teachers for Course A' })).toBeVisible();
  release(outcome === 'success' ? ok(row('a', 2)) : new Response('', { status: 409 }));
  if (outcome !== 'success') {
    await waitFor(() => expect(courseAReads).toBe(2));
    expect(edits[1]).toBeDisabled();
    fireEvent.click(edits[1]!);
    releaseReload(outcome === 'conflict' ? ok({ courses: [row('a', 2)], hasMore: false }) : new Response('', { status: 503 }));
    if (outcome === 'conflict-reload-error') expect(await screen.findByRole('alert')).toHaveTextContent('Could not save or reload');
  }
  await waitFor(() => expect(edits[1]).toBeEnabled());
  fireEvent.click(edits[1]!);
  expect(screen.getByRole('heading', { name: 'Assign teachers for Course B' })).toBeVisible();
});


it('protects an unsaved course during pagination, then discards without a write', async () => {
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'https://academy.test');
    if (url.pathname.endsWith('/teacher-options')) return ok({ teachers: [{ userId: 'a', displayName: 'An' }], hasMore: false });
    const first = url.searchParams.get('page') === '1';
    return ok({ hasMore: first, courses: [{ courseId: 'c', title: first ? 'First' : 'Second', branchId: 'school', revision: 3, teachers: [] }] });
  });
  vi.stubGlobal('fetch', fetcher);
  render(<NextIntlClientProvider locale="en" messages={messages}><CourseTeachersManager branchId="school" locale="en" /></NextIntlClientProvider>);
  fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
  fireEvent.change(await screen.findByLabelText('Primary teacher'), { target: { value: 'a' } });
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Stay' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByLabelText('Primary teacher')).toHaveValue('a');
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Discard changes' }));
  expect(await screen.findByText('Second')).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(screen.queryByLabelText('Primary teacher')).toBeNull();
});
