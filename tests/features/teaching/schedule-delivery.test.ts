import { describe, expect, it, vi } from 'vitest';
import { SupabaseStub, successful } from '../learner/test-kit';
import type { Actor } from '@/lib/permissions';
import { ScheduleSchema } from '@/features/teaching/contracts';
import { putSchedule } from '@/features/teaching/service';
import { deadlineToUtc } from '@/features/instructor-grading/schedule-time';
import { createCourseworkReadService } from '@/features/coursework/service';
import { calendarMonth, ictDay } from '@/features/workspace-ui/learner/calendar-model';
import { canvasDate } from '@/features/workspace-ui/learner/canvas-copy';

const fixture = vi.hoisted(() => ({ database: null as SupabaseStub | null, authorize: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({ supabaseService: () => fixture.database }));
vi.mock('@/features/teaching/assignments', () => ({ assertCourseTeaching: fixture.authorize }));

const version = '11111111-1111-4111-8111-111111111111';
const teacher: Actor = { userId: 'teacher', roles: [] };
const learner: Actor = { userId: 'learner', roles: [], authorization: {
  source: 'database', accountStatus: 'active', assignments: [], memberships: [{ branchId: 'school', status: 'active' }],
} };
const enrollment = { branch_id: 'school', branch_scope_known: true, course_id: 'course', course_version_id: version, status: 'active' };
const outline = { version_id: version, course_id: 'course', meta: { title: 'Course' }, outline: {
  modules: [{ items: [{ id: 'project', type: 'assignment', title: 'Project' }, { id: 'lesson', type: 'lesson', title: 'Lesson' }] }],
} };
const items = [
  { item_id: 'project', kind: 'assignment', grading: { assignments: { project: {} } } },
  { item_id: 'lesson', kind: 'lesson', grading: { assignments: { first: {}, second: {} } } },
];
function writeDatabase(existing: unknown[], write = successful({})) {
  const db = new SupabaseStub({
    courses: [successful([{ id: 'course', status: 'archived' }])], enrollments: [successful([enrollment])],
    course_versions: [successful([{ id: version, course_id: 'course', version: 1 }])],
    course_version_outline: [successful([outline])], course_version_items: [successful(items)],
    assignment_schedules: [successful(existing), write],
  });
  fixture.database = db;
  return db;
}
const input = ScheduleSchema.parse({
  branchId: 'school', courseVersionId: version, itemId: 'lesson', blockId: 'first', dueAt: deadlineToUtc('2027-01-01T00:30'),
});

describe('Teaching deadlines in learner coursework', () => {
  it.each([['lesson', 'first'], ['project', null]] as const)('delivers a saved %s deadline to the correct task and Vietnam calendar month', async (itemId, blockId) => {
    const write = writeDatabase([]);
    await putSchedule(teacher, { ...input, itemId, blockId });
    expect(fixture.authorize).toHaveBeenCalledWith(teacher, 'teaching.schedule.manage', 'course', 'school');
    const row = write.queriesFor('assignment_schedules')[1].operations.find(([op]) => op === 'insert')?.[1];
    const utc = '2026-12-31T17:30:00.000Z';
    expect(row).toMatchObject({ branch_id: 'school', course_version_id: version, item_id: itemId, block_id: blockId, due_at: utc });
    // Replay the actual write payload into the learner queries for both months.
    const repeat = (data: unknown) => Array.from({ length: 3 }, () => successful(data));
    const read = new SupabaseStub({
      enrollments: repeat([enrollment]), course_version_outline: repeat([outline]), course_version_items: repeat(items.map(item => ({ version_id: version, ...item }))),
      assignment_schedules: repeat([row]),
    });
    const service = createCourseworkReadService(read);
    const tasks = await service.tasks(learner);
    const range = (key: string) => { const { start, end } = calendarMonth(key); return { start, end }; };
    const calendar = await service.calendar(learner, range('2027-01'));
    expect((await service.calendar(learner, range('2026-12'))).events).toEqual([]);
    expect(tasks.filter(task => task.dueAt)).toMatchObject([{ itemId, blockId, dueAt: utc }]);
    expect(calendar.events).toMatchObject([{ itemId, blockId, at: utc, kind: 'assignment_due' }]);
    expect(ictDay(calendar.events[0].at)).toBe('2027-01-01');
    for (const locale of ['vi', 'en']) expect(canvasDate(calendar.events[0].at, locale)).toContain('00:30');
    for (const query of read.queriesFor('assignment_schedules')) {
      expect(query.operations).toContainEqual(['eq', 'branch_id', 'school']);
      expect(query.operations).toContainEqual(['eq', 'course_version_id', version]);
    }
  });

  it('rejects an intervening insert, stale edit and concurrent update without overwriting a deadline', async () => {
    const existing = [{ item_id: 'lesson', block_id: 'first', updated_at: '2026-01-01T10:00:00Z' }];
    const stale = { code: 'STALE_SCHEDULE', status: 409 };
    writeDatabase([], { data: null, error: { code: '23505' } });
    await expect(putSchedule(teacher, input)).rejects.toMatchObject(stale);
    const before = writeDatabase(existing);
    await expect(putSchedule(teacher, input)).rejects.toMatchObject(stale);
    expect(before.queriesFor('assignment_schedules')).toHaveLength(1);
    const race = writeDatabase(existing, successful(null));
    await expect(putSchedule(teacher, { ...input, expectedUpdatedAt: existing[0].updated_at })).rejects.toMatchObject(stale);
    expect(race.queriesFor('assignment_schedules')[1].operations).toEqual(expect.arrayContaining([
      ['eq', 'updated_at', existing[0].updated_at], ['eq', 'branch_id', 'school'], ['eq', 'course_version_id', version],
      ['eq', 'item_id', 'lesson'], ['eq', 'block_id', 'first'],
    ]));
  });
});
