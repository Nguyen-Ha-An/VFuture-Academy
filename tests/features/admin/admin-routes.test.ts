import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/lib/api';

const mocks = vi.hoisted(() => ({
  getAdminContext: vi.fn(),
  legacyAdminContext: vi.fn(),
  assertSameOrigin: vi.fn(),
  assertRequestScope: vi.fn(),
  assertAdminPermission: vi.fn(),
  managementRead: vi.fn(),
  managementWrite: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/env', () => ({ env: { NEXT_PUBLIC_APP_URL: 'https://academy.example' } }));
vi.mock('@/features/admin/context', () => ({
  getAdminContext: mocks.getAdminContext,
  assertSameOrigin: mocks.assertSameOrigin,
  assertRequestScope: mocks.assertRequestScope,
  assertAdminPermission: mocks.assertAdminPermission,
}));
vi.mock('@/features/admin/legacy-context', () => ({ legacyAdminContext: mocks.legacyAdminContext }));
vi.mock('@/features/admin/management', () => ({
  managementRead: mocks.managementRead,
  managementWrite: mocks.managementWrite,
}));

import { POST as reissue } from '@/app/api/v1/admin/invitations/[invitationId]/reissue/route';
import { GET as listInvitations, POST as createInvitation } from '@/app/api/v1/admin/invitations/route';
import { GET as listBranches, POST as createBranch } from '@/app/api/v1/studio/branches/route';
import { PUT as updateBranch } from '@/app/api/v1/studio/branches/[branchId]/route';
import { GET as searchUsers } from '@/app/api/v1/studio/users/route';
import { PUT as assignBranch } from '@/app/api/v1/studio/users/[userId]/branch/route';
import { PUT as setRole } from '@/app/api/v1/studio/users/[userId]/roles/route';

const actor = { userId: 'admin-1', roles: [] };
const centralContext = { actor, scope: { kind: 'central' as const }, permissions: ['member.manage'], options: [], branches: [] };
const branchContext = { actor, scope: { kind: 'branch' as const, branchId: 'vinsmc' }, permissions: ['member.manage'], options: [], branches: [] };
const userId = '11111111-1111-4111-8111-111111111111';
const userRoute = { params: Promise.resolve({ userId }) };

describe('legacy administration routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAdminContext.mockResolvedValue(centralContext);
    mocks.legacyAdminContext.mockResolvedValue(centralContext);
    mocks.managementRead.mockImplementation(async (_context: unknown, operation: string) => {
      if (operation === 'branches') return [{ id: 'vinsmc', name: 'VinSMC', city: null }];
      if (operation === 'users') return { items: [], page: 1, pageSize: 20, hasMore: false };
      return { id: userId, assignments: [] };
    });
    mocks.managementWrite.mockResolvedValue({ id: userId, assignments: [] });
  });

  it('follows branch re-exports into the Admin handler and passes only its server context to management', async () => {
    await listBranches(new Request('http://localhost/api/v1/studio/branches'));
    await createBranch(new Request('http://localhost/api/v1/studio/branches', {
      method: 'POST', body: '{"id":"hcmc","name":"HCMC","city":null}',
    }));
    await updateBranch(new Request('http://localhost/api/v1/studio/branches/vinsmc', {
      method: 'PUT', body: '{"name":"New VinSMC"}',
    }), { params: Promise.resolve({ branchId: 'vinsmc' }) });

    expect(mocks.getAdminContext).toHaveBeenCalledTimes(3);
    expect(mocks.managementRead).toHaveBeenCalledWith(centralContext, 'branches');
    expect(mocks.managementWrite).toHaveBeenCalledWith(centralContext, 'branch.create', {
      branchId: 'hcmc', name: 'HCMC', city: null,
    });
    expect(mocks.managementWrite).toHaveBeenLastCalledWith(centralContext, 'branch.update', {
      branchId: 'vinsmc', name: 'New VinSMC',
    });
  });

  it('propagates a denied Admin context and never invokes a management service', async () => {
    mocks.getAdminContext.mockRejectedValueOnce(new ApiError(403, 'FORBIDDEN', 'Permission denied'));

    const response = await createBranch(new Request('http://localhost/api/v1/studio/branches', {
      method: 'POST', body: '{"id":"hcmc","name":"HCMC","city":null}',
    }));

    expect(response.status).toBe(403);
    expect(mocks.managementRead).not.toHaveBeenCalled();
    expect(mocks.managementWrite).not.toHaveBeenCalled();
  });

  it.each(['ACTOR_CHANGED', 'SCOPE_CHANGED'])('does not mutate a school when the rendered context is stale (%s)', async (code) => {
    mocks.assertRequestScope.mockImplementationOnce(() => { throw new ApiError(409, code, 'Reload'); });
    const request = new Request('http://localhost/api/v1/studio/branches?scope=central&actorId=admin-1', {
      method: 'POST', body: '{"id":"hcmc","name":"HCMC","city":null}',
    });
    const response = await createBranch(request);
    expect(response.status).toBe(409);
    expect(mocks.assertRequestScope).toHaveBeenCalledWith(centralContext, request);
    expect(mocks.managementWrite).not.toHaveBeenCalled();
  });

  it('keeps member lookup in its explicitly supplied legacy scope, accepts an empty query, and never accepts a client actor', async () => {
    mocks.legacyAdminContext.mockResolvedValueOnce(branchContext);

    const response = await searchUsers(new Request('http://localhost/api/v1/studio/users?branchId=vinsmc'));

    expect(response.status).toBe(200);
    expect(mocks.legacyAdminContext).toHaveBeenCalledWith('vinsmc');
    expect(mocks.managementRead).toHaveBeenCalledWith(branchContext, 'users', {
      query: '', page: 1, pageSize: 20,
    });
    expect(mocks.managementRead.mock.calls[0]?.[0]).toBe(branchContext);
  });

  it('rejects malformed legacy route input after authorization and before a management call', async () => {
    const malformedBody = await assignBranch(new Request(`http://localhost/api/v1/studio/users/${userId}/branch`, {
      method: 'PUT', body: '{"branchId":"vinsmc","actorId":"forged"}',
    }), userRoute);
    const malformedPath = await assignBranch(new Request('http://localhost/api/v1/studio/users/not-a-uuid/branch', {
      method: 'PUT', body: '{"branchId":"vinsmc"}',
    }), { params: Promise.resolve({ userId: 'not-a-uuid' }) });

    expect(malformedBody.status).toBe(400);
    expect(malformedPath.status).toBe(400);
    expect(mocks.managementWrite).not.toHaveBeenCalled();
  });

  it('uses the active Central context for a legacy transfer and does not write when that context is denied', async () => {
    await assignBranch(new Request(`http://localhost/api/v1/studio/users/${userId}/branch`, {
      method: 'PUT', body: '{"branchId":"vinsmc"}',
    }), userRoute);
    expect(mocks.managementWrite).toHaveBeenCalledWith(centralContext, 'user.transfer', { userId, branchId: 'vinsmc' });

    vi.clearAllMocks();
    mocks.getAdminContext.mockRejectedValueOnce(new ApiError(403, 'FORBIDDEN', 'Central scope required'));
    const response = await assignBranch(new Request(`http://localhost/api/v1/studio/users/${userId}/branch`, {
      method: 'PUT', body: '{"branchId":"vinsmc"}',
    }), userRoute);
    expect(response.status).toBe(403);
    expect(mocks.managementWrite).not.toHaveBeenCalled();
  });

  it('maps legacy grants only to built-in roles and preserves an existing legacy role id for revocation', async () => {
    await setRole(new Request(`http://localhost/api/v1/studio/users/${userId}/roles`, {
      method: 'PUT', body: '{"role":"instructor","branchId":"vinsmc","enabled":true}',
    }), userRoute);
    expect(mocks.legacyAdminContext).toHaveBeenCalledWith('vinsmc');
    expect(mocks.managementWrite).toHaveBeenCalledWith(centralContext, 'user.role', {
      userId, roleId: 'teacher', branchId: 'vinsmc', enabled: true,
    });

    mocks.managementRead.mockResolvedValueOnce({
      id: userId,
      assignments: [{ roleId: 'legacy_contributor_branch', scope: { kind: 'branch', branchId: 'vinsmc' } }],
    });
    await setRole(new Request(`http://localhost/api/v1/studio/users/${userId}/roles`, {
      method: 'PUT', body: '{"role":"contributor","branchId":"vinsmc","enabled":false}',
    }), userRoute);
    expect(mocks.managementWrite).toHaveBeenLastCalledWith(centralContext, 'user.role', {
      userId, roleId: 'legacy_contributor_branch', branchId: 'vinsmc', enabled: false,
    });
  });

  it('denies an unauthorized branch role scope before it can read or mutate a member', async () => {
    mocks.legacyAdminContext.mockRejectedValueOnce(new ApiError(403, 'FORBIDDEN', 'Permission denied'));

    const response = await setRole(new Request(`http://localhost/api/v1/studio/users/${userId}/roles`, {
      method: 'PUT', body: '{"role":"instructor","branchId":"unmanaged-school","enabled":true}',
    }), userRoute);

    expect(response.status).toBe(403);
    expect(mocks.managementRead).not.toHaveBeenCalled();
    expect(mocks.managementWrite).not.toHaveBeenCalled();
  });
});


describe('Scoped invitation actions', () => {
  const invitationId = '00000000-0000-4000-8000-000000000301';
  const params = Promise.resolve({ invitationId });
  const url = `http://localhost/api/v1/admin/invitations/${invitationId}/reissue?scope=branch%3Avinsmc`;
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAdminContext.mockResolvedValue(branchContext);
  });

  it('resolves the invitation by id inside the active scope', async () => {
    mocks.managementRead.mockResolvedValue([]);
    const request = new Request(`http://localhost/api/v1/admin/invitations?invitationId=${invitationId}`);
    const response = await listInvitations(request);
    expect(response.status).toBe(200);
    expect(mocks.assertRequestScope).toHaveBeenCalledWith(branchContext, request);
    expect(mocks.managementRead).toHaveBeenCalledExactlyOnceWith(branchContext, 'invitationById', { invitationId });
  });

  it('uses one write with only a server-generated token hash and the selected id', async () => {
    mocks.managementWrite.mockResolvedValue({ id: 'new-invitation' });
    const request = new Request(url, { method: 'POST', body: '{"roleId":"school_admin","email":"other@example.test"}' });
    const response = await reissue(request, { params });
    expect(response.status).toBe(201);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const { data } = await response.json();
    expect(data.inviteUrl).toMatch(/^https:\/\/academy\.example\/invite\/[a-zA-Z0-9_-]{43}$/);
    expect(data).not.toHaveProperty('tokenHash');
    expect(mocks.assertSameOrigin).toHaveBeenCalledWith(request);
    expect(mocks.assertRequestScope).toHaveBeenCalledWith(branchContext, request);
    expect(mocks.managementWrite).toHaveBeenCalledExactlyOnceWith(branchContext, 'invitation.reissue', {
      invitationId, tokenHash: createHash('sha256').update(data.inviteUrl.split('/').at(-1)).digest('hex'),
    });
  });

  it.each(['teacher', 'school_admin'])('submits the committed %s invitation and keeps the replacement on mail failure', async roleId => {
    const { env } = await import('@/lib/env');
    const previous = env.NEXT_PUBLIC_APP_URL;
    const send = vi.fn().mockResolvedValueOnce(new Response(null, { status: 202 })).mockRejectedValueOnce(new Error('timeout'));
    vi.stubGlobal('fetch', send);
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('ACADEMY_INVITATION_FUNCTION_HOST', 'fixture.azurewebsites.net');
    vi.stubEnv('ACADEMY_INVITATION_FUNCTION_KEY', 'test-key');
    try {
      Object.assign(env, { NEXT_PUBLIC_APP_URL: 'https://academy.vfuturelabs.org' });
      const input = { roleId, branchId: 'vinsmc', email: 'staff@example.test' };
      mocks.managementWrite.mockResolvedValue({ ...input, id: invitationId, expiresAt: '2030-01-01T00:00:00Z' });
      const request = new Request('http://localhost/api/v1/admin/invitations', {
        method: 'POST', headers: { 'content-type': 'application/json', cookie: 'locale=en' }, body: JSON.stringify(input),
      });
      const { data } = await (await createInvitation(request)).json();
      expect(data.emailSubmitted).toBe(true);
      expect(JSON.parse(send.mock.calls[0]![1].body)).toMatchObject({
        roleId, email: input.email, locale: 'en', token: data.inviteUrl.split('/').at(-1),
      });
      const replacement = await reissue(new Request(url, { method: 'POST', body: '{"email":"other@example.test"}' }), { params });
      const result = (await replacement.json()).data;
      expect(result.emailSubmitted).toBe(false);
      expect(result.inviteUrl).not.toBe(data.inviteUrl);
      expect(JSON.parse(send.mock.calls[1]![1].body)).toMatchObject({ email: input.email, locale: 'vi' });
      expect(mocks.managementWrite).toHaveBeenCalledTimes(2);
    } finally {
      Object.assign(env, { NEXT_PUBLIC_APP_URL: previous });
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it('does not issue links after a change in scope or a cross-origin request', async () => {
    mocks.assertRequestScope.mockImplementationOnce(() => { throw new ApiError(409, 'SCOPE_CHANGED', 'Reload'); });
    expect((await reissue(new Request(url, { method: 'POST' }), { params })).status).toBe(409);
    expect((await reissue(new Request(url, { method: 'POST', headers: { origin: 'https://other.example' } }), { params })).status).toBe(403);
    expect(mocks.managementWrite).not.toHaveBeenCalled();
  });
});
