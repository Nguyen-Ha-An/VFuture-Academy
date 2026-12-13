import type { ActionTask } from '@/features/coursework/service';
import { routes } from '@/lib/routes';

export type ActionItem = {
  courseId: string;
  versionId: string;
  itemId: string;
  title: string;
  courseTitle: string;
  kind: 'lesson' | 'assignment' | 'exam';
  required: boolean;
  completed: boolean;
  lastActivity?: string;
};

export type LearnerNextAction = ActionItem & {
  href: string;
  reason: 'exam' | 'deadline' | 'revision' | 'resume' | 'required' | 'optional';
  attemptId?: string;
  dueAt?: string;
};

/** Inputs are limited to authorized, active enrollment pins. A missing assessment
 * policy never implies permission to start or resubmit work. */
export function nextAction(items: ActionItem[], tasks: ActionTask[] | null, now: Date): LearnerNextAction | null {
  const key = (course: string, version: string, item: string) => JSON.stringify([course, version, item]);
  const eligible = new Map(items.map(item => [key(item.courseId, item.versionId, item.itemId), item]));
  const choices: Array<{ priority: number; sort: number; action: LearnerNextAction }> = [];
  const choose = (item: ActionItem, reason: LearnerNextAction['reason'], priority: number, sort: number, task?: ActionTask) => {
    const due = task?.dueAt ?? task?.closeAt;
    choices.push({ priority, sort, action: {
      ...item, reason, href: task?.href ?? routes.learner.courseItem(item.courseId, item.itemId),
      ...(task ? { title: task.title, kind: task.kind } : {}),
      ...(reason === 'exam' && task?.submissionId ? { attemptId: task.submissionId } : {}),
      ...(due && reason !== 'exam' ? { dueAt: due } : {}),
    } });
  };
  const standalone = new Map<string, ActionTask>();
  for (const task of tasks ?? []) {
    const id = key(task.courseId, task.courseVersionId, task.itemId);
    const item = eligible.get(id);
    if (!item || !task.actionable) continue;
    if (task.blockId ? item.kind !== 'lesson' : task.kind !== item.kind) continue;
    if (task.kind === 'exam' && task.status === 'in_progress') {
      const started = Date.parse(task.startedAt ?? '');
      if (task.submissionId && Number.isFinite(started)) choose(item, 'exam', 0, -started, task);
      continue;
    }
    if (item.completed && !task.blockId) continue;
    const deadline = Date.parse(task.dueAt ?? task.closeAt ?? '');
    const revision = task.status === 'changes_requested';
    if (revision || deadline <= now.getTime() + 86_400_000) {
      choose(item, revision ? 'revision' : 'deadline', 1, Number.isFinite(deadline) ? deadline : Infinity, task);
    } else if (!task.blockId) standalone.set(id, task);
  }
  for (const item of items) {
    if (item.completed) continue;
    const task = standalone.get(key(item.courseId, item.versionId, item.itemId));
    if (item.kind !== 'lesson' && !task) continue;
    const last = Date.parse(item.lastActivity ?? '');
    if (item.kind === 'lesson' && Number.isFinite(last)) choose(item, 'resume', 2, -last);
    else choose(item, item.required ? 'required' : 'optional', item.required ? 3 : 4, 0, task);
  }
  return choices.sort((a, b) => a.priority - b.priority || a.sort - b.sort ||
    (b.action.attemptId ?? '').localeCompare(a.action.attemptId ?? ''))[0]?.action ?? null;
}
