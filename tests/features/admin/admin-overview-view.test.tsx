// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import vi_ from '@/messages/vi.json';
import { staffUiTestMessages } from '@/messages/staff-ui';
import { AdminOverviewView, type AdminOverviewViewProps } from '@/features/admin/ui/AdminOverviewView';

afterEach(cleanup);

const FULL: AdminOverviewViewProps = {
  eyebrow: 'Central',
  title: 'Overview',
  invitations: Array.from({ length: 6 }, (_, index) => ({ id: String(index), email: `person-${index}@example.test`, expiresAt: '2026-12-20T00:00:00Z', branchName: 'ANS' })),
  courses: Array.from({ length: 6 }, (_, index) => ({ branchId: 'ans', branchName: 'ANS', courseId: String(index), title: `Python ${index}`, href: `/admin/branches/ans?tab=courses&courseId=${index}` })),
};

function renderView(props: AdminOverviewViewProps, locale: 'en' | 'vi' = 'en') {
  const messages = staffUiTestMessages(locale === 'vi' ? vi_ : en, locale);
  return render(<NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC" now={new Date('2026-09-25T00:00:00.000Z')}>
    <AdminOverviewView {...props} />
  </NextIntlClientProvider>);
}

describe('AdminOverviewView', () => {
  it('lists at most five actionable records in each queue without summary widgets', () => {
    const { container } = renderView(FULL);
    const invites = within(screen.getByRole('region', { name: 'Pending invitations' }));
    expect(invites.getAllByRole('link')).toHaveLength(5);
    expect(invites.getByRole('link', { name: /person-0/ })).toHaveAttribute('href', '/admin/users?invitationId=0');
    const courses = within(screen.getByRole('region', { name: 'Courses without a teacher' }));
    expect(courses.getAllByRole('link')).toHaveLength(5);
    expect(courses.getByRole('link', { name: /Python 0/ })).toHaveAttribute('href', '/admin/branches/ans?tab=courses&courseId=0');
    expect(container.querySelector('[data-slot="stat-grid"], [data-slot="activity-feed"], [data-slot="chart-card"]')).toBeNull();
  });

  it('distinguishes a failed read, an empty list, and no permission', () => {
    renderView({ ...FULL, invitations: [], courses: null }, 'vi');
    expect(screen.getByText('Không có lời mời đang chờ.')).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('Không tải được danh sách');
    cleanup();
    renderView({ title: 'Overview', eyebrow: 'Central' });
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(screen.getByText('There are no tasks to show in this scope.')).toBeVisible();
  });
});
