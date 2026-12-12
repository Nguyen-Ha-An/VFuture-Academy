import { beforeEach, expect, it, vi } from 'vitest';
import type { AdminContext } from '@/features/admin/context';
import type { Actor } from '@/lib/authorization';

vi.mock("server-only", () => ({}));
const rpc = vi.hoisted(() => vi.fn());
const requirePermission = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/server', () => ({ supabaseService: () => ({ rpc }) }));
vi.mock('@/lib/permissions', async () => ({ ...await import('@/lib/authorization'), requirePermission }));
import { GET } from '@/app/api/v1/teaching/teacher-summaries/route';
import { missingTeacherCourses } from '@/features/teaching/teacher-summaries';

const actor: Actor = {
  userId: 'actor',
  roles: [],
  authorization: {
    source: 'database', accountStatus: 'active',
    memberships: ['a', 'b', 'c'].map(branchId => ({ branchId, status: 'active' })),
    assignments: ['a', 'b', 'c'].map(branchId => ({
      scope: { kind: 'branch', branchId }, roleDefinitionId: 'test',
      permissions: branchId === 'c' ? ['admin.access', 'branch.read'] : ['admin.access', 'branch.read', 'teaching.assignment.manage'],
    })),
  },
};
const item = { branchId: 'a', branchName: 'School A', courseId: 'coding', title: 'Coding', revision: 2, teachers: [] };
const request = (query: string) => GET(new Request('https://academy.test/api/v1/teaching/teacher-summaries?' + query));
beforeEach(() => {
  vi.resetAllMocks();
  requirePermission.mockResolvedValue(actor);
  rpc.mockResolvedValue({ data: { courses: [item], hasMore: false }, error: null });
});

it('reads the exact page and optional target with one authorized school query', async () => {
  const response = await request('branchId=a&locale=en&page=2&pageSize=15&courseId=coding');
  expect(response.status).toBe(200);
  expect(requirePermission).toHaveBeenCalledWith('teaching.assignment.manage', { branchId: 'a' });
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith('teaching_teacher_summaries', {
    p_actor_id: 'actor', p_branch_ids: ['a'], p_locale: 'en', p_page: 2, p_page_size: 15, p_course_id: 'coding', p_missing_only: false,
  });
  expect(await response.json()).toEqual({ data: { courses: [item], hasMore: false } });
});

it('rejects malformed, mixed and unauthorized scopes and fails closed on a mismatched result', async () => {
  for (const query of ['branchId=a&branchId=b', 'branchId=a&page=0', 'branchId=a&pageSize=51', 'branchId=a&courseId=../b', 'branchId=a&missingOnly=true']) {
    expect((await request(query)).status).toBe(400);
  }
  expect((await request('branchId=c')).status).toBe(403);
  expect(rpc).not.toHaveBeenCalled();
  expect((await request('branchId=b')).status).toBe(503);
  rpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'revoked' } });
  expect((await request('branchId=a')).status).toBe(403);
});

it('limits Admin home to five direct actions and intersects its current scope with managed schools', async () => {
  const context = { actor, scope: { kind: 'central' }, branches: ['a', 'b', 'c'].map(id => ({ id })) } as AdminContext;
  expect(await missingTeacherCourses(context, 'vi')).toEqual([{
    branchId: 'a', branchName: 'School A', courseId: 'coding', title: 'Coding', href: '/admin/branches/a?tab=courses&courseId=coding',
  }]);
  expect(rpc).toHaveBeenCalledWith('teaching_teacher_summaries', expect.objectContaining({
    p_branch_ids: ['a', 'b'], p_missing_only: true, p_page_size: 5, p_locale: 'vi',
  }));
  await missingTeacherCourses({ ...context, scope: { kind: 'branch', branchId: 'a' } }, 'en');
  expect(rpc).toHaveBeenLastCalledWith('teaching_teacher_summaries', expect.objectContaining({ p_branch_ids: ['a'] }));
  expect(await missingTeacherCourses({ ...context, scope: { kind: 'branch', branchId: 'c' } }, 'en')).toEqual([]);
  expect(rpc).toHaveBeenCalledTimes(2);
});
