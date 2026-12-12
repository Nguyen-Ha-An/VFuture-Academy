// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { breadcrumbTrail, isNavigationItemActive } from '@/components/ShellPrimitives';
import { navIcons } from '@/features/staff-ui/nav-icons';
import { staffNavigation, staffDestinations } from '@/features/staff-ui/navigation';
import type { StaffChrome } from '@/features/staff-ui/types';
import { StaffWorkspaceShell } from '@/features/staff-ui/ui/StaffWorkspaceShell';
import { StaffPageHeader } from '@/features/workspace/ui/StaffPageHeader';
import { adminNavigation } from '@/lib/admin-navigation';
import { gradingNavigation } from '@/lib/grading-navigation';
import { PERMISSIONS, type Permission } from '@/lib/authorization';
import { studioNavigation } from '@/lib/studio-navigation';
import { shellNavigation, workspaceNavigationFor, type WorkspaceEntries } from '@/lib/workspace-navigation';
import type { StaffWorkspace } from '@/lib/workspaces';
import en from '@/messages/en.json';
import { staffUiTestMessages } from '@/messages/staff-ui';

const nav = vi.hoisted(() => ({ pathname: '/studio', push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useServerInsertedHTML: () => undefined, usePathname: () => nav.pathname, useRouter: () => nav, useSearchParams: () => new URLSearchParams() }));

// Sibling shell parts belong to other files; stand-ins keep these tests about the core shell.
vi.mock('@/features/staff-ui/ui/WorkspaceScopeSwitcher', () => ({ WorkspaceScopeSwitcher: ({ workspace }: { workspace: string }) => <div data-testid="switcher">{workspace}</div> }));
// This file checks the core shell's identity/theme wiring. Account Tray exit,
// focus and interaction contracts have their own unit and browser coverage.
vi.mock('@/features/canvas/ui/AccountTray', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/canvas/ui/AccountTray')>()),
  AccountTray: ({ identity, theme }: { identity: { name: string }; theme: string }) => <div data-testid="account-tray" data-theme={theme}>{identity.name}</div>,
}));
vi.mock('@/features/staff-ui/ui/StaffCommandMenu', () => ({ StaffCommandMenu: () => <button type="button">Search</button> }));
vi.mock('@/features/staff-ui/ui/StaffThemeMenu', () => ({ StaffThemeMenu: ({ theme }: { theme: string }) => <span data-testid="theme-menu">{theme}</span> }));

const messages = staffUiTestMessages(en, 'en');
const ALL = PERMISSIONS as readonly Permission[];
const entries: WorkspaceEntries = { studio: '/studio', grading: '/grading', admin: '/admin' };
const chrome = (overrides: Partial<StaffChrome> = {}): StaffChrome => ({
  theme: 'system',
  identity: { name: 'Nguyễn Thị Minh Khai', email: 'khai@example.com', avatarUrl: null, initials: 'NK' },
  ...overrides,
});
const labels = { studio: en.studioNav, grading: en.gradingNav, admin: en.adminNav } as Record<StaffWorkspace, Record<string, string>>;
const navName = { studio: en.common.studioNavigation, grading: en.common.gradingNavigation, admin: en.adminNav.navigation };

function view(workspace: StaffWorkspace, { permissions = ALL, pathname, shellChrome = chrome(), title }: { permissions?: readonly Permission[]; pathname: string; shellChrome?: StaffChrome; title?: string }) {
  nav.pathname = pathname;
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <StaffWorkspaceShell workspace={workspace} chrome={shellChrome} permissions={[...permissions]} entries={entries}>
        <StaffPageHeader title={title ?? 'Page heading'} />
      </StaffWorkspaceShell>
    </NextIntlClientProvider>,
  );
}

function clearSidebarCookie() {
  document.cookie = 'sidebar_state=; path=/; max-age=0';
}

/** The item the legacy shells highlight (NavigationList + isNavigationItemActive over the same items). */
function legacyActive(workspace: StaffWorkspace, pathname: string) {
  const items = shellNavigation(workspaceNavigationFor(workspace, ALL), (key) => labels[workspace][key]);
  return items.filter((item) => isNavigationItemActive(pathname, item.href, item.matches)).map((item) => item.key);
}

const ROUTES: Array<[StaffWorkspace, string]> = [
  ['studio', '/studio'],
  ['studio', '/studio/courses'],
  ['studio', '/studio/courses/course-1/notebooks/item-1'],
  ['studio', '/studio/library'],
  ['studio', '/studio/resources/res-1'],
  ['studio', '/studio/media'],
  ['studio', '/studio/bank/q-1'],
  ['studio', '/studio/reviews'],
  ['studio', '/studio/mcp'],
  ['grading', '/grading'],
  ['grading', '/grading/assessments'],
  ['grading', '/grading/queue'],
  ['grading', '/grading/assignments/sub-1'],
  ['grading', '/grading/exams/attempt-1'],
  ['grading', '/grading/reports'],
  ['admin', '/admin'],
  ['admin', '/admin/users'],
  ['admin', '/admin/users/00000000-0000-4000-8000-000000000001'],
  ['admin', '/admin/branches/b-1'],
  ['admin', '/admin/roles'],
  ['admin', '/admin/enrollment-migration'],
  ['admin', '/admin/audit'],
];

beforeEach(() => {
  clearSidebarCookie();
  window.innerWidth = 1280;
});
afterEach(() => {
  cleanup();
  clearSidebarCookie();
});

describe('staff navigation model', () => {
  it.each(ROUTES)('%s %s highlights exactly the legacy owning item', (workspace, pathname) => {
    const model = staffNavigation(workspace, ALL, pathname, { item: (key) => labels[workspace][key], navigation: 'nav' });
    const active = model.groups.flatMap((group) => group.items).filter((item) => item.active).map((item) => item.key);
    expect(active).toHaveLength(1);
    expect(active).toEqual(legacyActive(workspace, pathname));
  });

  it('highlights nothing on a route no item owns, like the legacy shells', () => {
    const model = staffNavigation('studio', ALL, '/studio/unknown', { item: (key) => key, navigation: 'nav' });
    expect(model.groups.flatMap((group) => group.items).some((item) => item.active)).toBe(false);
    expect(legacyActive('studio', '/studio/unknown')).toEqual([]);
  });

  it('groups admin items by their nav group and filters by permission', () => {
    const model = staffNavigation('admin', ['admin.access', 'member.read', 'audit.read'], '/admin', { item: (key) => labels.admin[key], navigation: 'nav' });
    expect(model.groups.map((group) => [group.key, group.label, group.items.map((item) => item.key)])).toEqual([
      ['overview', undefined, ['overview']],
      ['people', en.adminNav.people, ['users']],
      ['system', en.adminNav.system, ['audit']],
    ]);
  });

  it('lists labelled child sections for the command menu', () => {
    const model = staffNavigation('studio', ALL, '/studio', { item: (key) => labels.studio[key], navigation: 'nav' });
    const library = model.groups[0].items.find((item) => item.key === 'library');
    expect(library?.sections?.map((section) => section.label)).toEqual([en.studioNav.resources, en.studioNav.opportunities, en.studioNav.projects]);
  });

  it('has an icon for every nav key and child section', () => {
    const keys = [...studioNavigation, ...gradingNavigation, ...adminNavigation].flatMap((item) => [item.key, ...('matches' in item ? item.matches.flatMap((match) => ('key' in match ? [match.key] : [])) : [])]);
    for (const key of keys) expect(navIcons).toHaveProperty(key);
  });

  it('exposes the legacy breadcrumb trail as a pure helper', () => {
    const items = shellNavigation(workspaceNavigationFor('studio', ALL), (key) => labels.studio[key]);
    expect(breadcrumbTrail('/studio/resources/res-1', items)).toEqual({
      parent: expect.objectContaining({ key: 'library' }),
      crumbs: [{ label: en.studioNav.resources, href: '/studio/resources' }, { label: 'res 1', href: '/studio/resources/res-1' }],
    });
    const grading = shellNavigation(workspaceNavigationFor('grading', ALL), (key) => labels.grading[key]);
    expect(breadcrumbTrail('/grading/assignments/sub-1', grading)?.crumbs).toEqual([{ label: 'sub 1', href: '/grading/assignments/sub-1' }]);
    expect(breadcrumbTrail('/studio/unknown', items)).toBeNull();
  });
});

describe('StaffWorkspaceShell', () => {
  it('renders the landmarks, skip link and a themed .vf-staff root', () => {
    const { container } = view('studio', { pathname: '/studio/library', shellChrome: chrome({ theme: 'dark' }) });
    const root = container.querySelector('.vf-staff');
    expect(root).toHaveAttribute('data-theme', 'dark');
    // StaffPageHeader renders a <header> inside <main>; the shell's banner is the one outside it.
    const banners = screen.getAllByRole('banner').filter((element) => !element.closest('main'));
    expect(banners).toHaveLength(1);
    const banner = banners[0];
    expect(banner).toHaveClass('staff-banner');
    expect(within(banner).queryByRole('button', { name: /needs attention/i })).toBeNull();
    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'studio-main');
    expect(main).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('link', { name: en.common.skipToContent })).toHaveAttribute('href', '#studio-main');
    expect(screen.getByRole('navigation', { name: en.common.studioNavigation })).toBeInTheDocument();
    expect(screen.getByTestId('switcher')).toHaveTextContent('studio');
    expect(screen.getByTestId('account-tray')).toHaveTextContent('Nguyễn Thị Minh Khai');
    expect(screen.getByTestId('account-tray')).toHaveAttribute('data-theme', 'dark');
    expect(within(screen.getByRole('navigation', { name: 'Global navigation' })).getByRole('button', { name: 'Account' }))
      .toHaveAttribute('aria-controls', 'academy-account-tray');
  });

  it('server-renders the contextual links and theme on first paint', () => {
    nav.pathname = '/admin/users';
    const html = renderToString(
      <NextIntlClientProvider locale="en" messages={messages}>
        <StaffWorkspaceShell workspace="admin" chrome={chrome({ theme: 'light' })} permissions={[...ALL]} entries={entries}>x</StaffWorkspaceShell>
      </NextIntlClientProvider>,
    );
    const root = new DOMParser().parseFromString(html, 'text/html').querySelector('.vf-staff');
    expect(root?.getAttribute('data-theme')).toBe('light');
    expect(root?.querySelector('.staff-destinations a[aria-current]')?.textContent).toBe(en.adminNav.users);
  });

  it('leaves data-theme off for the system theme', () => {
    const { container } = view('grading', { pathname: '/grading' });
    expect(container.querySelector('.vf-staff')).not.toHaveAttribute('data-theme');
  });

  it.each(ROUTES)('%s %s marks exactly one nav link as the current page', (workspace, pathname) => {
    view(workspace, { pathname });
    const global = screen.getByRole('navigation', { name: 'Global navigation' });
    expect(within(global).getAllByRole('link').filter(link => link.getAttribute('aria-current') === 'page')).toHaveLength(1);
    const navigation = screen.getByRole('navigation', { name: navName[workspace] });
    const more = navigation.querySelector<HTMLElement>('button[data-active]');
    if (more) fireEvent.click(more);
    const current = within(navigation).getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page');
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAccessibleName(labels[workspace][legacyActive(workspace, pathname)[0]]);
  });

  it('moves focus to the page heading on navigation, but not on the first render', () => {
    const { rerender } = view('grading', { pathname: '/grading' });
    expect(screen.getByRole('heading', { level: 1, name: 'Page heading' })).not.toHaveFocus();
    expect(document.activeElement).toBe(document.body);
    nav.pathname = '/grading/queue';
    rerender(
      <NextIntlClientProvider locale="en" messages={messages}>
        <StaffWorkspaceShell workspace="grading" chrome={chrome()} permissions={[...ALL]} entries={entries}><StaffPageHeader title="Queue" /></StaffWorkspaceShell>
      </NextIntlClientProvider>,
    );
    const heading = screen.getByRole('heading', { level: 1, name: 'Queue' });
    expect(heading).toHaveFocus();
    expect(heading).toHaveAttribute('tabindex', '-1');
  });

  it('waits for a streamed destination heading and stops observing after focus is handed over', async () => {
    const { rerender } = view('studio', { pathname: '/studio' });
    nav.pathname = '/studio/library';
    const shell = (children: React.ReactNode) => <NextIntlClientProvider locale="en" messages={messages}><StaffWorkspaceShell workspace="studio" chrome={chrome()} permissions={[...ALL]} entries={entries}>{children}</StaffWorkspaceShell></NextIntlClientProvider>;
    rerender(shell(<p role="status">Loading content</p>));
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    rerender(shell(<><StaffPageHeader title="Streamed library" /><input aria-label="Library search" /></>));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Streamed library' })).toHaveFocus());
    const search = screen.getByRole('textbox', { name: 'Library search' });
    search.focus();
    rerender(shell(<><StaffPageHeader title="Streamed library" /><input aria-label="Library search" /><p>New result</p></>));
    expect(search).toHaveFocus();
  });

  it('ends the breadcrumbs with the registered record title, never the raw ID', () => {
    view('admin', { pathname: '/admin/users/00000000-0000-4000-8000-000000000001', title: 'Trần Văn Bảo' });
    const crumbs = screen.getByRole('navigation', { name: en.common.breadcrumbs });
    expect(within(crumbs).getByRole('link', { name: en.adminNav.users })).toHaveAttribute('href', '/admin/users');
    expect(within(crumbs).getByText('Trần Văn Bảo')).toHaveAttribute('aria-current', 'page');
    expect(crumbs.textContent).not.toContain('00000000');
  });

  it.each([
    ['studio', ['home', 'courses', 'library', 'reviews'], ['questionBank', 'media', 'mcp']],
    ['grading', ['home', 'queue', 'assessments', 'schedule', 'announcements'], ['reports']],
    ['admin', ['overview', 'users', 'branches', 'roles'], ['audit', 'enrollmentMigration', 'mcp']],
  ] as const)('orders %s links independently of landing priority', (workspace, primary, more) => {
    const model = staffNavigation(workspace, ALL, '/' + workspace, { item: key => key, navigation: 'nav' });
    const links = staffDestinations(workspace, model, false);
    expect(links.primary.map(item => item.key)).toEqual(primary);
    expect(links.more.map(item => item.key)).toEqual(more);
    expect([...links.primary, ...links.more]).toHaveLength(workspaceNavigationFor(workspace, ALL).length);
  });

  it('discloses only authorized links and restores focus on Escape', async () => {
    const user = userEvent.setup();
    const { container } = view('studio', { pathname: '/studio/courses', permissions: ['course.read'] });
    expect(container.querySelector('.canvas-context-navigation')).toBeNull();
    expect(container.querySelector('[data-sidebar="trigger"]')).toBeNull();
    expect(screen.queryByRole('navigation', { name: en.common.breadcrumbs })).toBeNull();
    const nav = screen.getByRole('navigation', { name: en.common.studioNavigation });
    const more = within(nav).getByRole('button', { name: en.common.more });
    more.focus();
    await user.keyboard('{Enter}{Tab}');
    expect(within(nav).getByRole('link', { name: en.studioNav.mcp })).toHaveFocus();
    expect(within(nav).queryByRole('link', { name: en.studioNav.media })).toBeNull();
    expect(within(nav).queryByRole('link', { name: en.studioNav.questionBank })).toBeNull();
    await user.keyboard('{Escape}');
    expect(more).toHaveFocus();
    expect(more).toHaveAttribute('aria-expanded', 'false');
  });

  it('omits More when there are no secondary destinations', () => {
    view('grading', { pathname: '/grading/queue', permissions: ['submission.grade'] });
    expect(screen.queryByRole('button', { name: en.common.more })).toBeNull();
  });

  it('fills the editor and ends the nested trail with the course title', () => {
    const { container } = view('studio', { pathname: '/studio/courses/course-1', title: 'Khóa học tối giản' });
    const crumbs = screen.getByRole('navigation', { name: en.common.breadcrumbs });
    expect(within(crumbs).getByRole('link', { name: en.studioNav.courses })).toHaveAttribute('href', '/studio/courses');
    expect(within(crumbs).getByText('Khóa học tối giản')).toHaveAttribute('aria-current', 'page');
    expect(crumbs.textContent).not.toContain('course-1');
    expect(container.querySelector('.vf-staff-course-editor')).not.toBeNull();
    expect(document.cookie).not.toContain('sidebar_state');
  });

  describe('on a phone', () => {
    beforeEach(() => {
      window.innerWidth = 375;
    });

    it('opens the drawer from "Open menu"; Escape closes it and returns focus to the trigger', async () => {
      const user = userEvent.setup();
      view('grading', { pathname: '/grading/queue' });
      const trigger = screen.getByRole('button', { name: en.common.menu });
      expect(trigger).toHaveAttribute('aria-expanded', 'false');
      await user.click(trigger);
      const drawer = screen.getByRole('dialog', { name: en.common.gradingNavigation });
      expect(trigger).toHaveAttribute('aria-expanded', 'true');
      expect(within(drawer).getByRole('link', { name: en.gradingNav.queue })).toHaveAttribute('aria-current', 'page');
      expect(within(drawer).queryByTestId('switcher')).toBeNull();
      expect(within(drawer).getByRole('button', { name: en.common.close })).toBeInTheDocument();
      await waitFor(() => expect(drawer.contains(document.activeElement)).toBe(true));
      // InstUI 11.7 FocusRegion listens to keyup's legacy keyCode, which jsdom's userEvent omits.
      fireEvent.keyUp(document.activeElement!, { key: 'Escape', code: 'Escape', keyCode: 27, which: 27 });
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      await waitFor(() => expect(trigger).toHaveFocus());
      expect(document.cookie).not.toContain('sidebar_state');
    });

    it('closes the drawer with the localized close button', async () => {
      const user = userEvent.setup();
      view('studio', { pathname: '/studio' });
      await user.click(screen.getByRole('button', { name: en.common.menu }));
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: en.common.close }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      await waitFor(() => expect(screen.getByRole('button', { name: en.common.menu })).toHaveFocus());
    });

    it('closes the drawer on navigation and focuses the new page heading', async () => {
      const user = userEvent.setup();
      const { rerender } = view('studio', { pathname: '/studio' });
      await user.click(screen.getByRole('button', { name: en.common.menu }));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      nav.pathname = '/studio/courses';
      await act(async () => {
        rerender(
          <NextIntlClientProvider locale="en" messages={messages}>
            <StaffWorkspaceShell workspace="studio" chrome={chrome()} permissions={[...ALL]} entries={entries}><StaffPageHeader title="Courses" /></StaffWorkspaceShell>
          </NextIntlClientProvider>,
        );
      });
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Courses' })).toHaveFocus());
    });
  });
});
