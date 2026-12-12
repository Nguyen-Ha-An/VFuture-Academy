import type { GradingQueueFilter, GradingQueueItem } from './queue';
import { routes } from '@/lib/routes';

/** The row's school identifies the record. The originating list owns the filters for Next. */
export function workbenchHref(item: Pick<GradingQueueItem, 'kind' | 'id' | 'branchId'>, back: string | null, assessment?: GradingQueueFilter) {
  return routes.grading[item.kind](item.id, {
    branchId: item.branchId, back, courseId: assessment?.courseId, courseVersionId: assessment?.courseVersionId,
    itemId: assessment?.itemId, assessmentId: assessment?.assessmentId,
  });
}

export function queueHref(filter: GradingQueueFilter, back?: string | null) {
  return routes.grading.queue({ ...filter, back });
}
