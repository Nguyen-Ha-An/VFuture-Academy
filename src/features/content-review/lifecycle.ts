import { routes } from '@/lib/routes';
import type { ContentStatus, ReviewStatus } from '@/features/staff-ui/components/status-tones';

/**
 * One lifecycle stage per content item, in strip order:
 * Draft → In review → Changes requested → Approved → Published · Archived.
 */
export const CONTENT_STAGES = [
  'draft',
  'in_review',
  'changes_requested',
  'approved',
  'published',
  'archived',
] as const;
export type ContentStage = (typeof CONTENT_STAGES)[number];

export type ContentStageInput = {
  /** Status of the item's latest review request (cms_review_requests.status), if any. */
  reviewStatus?: ReviewStatus | null;
  contentStatus: ContentStatus;
};

/**
 * An open review decides the stage (pending → in review, changes requested, approved and not yet
 * published). A stale or withdrawn review means the author is editing again, so the item counts as
 * draft. Without a live review (none, or one already published) the content status decides.
 */
export function contentStage({ reviewStatus, contentStatus }: ContentStageInput): ContentStage {
  switch (reviewStatus) {
    case 'pending':
      return 'in_review';
    case 'changes_requested':
      return 'changes_requested';
    case 'approved':
      return 'approved';
    case 'stale':
    case 'withdrawn':
      return 'draft';
    default:
      return contentStatus;
  }
}

/** Snapshot count per stage; every stage is present, zero when empty. */
export function stageCounts(items: Iterable<ContentStageInput>): Record<ContentStage, number> {
  const counts = Object.fromEntries(CONTENT_STAGES.map((stage) => [stage, 0])) as Record<ContentStage, number>;
  for (const item of items) counts[contentStage(item)] += 1;
  return counts;
}

// Use the CMS link only to distinguish an authoring row from a shared
// publication. A supplied path must never redirect an editor to another item.
export function contentEditorHref(contentType: unknown, contentId: unknown, studioHref: string): string {
  if (typeof contentId !== 'string' || !contentId || contentId === '.' || contentId === '..') return '';
  if (!studioHref?.startsWith('/studio/')) return studioHref?.startsWith('/app/') ? studioHref : '';
  switch (contentType) {
    case 'resource': return routes.studio.resource(contentId);
    case 'opportunity': return routes.studio.opportunity(contentId);
    case 'project': return routes.studio.project(contentId);
    case 'bank_question': return routes.studio.bankItem(contentId);
    case 'media_asset': return routes.studio.media({ id: contentId });
    case 'course': return routes.studio.course(contentId);
    default: return '';
  }
}
