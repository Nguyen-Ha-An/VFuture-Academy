// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { InvitationAcceptance } from '@/features/admin/components/InvitationAcceptance';

const messages = { common: { openGrading: 'Open Teaching' }, memberAdmin: { inviteDenied: 'Wrong account', switchInviteAccount: 'Switch account', inviteUnavailable: 'Expired or already used', acceptInvitation: 'Accept invitation', acceptInviteDescription: 'Accept this invitation to join your school.', acceptingInvitation: 'Accepting…', invitationAccepted: 'Invitation accepted.', continueToApp: 'Go to learning', continueToAdmin: 'Go to Admin', inviteAcceptError: 'This invitation could not be accepted. Try again.', retry: 'Retry' } };
const token = 'a'.repeat(43);
function Provider({ children }: { children: React.ReactNode }) { return <NextIntlClientProvider locale="en" messages={messages}>{children}</NextIntlClientProvider>; }
function data(value: unknown, status = 200) { return new Response(JSON.stringify({ data: value }), { status, headers: { 'Content-Type': 'application/json' } }); }
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('InvitationAcceptance', () => {
  it('does not accept an invitation until the visitor explicitly confirms', async () => {
    const fetchMock = vi.fn(async () => data({ accepted: true, branchId: 'ans' }));
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    render(<Provider><InvitationAcceptance token={token} destination="/admin" canAccessAdmin /></Provider>);
    expect(fetchMock).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Accept invitation' }));
    expect(await screen.findByRole('link', { name: 'Go to Admin' })).toHaveAttribute('href', '/admin');
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/admin/invitations/accept', expect.objectContaining({ method: 'POST', body: JSON.stringify({ token }) }));
  });

  it.each([['teacher', '/grading'], ['school_admin', '/admin']])('opens the newly granted %s workspace', async (roleId, path) => {
    vi.stubGlobal('fetch', vi.fn(async () => data({ accepted: true, branchId: 'ans', roleId })));
    render(<Provider><InvitationAcceptance token={token} destination="/app" canAccessAdmin={false} /></Provider>);
    await userEvent.click(screen.getByRole('button'));
    expect(await screen.findByRole('link')).toHaveAttribute('href', path);
  });

  it.each([403, 404])('offers a recovery path after HTTP %s without resubmitting', async status => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status })));
    render(<Provider><InvitationAcceptance token={token} destination="/app" canAccessAdmin={false} /></Provider>);
    await userEvent.click(screen.getByRole('button'));
    expect(await screen.findByRole('alert')).toHaveTextContent(status === 403 ? 'Wrong account' : 'Expired or already used');
    expect(screen.getByRole('link')).toHaveAttribute('href', status === 403 ? '/login?next=%2Finvite%2F' + token : '/app');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('returns an expired session to login without automatically submitting the invitation', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 401 }));
    vi.stubGlobal('fetch', fetchMock);
    render(<Provider><InvitationAcceptance token={token} destination="/app" canAccessAdmin={false} /></Provider>);
    await userEvent.click(screen.getByRole('button', { name: 'Accept invitation' }));
    const link = await screen.findByRole('link', { name: 'Sign in' });
    expect(link).toHaveAttribute('href', '/login?next=%2Finvite%2F' + token);
    expect(link).toHaveFocus();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('shows a retryable failure without exposing invitation details', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'expired' } }), { status: 410, headers: { 'Content-Type': 'application/json' } }))
      .mockResolvedValueOnce(data({ accepted: true, branchId: 'ans' }));
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    render(<Provider><InvitationAcceptance token={token} destination="/app" canAccessAdmin={false} /></Provider>);
    await user.click(screen.getByRole('button', { name: 'Accept invitation' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This invitation could not be accepted. Try again.');
    expect(screen.queryByText(/@/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('link', { name: 'Go to learning' })).toHaveAttribute('href', '/app');
  });
});
