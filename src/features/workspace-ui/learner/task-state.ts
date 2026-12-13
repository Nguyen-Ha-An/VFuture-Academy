import type { CanvasTask } from './canvas-model';
import { canvasCopy } from './canvas-copy';

export function actionable(task: CanvasTask) {
  return task.actionable !== false && ['not_started', 'in_progress', 'changes_requested'].includes(task.status);
}
export const submitted = (task: CanvasTask) => ['submitted', 'submitted_late', 'pending_manual', 'in_review'].includes(task.status);
export const complete = (task: CanvasTask) => ['completed', 'approved', 'graded'].includes(task.status);
export const overdue = (task: CanvasTask, now: number) => actionable(task) && !!task.dueAt && Date.parse(task.dueAt) < now;

export function learnerActivityState(task: CanvasTask, locale: string) {
  const copy = canvasCopy(locale);
  switch (task.status) {
    case 'pending_manual': case 'in_review': return copy.inReview;
    case 'submitted_late': case 'submitted': return copy.submitted;
    case 'approved': case 'completed': return copy.completed;
    case 'graded': return copy.graded;
    case 'expired': return copy.expired;
    case 'in_progress': return copy.inProgress;
    case 'changes_requested': return copy.changesRequested;
    case 'not_started': return copy.pending;
    default: return copy.unavailableTask;
  }
}
