import 'server-only';
import { z } from 'zod';
import { sameContentRevision } from '@/features/content-review/revision';
import { ApiError } from '@/lib/api';
import { supabaseService } from '@/lib/supabase/server';
import { createResourceFilesPilot, isAcademyFilesPilot } from './files-pilot';
import type { ResourceDatabase } from './service';

const previewSchema = z.object({
  review: z.object({ id: z.string(), content_type: z.literal('resource'), content_id: z.string() }),
  snapshot: z.object({ revision_key: z.string() }),
  reviewed_source: z.object({ document: z.object({
    id: z.string(),
    branchScope: z.object({ scope: z.enum(['global', 'branches']) }).optional(),
  }) }),
});

export async function holdBeforeRestrictedReview(
  service: { reviewPreview(id: string): Promise<unknown> },
  reviewId: string,
  candidate: Record<string, unknown> | null,
  expectedRevision: string,
) {
  const id = candidate?.contentId;
  if (typeof id !== 'string' || !isAcademyFilesPilot(id) || candidate?.status === 'published') return;
  const result = previewSchema.safeParse(await service.reviewPreview(reviewId));
  if (!result.success || result.data.review.id !== reviewId || result.data.review.content_id !== id
    || result.data.reviewed_source.document.id !== id
    || !sameContentRevision('resource', result.data.snapshot.revision_key, expectedRevision)
    || !['pending', 'approved'].includes(String(candidate?.status))) {
    throw new ApiError(409, 'CMS_STALE_REVIEW', 'Reload the reviewed resource before publication');
  }
  if (result.data.reviewed_source.document.branchScope?.scope === 'branches') {
    await createResourceFilesPilot(supabaseService() as unknown as ResourceDatabase).holdBeforeUnpublish(id);
  }
}
