import { createHash } from 'node:crypto';
import { beforeEach, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/v1/admin/invitations/accept/route';

const mocks = vi.hoisted(() => ({ session: vi.fn(), rpc: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/permissions', () => ({ getActor: async () => ({ userId: 'actor' }) }));
vi.mock('@/lib/identity/provider', () => ({ academyBackend: () => 'azure' }));
vi.mock('@/lib/identity/server', () => ({ getAzureSession: mocks.session }));
vi.mock('@/lib/supabase/server', () => ({ supabaseService: () => ({ rpc: mocks.rpc }) }));
vi.mock('@/features/admin/context', () => ({ assertSameOrigin: vi.fn() }));
const token = 'a'.repeat(43);
const accept = (extra = {}) => POST(new Request('https://academy.example/api/v1/admin/invitations/accept', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, ...extra }),
}));
beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.mockResolvedValue({ user: { id: 'actor' }, verifiedGoogleEmail: 'verified@example.test' });
  mocks.rpc.mockResolvedValue({ data: { accepted: true, branchId: 'ans', roleId: 'teacher' }, error: null });
});
it('uses only the authenticated session and hashed token, returning the newly granted role', async () => {
  expect((await accept({ email: 'other@example.test' })).status).toBe(400);
  const response = await accept();
  expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('admin_accept_verified_invitation', {
    p_user_id: 'actor', p_google_email: 'verified@example.test', p_token_hash: createHash('sha256').update(token).digest('hex'),
  });
  expect((await response.json()).data.roleId).toBe('teacher');
});
it('rejects oversized or malformed submissions before any session or mutation work', async () => {
  expect((await accept({ token: 'a'.repeat(2048) })).status).toBe(413);
  expect((await accept({ token: 'a'.repeat(42) })).status).toBe(400);
  expect(mocks.session).not.toHaveBeenCalled();
  expect(mocks.rpc).not.toHaveBeenCalled();
});
it('never promotes profile email to verified Google evidence', async () => {
  mocks.session.mockResolvedValue({ user: { id: 'actor', email: 'profile@example.test' } });
  await accept();
  expect(mocks.rpc.mock.calls[0]![1].p_google_email).toBeNull();
});
it('requires a live session before calling the database', async () => {
  mocks.session.mockResolvedValue(null);
  expect((await accept()).status).toBe(401);
  expect(mocks.rpc).not.toHaveBeenCalled();
});
it('rejects a session change before applying verified claims', async () => {
  mocks.session.mockResolvedValue({ user: { id: 'other' }, verifiedGoogleEmail: 'verified@example.test' });
  expect((await accept()).status).toBe(401);
  expect(mocks.rpc).not.toHaveBeenCalled();
});
