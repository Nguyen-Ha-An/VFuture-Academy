// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { staffFetch } from '@/features/workspace/staff-fetch';
import { withHandler } from '@/lib/api';

const current = vi.hoisted(() => ({
  actor: { userId: 'teacher' }, scope: { kind: 'branch', branchId: 'east' }, saved: 'branch:east',
}));
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: current.saved }) }) }));
vi.mock('@/features/admin/context', () => ({ getAdminWorkspaceContext: async () => current }));
vi.mock('@/features/workspace/context', () => ({
  getStudioContext: async () => current, getGradingContext: async () => current,
}));
afterEach(() => {
  vi.unstubAllGlobals();
  current.saved = 'branch:east';
  document.body.replaceChildren();
});

function renderShell() {
  document.body.innerHTML = '<div data-staff-actor="teacher" data-saved-scope="branch:east"><main data-workspace="grading" data-staff-scope="branch:east"></main></div>';
}
it('pins same-origin staff calls but never signs external uploads or unrelated routes', async () => {
  const send = vi.fn<typeof fetch>().mockResolvedValue(new Response());
  vi.stubGlobal('fetch', send);
  renderShell();
  await staffFetch('/api/v1/studio/submissions/one/grade', { method: 'POST', headers: { 'if-match': 'old' } });
  const headers = new Headers(send.mock.calls[0][1]?.headers);
  expect(headers.get('if-match')).toBe('old');
  expect(headers.get('x-vfuture-staff-actor')).toBe('teacher');
  expect(headers.get('x-vfuture-staff-scope')).toBe('branch:east');
  expect(headers.get('x-vfuture-expected-saved-scope')).toBe('branch:east');
  await staffFetch('https://uploads.example.org/api/v1/uploads/token', { method: 'PUT' });
  await staffFetch('/api/v1/learning/courses');
  expect(send.mock.calls[1][1]?.headers).toBeUndefined();
  expect(send.mock.calls[2][1]?.headers).toBeUndefined();
});

it.each([
  ['other', 'branch:east', 'branch:east', 'ACTOR_CHANGED'],
  ['teacher', 'branch:west', 'branch:east', 'SCOPE_CHANGED'],
  ['teacher', 'branch:east', 'central', 'SCOPE_CHANGED'],
])('rejects a stale staff session before running the mutation (%s, %s, %s)', async (actor, scope, saved, error) => {
  current.saved = saved;
  const write = vi.fn(() => ({ saved: true }));
  const result = await withHandler(write)(new Request('https://example.test/api/v1/studio/submissions/one/grade', {
    method: 'POST', headers: {
      'x-vfuture-staff-workspace': 'grading', 'x-vfuture-staff-actor': actor,
      'x-vfuture-staff-scope': scope, 'x-vfuture-expected-saved-scope': 'branch:east',
    },
  }));
  expect(write).not.toHaveBeenCalled();
  expect(result.status).toBe(409);
  expect((await result.json()).error.code).toBe(error);
});
