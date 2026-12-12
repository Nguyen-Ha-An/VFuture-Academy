import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  managementRead: vi.fn(),
  database: null as unknown,
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({ supabaseService: () => mocks.database }));
vi.mock('@/features/admin/management', () => ({ managementRead: mocks.managementRead }));
// Grants are listed per scope kind so central-only permissions can be tested in a school scope.
vi.mock('@/lib/permissions', () => ({
  can: (actor: { grants: Record<string, string[]> }, permission: string, scope: { kind: string }) =>
    (actor.grants[scope.kind] ?? []).includes(permission),
}));

import { adminDashboardSummary } from '@/features/admin/dashboard';

type Call = [string, ...unknown[]];
type Response = { data?: unknown; count?: number | null; error?: unknown };
type Handler = (table: string, calls: Call[]) => Response;

/** A chainable PostgREST stand-in: records every builder call and resolves through `handler`. */
function fakeDatabase(handler: Handler) {
  const log: { table: string; calls: Call[] }[] = [];
  return {
    log,
    async rpc(name: string, args: unknown) {
      const calls: Call[] = [['rpc', args]];
      log.push({ table: name, calls });
      return handler(name, calls);
    },
    from(table: string) {
      const calls: Call[] = [];
      log.push({ table, calls });
      const builder: object = new Proxy({}, {
        get(_target, prop: string) {
          if (prop === 'then') {
            return (resolve: (value: Response) => void, reject: (error: unknown) => void) =>
              Promise.resolve().then(() => handler(table, calls)).then(resolve, reject);
          }
          return (...args: unknown[]) => { calls.push([prop, ...args]); return builder; };
        },
      });
      return builder;
    },
  };
}

const ALL_CENTRAL = [
  'member.read', 'branch.read', 'learning.read', 'grading.read', 'audit.read',
  'content.review', 'content.read', 'membership.manage', 'report.global.read',
];
const ENTRIES = { studio: '/studio', grading: '/grading', admin: '/admin' };

function context(grants: { central?: string[]; branch?: string[] }, scope: { kind: 'central' } | { kind: 'branch'; branchId: string } = { kind: 'central' }) {
  return {
    workspace: 'admin',
    actor: { userId: '00000000-0000-4000-8000-000000000001', roles: [], grants },
    scope,
    options: [],
    branches: [],
    permissions: [...(grants[scope.kind] ?? [])],
    entries: ENTRIES,
  } as never;
}

function defaultHandler(overrides: Partial<Record<string, Handler>> = {}): Handler {
  return (table, calls) => {
    const override = overrides[table];
    if (override) return override(table, calls);
    if (table === 'teaching_analytics_daily' || table === 'cms_review_requests') return { data: [], error: null };
    return { count: 0, error: null };
  };
}

function request(type: string, id: string, status: string, day: number) {
  return { content_type: type, content_id: id, status, submitted_at: `2026-09-${String(day).padStart(2, '0')}T08:00:00.000Z` };
}

/** Answers both review reads: open-status candidates, then the history of those items. */
function reviewHandler(rows: ReturnType<typeof request>[]): Handler {
  return (_table, calls) => {
    const statusFilter = calls.find(([method, column]) => method === 'in' && column === 'status')?.[2] as string[] | undefined;
    if (statusFilter) return { data: rows.filter((row) => statusFilter.includes(row.status)), error: null };
    const type = eqValue(calls, 'content_type');
    const ids = calls.find(([method, column]) => method === 'in' && column === 'content_id')?.[2] as string[];
    return { data: rows.filter((row) => row.content_type === type && ids.includes(row.content_id)), error: null };
  };
}

function eqValue(calls: Call[], column: string) {
  return calls.find(([method, key]) => method === 'eq' && key === column)?.[2];
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.database = fakeDatabase(defaultHandler());
  mocks.managementRead.mockResolvedValue({ members: 40, schools: 3, enrollments: 90, pendingGrading: 7, recentActivity: [] });
});

describe('Dashboard API compatibility', () => {
  it('builds the review pipeline only for content.review in the central scope', async () => {
    const history = [
      ...Array.from({ length: 5 }, (_, index) => request('course', `p${index}`, 'pending', 1)),
      ...Array.from({ length: 2 }, (_, index) => request('resource', `c${index}`, 'changes_requested', 1)),
      request('project', 'a0', 'approved', 1),
    ];
    mocks.database = fakeDatabase(defaultHandler({ cms_review_requests: reviewHandler(history) }));
    const central = await adminDashboardSummary(context({ central: ALL_CENTRAL }));
    expect(central.pendingReview).toBe(5);
    expect(central.reviewPipeline).toEqual({ pending: 5, changesRequested: 2, approved: 1 });
    const database = fakeDatabase(defaultHandler());
    mocks.database = database;
    const branch = await adminDashboardSummary(context({ central: ['content.review'], branch: ['content.review'] }, { kind: 'branch', branchId: 'ans' }));
    expect(branch.reviewPipeline).toBeUndefined();
    expect(branch.pendingReview).toBeUndefined();
    expect(database.log.some((entry) => entry.table === 'cms_review_requests')).toBe(false);
  });

  it('marks the permitted dashboard-operation cards unavailable when the operation fails', async () => {
    mocks.managementRead.mockRejectedValue(new Error('Unable to complete administration request'));
    const data = await adminDashboardSummary(context({ central: ['admin.access', 'member.read', 'grading.read', 'audit.read'] }));

    expect(data.members).toBeUndefined();
    expect(data.unavailable).toEqual(expect.arrayContaining(['members', 'pendingGrading', 'recentActivity']));
    expect(data.unavailable).not.toContain('schools');
    expect(data.unavailable).not.toContain('enrollments');
  });

  it('counts each item once, by its latest review request', async () => {
    const history = [
      // Sent back, resubmitted, approved and published: the old decision no longer counts.
      request('course', 'published', 'changes_requested', 1),
      request('course', 'published', 'published', 3),
      // Sent back twice, still waiting on the author: counts once.
      request('resource', 'twice', 'changes_requested', 2),
      request('resource', 'twice', 'changes_requested', 4),
      // Sent back, then resubmitted: now in review.
      request('project', 'again', 'changes_requested', 2),
      request('project', 'again', 'pending', 5),
      // Same id, other type: a separate item.
      request('resource', 'published', 'approved', 6),
    ];
    mocks.database = fakeDatabase(defaultHandler({ cms_review_requests: reviewHandler(history) }));
    const data = await adminDashboardSummary(context({ central: ALL_CENTRAL }));
    expect(data.reviewPipeline).toEqual({ pending: 1, changesRequested: 1, approved: 1 });
    expect(data.pendingReview).toBe(1);
  });

  it('keeps the rest of the overview when one count fails', async () => {
    mocks.database = fakeDatabase(defaultHandler({
      bank_questions: () => ({ count: null, error: { message: 'boom' } }),
      cms_review_requests: () => ({ count: null, error: { message: 'boom' } }),
    }));
    const data = await adminDashboardSummary(context({ central: ALL_CENTRAL }));

    expect(data.members).toBe(40);
    expect(data.publishedContent).toBeUndefined();
    expect(data.unavailable).toEqual(expect.arrayContaining(['publishedContent', 'pendingReview', 'reviewPipeline']));
  });

});
