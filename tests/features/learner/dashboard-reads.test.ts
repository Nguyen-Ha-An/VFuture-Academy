import { describe, expect, it, vi } from 'vitest';
import { successful, SupabaseStub } from './test-kit';
import { listMyCourses } from '@/features/catalog/service';
import { readLearnerHome, recentCertificate } from '@/features/learner/summary';
import { buildDashboardData } from '@/features/workspace-ui/learner/dashboard.server';

const mocks = vi.hoisted(() => ({ service: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({ supabaseService: mocks.service }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/features/workspace-ui/learner/LearnerDashboardView', () => ({}));
vi.mock('@/features/workspace-ui/ui/TraceRail', () => ({}));

const actor = { userId: 'learner', roles: [] };
const now = new Date('2026-12-10T00:00:00Z');

function fixture(count: number, failGrades = false) {
  const ids = Array.from({ length: count }, (_, i) => String(i + 1));
  const database = new SupabaseStub({
    profiles: [successful({ display_name: 'Avery' })],
    enrollments: [successful(ids.map(id => ({ course_id: 'c' + id, course_version_id: 'v' + id,
      enrolled_at: '2026-12-05T00:00:00Z', status: 'active' })))],
    courses: [successful(ids.map(id => ({ id: 'c' + id, status: 'published' })))],
    course_version_outline: [successful(ids.map(id => ({
      course_id: 'c' + id, version_id: 'v' + id, default_language: 'en', meta: { title: 'Course ' + id },
      outline: { modules: [{ id: 'one', items: [
        { id: 'intro', type: 'lesson', title: 'Welcome', estimatedMinutes: 6 },
        { id: 'exam', type: 'exam', title: 'Exam' },
        { id: 'project', type: 'assignment', title: 'Project' },
      ] }] },
    })))],
    lesson_progress: [successful([{ course_version_id: 'v1', item_id: 'intro', status: 'completed' }])],
    exam_grades: [failGrades ? { data: null, error: new Error('Unavailable') }
      : successful([{ course_version_id: 'v1', item_id: 'exam', passed: true }])],
    assignment_submissions: [successful([
      { course_version_id: 'v1', item_id: 'project', status: 'approved', grades: { released: false, decision: 'approved' } },
      { course_version_id: 'v2', item_id: 'project', status: 'approved', grades: [{ released: true, decision: 'approved' }] },
      { course_version_id: 'v3', item_id: 'intro', block_id: 'embedded', status: 'approved', grades: { released: true, decision: 'approved' } },
    ])],
    activity_state: [successful([{ course_version_id: 'v4', item_id: 'intro', updated_at: now.toISOString() }])],
  });
  mocks.service.mockReturnValue(database);
  return database;
}

describe('Today dashboard read budget', () => {
  it('uses the same eight reads for one or four courses, including a resume target outside the first three', async () => {
    for (const count of [1, 4]) {
      const db = fixture(count);
      const catalog = await listMyCourses(actor, 'en');
      const summary = await readLearnerHome(actor, 'en', db, now, undefined, catalog);
      const data = await buildDashboardData({ actor, locale: 'en', name: 'Avery', catalog, summary, now });
      expect(db.queries).toHaveLength(8);
      expect(data.courses.map(course => course.progress?.completed)).toEqual(count === 1 ? [2] : [2, 1, 0]);
      if (count === 4) {
        expect(data.resume).toMatchObject({ courseTitle: 'Course 4', title: 'Welcome', position: 'M1 · L1.1',
          minutes: 6, progress: { completed: 0, total: 3 } });
      }
      for (const table of ['assignment_submissions', 'exam_grades', 'lesson_progress']) {
        expect(db.queriesFor(table)[0].operations).toContainEqual(['eq', 'user_id', actor.userId]);
      }
    }
  });

  it('preserves the full course loader output without the 36 additional overview reads', async () => {
    const db = fixture(4);
    const catalog = await listMyCourses(actor, 'en');
    const summary = await readLearnerHome(actor, 'en', db, now, undefined, catalog);
    const inputs = { actor, locale: 'en' as const, name: 'Avery', catalog, now };
    const optimized = await buildDashboardData({ ...inputs, summary });
    expect(db.queries).toHaveLength(8);
    // The fourth course owns the resume target and loads first in the fallback.
    const order = [catalog[3], ...catalog.slice(0, 3)];
    const fallback = new SupabaseStub({
      courses: order.map(c => successful({ id: c.id, status: 'published' })),
      enrollments: order.map(c => successful({ course_version_id: c.versionId, status: 'active', enrolled_at: c.enrollment.enrolledAt })),
      course_version_outline: order.map(c => successful({ course_id: c.id, version_id: c.versionId, outline: c.outline, default_language: 'en' })),
      lesson_progress: order.map(c => successful(c.id === 'c1' ? [{ item_id: 'intro', status: 'completed' }] : [])),
      exam_grades: order.map(c => successful(c.id === 'c1' ? [{ item_id: 'exam', passed: true, percent: 80 }] : [])),
      assignment_submissions: order.map(c => successful(c.id === 'c2'
        ? [{ item_id: 'project', status: 'approved', grades: { released: true, decision: 'approved' } }] : [])),
    });
    mocks.service.mockReturnValue(fallback);
    const original = await buildDashboardData({ ...inputs, summary: { ...summary, progressByVersion: undefined } });
    expect(fallback.queries).toHaveLength(36);
    expect(optimized).toEqual(original);
  });

  it('limits the recent certificate slot to the owner and one record in the preceding week', async () => {
    const db = new SupabaseStub({ certificates: [successful({ course_id: 'course', course_version_id: 'pin' })],
      course_version_outline: [successful({ meta: { title: 'Pinned title' } })] });
    mocks.service.mockReturnValue(db);
    expect(await recentCertificate(actor, 'en', now)).toEqual({ id: 'course', title: 'Pinned title' });
    expect(db.queriesFor('certificates')[0].operations).toEqual(expect.arrayContaining([
      ['select', 'course_id,course_version_id'], ['eq', 'user_id', actor.userId],
      ['gte', 'issued_at', '2026-12-03T00:00:00.000Z'], ['lte', 'issued_at', now.toISOString()],
      ['order', 'issued_at', { ascending: false }], ['limit', 1],
    ]));
  });

  it('does not invent zero progress on a failed shared grade read', async () => {
    const db = fixture(1, true);
    const catalog = await listMyCourses(actor, 'en');
    const summary = await readLearnerHome(actor, 'en', db, now, undefined, catalog);
    expect(summary.progressByVersion).toBeUndefined();
  });

  it('retains completion records after the first 500 rows and caps version lists', async () => {
    fixture(33);
    const catalog = await listMyCourses(actor, 'en');
    const facts = new SupabaseStub({ lesson_progress: [
      successful(Array.from({ length: 500 }, (_, i) => ({ course_version_id: 'v1', item_id: 'other-' + i }))),
      successful([{ course_version_id: 'v2', item_id: 'intro', status: 'completed' }]),
      successful([{ course_version_id: 'v33', item_id: 'intro', status: 'completed' }]),
    ] });
    const summary = await readLearnerHome(actor, 'en', facts, now, undefined, catalog);
    expect(summary.progressByVersion?.get('v2')?.completedItems).toBe(1);
    expect(summary.progressByVersion?.get('v33')?.completedItems).toBe(1);
    expect(facts.queriesFor('lesson_progress')[1].operations).toContainEqual(['range', 500, 999]);
    expect(facts.queriesFor('lesson_progress')[2].operations).toContainEqual(['in', 'course_version_id', ['v33']]);
  });
});
