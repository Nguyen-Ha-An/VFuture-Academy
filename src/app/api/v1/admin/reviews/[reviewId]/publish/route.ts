import { contentReviewContext } from '@/features/admin/content-review-production';
import { ok, withHandler } from '@/lib/api';
import { invalidatePublicCache } from '@/features/marketing/public-cache';
import { holdBeforeRestrictedReview } from '@/features/resources/review-hold';

type Context = { params: Promise<{ reviewId: string }> };

export const POST = withHandler(async (request, routeContext) => {
  const { service } = await contentReviewContext(request, 'content.publish', true);
  const { reviewId } = await (routeContext as Context).params;
  const candidate = await service.approvalCandidate(reviewId) as Record<string, unknown>;
  if (candidate?.contentType === 'resource') {
    await holdBeforeRestrictedReview(service, reviewId, candidate, String(candidate.revisionKey));
  }
  const publication = await service.publishReview(reviewId);
  if (candidate?.contentType === 'resource') invalidatePublicCache('resources');
  return ok(publication, {
    headers: { 'cache-control': 'private, no-store' },
  });
});
