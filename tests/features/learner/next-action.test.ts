import { describe, expect, it } from 'vitest';
import { nextAction, type ActionItem } from '@/features/learner/next-action';
import type { ActionTask } from '@/features/coursework/service';
import { learnerActivityState, submitted, actionable } from '@/features/workspace-ui/learner/task-state';

const now = new Date('2026-12-13T00:00:00Z');
const lesson: ActionItem = { courseId: 'c', versionId: 'v', courseTitle: 'Course', itemId: 'l',
  title: 'Lesson', kind: 'lesson', completed: false, required: true, lastActivity: '2026-12-12T03:00:00Z' };
const assignment: ActionItem = { ...lesson, kind: 'assignment', itemId: 'a' };
const exam: ActionItem = { ...lesson, kind: 'exam', itemId: 'e' };
const due: ActionTask = { id: 'v-a', courseVersionId: 'v', courseId: 'c', courseTitle: 'Course', title: 'Work',
  kind: 'assignment', itemId: 'a', branchId: null, blockId: null, href: '/app/courses/c/items/a', status: 'not_started',
  actionable: true, dueAt: '2026-12-14T00:00:00Z', late: null, submissionId: null };
const active: ActionTask = { ...due, id: 'v-e', kind: 'exam', itemId: 'e', status: 'in_progress', submissionId: 'owner',
  href: '/app/courses/c/items/e', startedAt: '2026-12-12T23:58:00Z', dueAt: null };
const all = [lesson, assignment, exam];

describe('Today and course next action', () => {
  it('prioritizes the newest eligible pinned exam and ignores exhausted or mismatched attempts', () => {
    const tasks = [due, active, { ...active, submissionId: 'old', startedAt: '2026-12-12T22:00:00Z' }];
    expect(nextAction(all, tasks, now)).toMatchObject({ attemptId: 'owner', reason: 'exam', href: active.href });
    for (const invalid of [{ actionable: false }, { courseVersionId: 'old' }, { courseId: 'other' }]) {
      expect(nextAction(all, [due, { ...active, ...invalid }], now)?.reason).toBe('deadline');
    }
  });
  it('orders urgent deadlines, respects the inclusive 24h boundary and preserves embedded revision anchors', () => {
    expect(nextAction(all, [due], now)?.reason).toBe('deadline');
    expect(nextAction(all, [{ ...due, dueAt: '2026-12-14T00:00:01Z' }], now)?.reason).toBe('resume');
    const embedded = { ...due, itemId: 'l', blockId: 'work', href: '/app/courses/c/items/l#work', status: 'changes_requested', dueAt: '2026-12-12T00:00:00Z' };
    expect(nextAction(all, [due, embedded], now)).toMatchObject({ reason: 'revision', href: embedded.href });
    expect(nextAction(all, [{ ...embedded, actionable: false }], now)?.reason).toBe('resume');
  });
  it('falls back to eligible required work then optional lessons and never guesses permission', () => {
    const optional = { ...lesson, lastActivity: undefined, required: false };
    expect(nextAction([optional, assignment], [{ ...due, dueAt: null }], now)?.reason).toBe('required');
    expect(nextAction([optional, assignment], null, now)?.reason).toBe('optional');
    expect(nextAction([{ ...lesson, completed: true }, assignment, exam], null, now)).toBeNull();
  });
  it.each([['pending_manual','In review'], ['expired','Expired'], ['submitted_late','Submitted'], ['graded','Graded']])('does not call %s work unstarted', (status, label) => {
    const task = { ...active, actionable: false, status };
    expect(learnerActivityState(task, 'en')).toBe(label);
    expect(learnerActivityState(task, 'vi')).not.toBe('Chưa bắt đầu');
    expect(actionable(task)).toBe(false);
    expect(submitted(task)).toBe(['pending_manual', 'submitted_late'].includes(status));
  });
});
