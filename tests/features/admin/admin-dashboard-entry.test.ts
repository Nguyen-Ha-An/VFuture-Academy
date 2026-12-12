import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ComponentProps, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';

import en from '@/messages/en.json';
import vi_ from '@/messages/vi.json';
import { staffUiTestMessages } from '@/messages/staff-ui';

import { ApiError } from '@/lib/api';
import type { Permission } from '@/lib/permissions';

const mocks = vi.hoisted(() => ({
  adminPageContext: vi.fn(),
  adminWorkspacePageContext: vi.fn(),
  managementRead: vi.fn(),
  missingTeacherCourses: vi.fn(),
  redirect: vi.fn((path: string) => { throw new Error(`redirect:${path}`); }),
  forbidden: vi.fn(() => { throw new Error('forbidden:403'); }),
  locale: 'en',
}));

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ redirect: mocks.redirect, forbidden: mocks.forbidden }));
vi.mock('next-intl/server', () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
  getLocale: vi.fn(async () => mocks.locale),
}));
vi.mock('@/features/admin/context', () => ({
  adminPageContext: mocks.adminPageContext,
  adminWorkspacePageContext: mocks.adminWorkspacePageContext,
}));
vi.mock('@/features/admin/management', () => ({ managementRead: mocks.managementRead }));
vi.mock('@/features/teaching/teacher-summaries', () => ({ missingTeacherCourses: mocks.missingTeacherCourses }));

import AdminPage from '@/app/admin/page';

// The overview renders staff kit components, which read the next-intl client context.
function render(page: ReactNode) {
  const locale = mocks.locale as 'en' | 'vi';
  const messages = staffUiTestMessages(locale === 'vi' ? vi_ : en, locale);
  return renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages, timeZone: 'UTC' } as unknown as ComponentProps<typeof NextIntlClientProvider>, page));
}

function context(permissions: Permission[]) {
  return {
    workspace: 'admin' as const,
    actor: { userId: 'operator', roles: [] },
    scope: { kind: 'central' as const },
    options: [], branches: [], permissions,
    entries: { studio: null, grading: null, admin: '/admin' },
  };
}

describe('Administration entry point', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.locale = 'en';
    mocks.managementRead.mockResolvedValue([]);
    mocks.missingTeacherCourses.mockResolvedValue([]);
  });

  it('sends a course.publish publisher to enrollment-version migration instead of a dead end', async () => {
    mocks.adminWorkspacePageContext.mockResolvedValue(context(['course.publish']));

    await expect(AdminPage()).rejects.toThrow('redirect:/admin/enrollment-migration');
    expect(mocks.adminPageContext).not.toHaveBeenCalled();
    expect(mocks.managementRead).not.toHaveBeenCalled();
  });

  it('keeps the overview behind admin.access', async () => {
    mocks.adminWorkspacePageContext.mockResolvedValue(context(['admin.access', 'member.read']));
    mocks.adminPageContext.mockResolvedValue(context(['admin.access', 'member.read']));

    await AdminPage();

    expect(mocks.adminPageContext).toHaveBeenCalled();
    expect(mocks.managementRead).not.toHaveBeenCalled();
    expect(mocks.missingTeacherCourses).not.toHaveBeenCalled();
  });

  it('still refuses the overview when the strict context denies it', async () => {
    mocks.adminWorkspacePageContext.mockResolvedValue(context(['admin.access']));
    mocks.adminPageContext.mockImplementation(async () => {
      mocks.forbidden();
      throw new ApiError(403, 'FORBIDDEN', 'Permission denied');
    });

    await expect(AdminPage()).rejects.toThrow('forbidden:403');
    expect(mocks.managementRead).not.toHaveBeenCalled();
  });

  it('does not loop when a narrow operator has no other administrative destination', async () => {
    mocks.adminWorkspacePageContext.mockResolvedValue(context([]));
    mocks.adminPageContext.mockImplementation(async () => {
      mocks.forbidden();
      throw new ApiError(403, 'FORBIDDEN', 'Permission denied');
    });

    await expect(AdminPage()).rejects.toThrow('forbidden:403');
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it('reads pending invitations only with membership.manage and member.read', async () => {
    const authorized = context(['admin.access', 'member.read', 'membership.manage']);
    mocks.adminWorkspacePageContext.mockResolvedValue(authorized);
    mocks.adminPageContext.mockResolvedValue(authorized);
    mocks.managementRead.mockResolvedValue([{ id: 'invite-1', email: 'person@example.test', expiresAt: '2026-12-14T00:00:00Z', branchId: 'ans' }]);
    const html = render(await AdminPage());
    expect(mocks.managementRead).toHaveBeenCalledExactlyOnceWith(authorized, 'pendingInvitations');
    expect(html).toContain('href="/admin/users?invitationId=invite-1"');
    expect(html).toContain('person@example.test');
    expect(mocks.missingTeacherCourses).not.toHaveBeenCalled();
    for (const permission of ['member.read', 'membership.manage'] as const) {
      mocks.adminPageContext.mockResolvedValue(context(['admin.access', permission]));
      expect(render(await AdminPage())).not.toContain('person@example.test');
    }
    expect(mocks.managementRead).toHaveBeenCalledTimes(1);
  });

  it('passes the active scope and locale to the teacher read and isolates a failed invitation read', async () => {
    mocks.locale = 'vi';
    const authorized = context(['admin.access', 'branch.read', 'teaching.assignment.manage', 'member.read', 'membership.manage']);
    mocks.adminWorkspacePageContext.mockResolvedValue(authorized);
    mocks.adminPageContext.mockResolvedValue(authorized);
    mocks.managementRead.mockRejectedValue(new Error('database'));
    mocks.missingTeacherCourses.mockResolvedValue([{ branchId: 'ans', branchName: 'ANS', courseId: 'python', title: 'Python cơ bản', href: '/admin/branches/ans?tab=courses' }]);
    const html = render(await AdminPage());
    expect(mocks.missingTeacherCourses).toHaveBeenCalledExactlyOnceWith(authorized, 'vi');
    expect(html).toContain('Python cơ bản');
    expect(html).toContain('role="alert"');
    expect(html).not.toContain('Không có lời mời đang chờ.');
  });
});
