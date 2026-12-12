import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ context: vi.fn(), rpc: vi.fn(), titles: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({ supabaseService: () => ({ rpc: mocks.rpc }) }));
vi.mock('@/features/workspace/context', async (original) => ({
  ...(await original<typeof import('@/features/workspace/context')>()),
  getGradingContext: mocks.context,
}));
vi.mock('@/features/grading/titles', async (original) => ({
  ...(await original<typeof import('@/features/grading/titles')>()),
  versionTitles: mocks.titles,
}));

import { GET } from '@/app/api/v1/grading/queue/route';
import { gradingQueue, gradingQueueCursorAfter, parseGradingQueueFilter } from '@/features/grading/queue';
import type { Actor } from '@/lib/permissions';

const actor: Actor = { userId: 'grader', roles: [
  { role: 'instructor', branchId: 'ans' },
  { role: 'instructor', branchId: 'vinsmc' },
] };
const scope = { kind: 'branch', branchId: 'ans' };
const version = '11000000-0000-4000-8000-000000000001';
const id = '11000000-0000-4000-8000-000000000002';
const at = '2026-10-31T15:55:50.123456+00:00';
const option = {
  kind: 'exam', branch_id: 'ans', branch_name: 'School A', course_id: 'physics',
  course_version_id: version, version: 1, item_id: 'final', assessment_id: 'final',
};
const data = {
  total: 2,
  summary: { pending: 2, completed: 1, assignments: 0, exams: 2 },
  options: [option], hasPrevious: false, previous: null, hasMore: true,
  items: [{
    ...option, id, submitted_at: at, status: 'pending_manual', learner_name: 'An',
    attempt_no: 2, late: false, grading_snapshot: 'sensitive',
  }],
};
const get = (query: string) => GET(new Request('https://academy.example/api/v1/grading/queue?' + query));

describe('unified grading queue', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.context.mockResolvedValue({ scope, actor });
    mocks.rpc.mockResolvedValue({ data, error: null });
    mocks.titles.mockResolvedValue(new Map([[version, {
      courseTitle: { en: 'Physics', vi: 'Vật lý' },
      items: new Map([['final', { vi: 'Cuối kỳ', en: 'Final' }]]),
    }]]));
  });

  it('pins the active school, localizes an authorized page and keeps keyset precision', async () => {
    const response = await get('actorId=grader&scope=branch:ans&locale=vi&courseId=physics&limit=1&kind=exam');
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    const body = await response.json();
    expect(body.data.items[0]).toMatchObject({
      kind: 'exam', branchName: 'School A', learnerName: 'An', courseTitle: 'Vật lý',
      itemTitle: 'Cuối kỳ', status: 'pending_manual', submittedAt: at,
    });
    expect(JSON.stringify(body)).not.toContain('sensitive');
    expect(body.data.previousCursor).toBeNull();
    expect(mocks.rpc).toHaveBeenCalledWith('grading_queue', expect.objectContaining({
      p_actor_id: actor.userId, p_branch_id: 'ans', p_course_id: 'physics', p_limit: 1,
      p_status: 'pending', p_kind: 'exam', p_after_at: null, p_all_school_options: false,
    }));
    expect(body.data.nextCursor).toBe(gradingQueueCursorAfter(at, 'exam', id));
    mocks.rpc.mockResolvedValueOnce({ data: { ...data, hasMore: false, hasPrevious: true }, error: null });
    const second = await gradingQueue(actor, { cursor: body.data.nextCursor, branchId: 'ans' });
    expect(second.previousCursor).toBe('');
    expect(second.nextCursor).toBeNull();
    expect(mocks.rpc).toHaveBeenLastCalledWith('grading_queue', expect.objectContaining({
      p_after_at: at, p_after_id: id, p_after_kind: 'exam',
    }));
  });

  it('keeps other authorized schools in the Central filter menu while narrowing results', async () => {
    const central: Actor = {
      ...actor,
      authorization: {
        source: 'database', accountStatus: 'active', memberships: [],
        assignments: [{ roleDefinitionId: 'central_admin', scope: { kind: 'central' }, permissions: ['submission.grade'] }],
      },
    };
    mocks.context.mockResolvedValue({ actor: central, scope: { kind: 'central' } });
    expect((await get('branchId=ans')).status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith('grading_queue', expect.objectContaining({
      p_branch_id: 'ans', p_all_school_options: true,
    }));
  });

  it('normalizes old links and disambiguates embedded assignment blocks', () => {
    expect(parseGradingQueueFilter(new URLSearchParams('tab=exams&exam=' + version + ':final'))).toEqual({
      kind: 'exam', courseVersionId: version, itemId: 'final', assessmentId: 'final',
    });
    expect(parseGradingQueueFilter(new URLSearchParams('tab=assignments&assignmentId=report&itemId=lesson&status=completed'))).toEqual({
      kind: 'assignment', itemId: 'lesson', assessmentId: 'report', status: 'completed',
    });
  });

  it.each([
    ['branchId=vinsmc', 403], ['scope=branch:vinsmc', 409], ['actorId=other', 409],
    ['kind=assignment&tab=exams', 400], ['cursor=broken', 400], ['courseVersionId=oops', 400],
    ['branchId=ans&branchId=vinsmc', 400], ['status=invalid', 400], ['limit=51', 400],
  ])('rejects invalid and stale requests before reading data (%s)', async (query, status) => {
    expect((await get(query)).status).toBe(status);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('denies a caller without grading permission, including direct server reads', async () => {
    const reader: Actor = { userId: 'reader', roles: [] };
    mocks.context.mockResolvedValue({ actor: reader, scope });
    expect((await get('')).status).toBe(403);
    await expect(gradingQueue(reader)).rejects.toMatchObject({ status: 403 });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('never treats an invalid database result as an empty workload or exposes database details', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: {}, error: null });
    expect((await get('')).status).toBe(503);
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'private details' } });
    const denied = await get('');
    expect(denied.status).toBe(403);
    expect(await denied.text()).not.toContain('private details');
    expect(mocks.titles).not.toHaveBeenCalled();
  });
});
