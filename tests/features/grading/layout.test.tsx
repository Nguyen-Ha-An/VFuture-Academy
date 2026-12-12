// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '@/messages/en.json';
import { staffUiTestMessages } from '@/messages/staff-ui';

const mocks = vi.hoisted(() => ({
  gradingPageContext: vi.fn(),
  readStaffChrome: vi.fn(),
  loginDestination: vi.fn(),
  forbidden: vi.fn(() => { throw new Error('forbidden:403'); }),
  redirect: vi.fn((path: string) => { throw new Error(`redirect:${path}`); }),
}));

vi.mock('@/features/admin/components/AdminSessionGuard', () => ({
  AdminSessionGuard: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-nonce': 'layout-request-nonce' }) }));
vi.mock('next/navigation', () => ({
  useServerInsertedHTML: () => undefined,
  redirect: mocks.redirect,
  forbidden: mocks.forbidden,
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/grading/queue',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/features/workspace/context', () => ({ gradingPageContext: mocks.gradingPageContext }));
vi.mock('@/features/staff-ui/chrome.server', () => ({ readStaffChrome: mocks.readStaffChrome }));
vi.mock('@/lib/auth', () => ({ loginDestination: mocks.loginDestination }));

import GradingLayout from '@/app/grading/layout';
import GradingForbiddenPage from '@/app/grading/forbidden';

function Provider({ children }: { children: React.ReactNode }) {
  return <NextIntlClientProvider locale="en" messages={staffUiTestMessages(en, 'en')}>{children}</NextIntlClientProvider>;
}

describe('Assessment & grading layout gate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.readStaffChrome.mockResolvedValue({ theme: 'system', identity: { name: 'Grader', email: 'grader@example.test', avatarUrl: null, initials: 'GR' } });
    mocks.gradingPageContext.mockResolvedValue({
      workspace: 'grading',
      actor: { userId: 'teacher-1', roles: [] },
      scope: { kind: 'branch', branchId: 'school-a' },
      options: [], branches: [],
      permissions: ['submission.grade', 'exam.release'],
      entries: { studio: null, grading: '/grading', admin: null },
    });
  });
  afterEach(cleanup);

  it('redirects an unauthenticated visitor to login with the grading return path', async () => {
    mocks.loginDestination.mockResolvedValue('/login?next=%2Fgrading%2Fqueue');
    mocks.gradingPageContext.mockImplementationOnce(async () => {
      mocks.redirect(await mocks.loginDestination());
    });

    await expect(GradingLayout({ children: <p>Protected</p> }))
      .rejects.toThrow('redirect:/login?next=%2Fgrading%2Fqueue');
  });

  it('renders the grading shell and its authorized destinations', async () => {
    render(<Provider>{await GradingLayout({ children: <p>Protected</p> })}</Provider>);

    expect(screen.getAllByRole('navigation', { name: 'Teaching navigation' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'Grading' })[0]).toHaveAttribute('href', '/grading/queue');
    expect(screen.getAllByRole('link', { name: 'Assessments' })[0]).toHaveAttribute('href', '/grading/assessments');
    expect(screen.queryByRole('link', { name: 'Reports' })).not.toBeInTheDocument();
    expect(screen.getByText('Protected')).toBeInTheDocument();
  });

  it('shows only reports for a report-only operator', async () => {
    mocks.gradingPageContext.mockResolvedValue({
      workspace: 'grading',
      actor: { userId: 'analyst-1', roles: [] },
      scope: { kind: 'branch', branchId: 'school-b' },
      options: [], branches: [],
      permissions: ['report.branch.read'],
      entries: { studio: null, grading: '/grading', admin: null },
    });

    render(<Provider>{await GradingLayout({ children: <p>Protected</p> })}</Provider>);

    fireEvent.click(screen.getByRole('button', { name: /^More/ }));
    expect(screen.getAllByRole('link', { name: 'Reports' })[0]).toHaveAttribute('href', '/grading/reports');
    expect(screen.queryByRole('link', { name: 'Grading' })).not.toBeInTheDocument();
  });

  it('offers only the authorized grading workspace in global navigation', async () => {
    render(<Provider>{await GradingLayout({ children: <p>Protected</p> })}</Provider>);

    expect(screen.queryByRole('navigation', { name: 'Workspaces' })).not.toBeInTheDocument();
    const global = screen.getByRole('navigation', { name: 'Global navigation' });
    expect(within(global).getByRole('link', { name: 'Teaching' })).toHaveAttribute('href', '/grading');
    expect(within(global).queryByRole('link', { name: 'Studio' })).not.toBeInTheDocument();
    expect(within(global).queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
  });

  it('offers the other authorized workspaces by their landing pages', async () => {
    mocks.gradingPageContext.mockResolvedValue({
      workspace: 'grading',
      actor: { userId: 'lead-1', roles: [] },
      scope: { kind: 'branch', branchId: 'school-a' },
      options: [], branches: [],
      permissions: ['submission.grade'],
      entries: { studio: '/studio', grading: '/grading', admin: '/admin' },
    });

    render(<Provider>{await GradingLayout({ children: <p>Protected</p> })}</Provider>);

    const global = screen.getByRole('navigation', { name: 'Global navigation' });
    expect(within(global).getByRole('link', { name: 'Studio' })).toHaveAttribute('href', '/studio');
    expect(within(global).getByRole('link', { name: 'Admin' })).toHaveAttribute('href', '/admin');
    expect(within(global).getByRole('link', { name: 'Teaching' })).toHaveAttribute('href', '/grading');
    expect(within(global).getByRole('link', { name: 'Teaching' })).toHaveAttribute('aria-current', 'page');
  });

  it('renders the bilingual forbidden fallback', () => {
    render(<Provider><GradingForbiddenPage /></Provider>);

    expect(screen.getByRole('heading', { name: 'Teaching access required' })).toBeInTheDocument();
    expect(screen.getByText('You do not have permission to access Teaching in this scope.')).toBeInTheDocument();
  });
});
