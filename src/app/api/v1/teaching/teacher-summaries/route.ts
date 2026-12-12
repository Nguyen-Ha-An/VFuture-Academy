import { z } from 'zod';
import { BranchIdSchema } from '@/features/admin/branches';
import { TeachingCourseId } from '@/features/teaching/assignment-contracts';
import { schoolTeacherSummaries } from '@/features/teaching/teacher-summaries';
import { withHandler } from '@/lib/api';
import { requirePermission } from '@/lib/permissions';

const query = z.object({
  branchId: BranchIdSchema,
  courseId: TeachingCourseId.optional(),
  locale: z.enum(['vi', 'en']).default('vi'),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
}).strict();

export const GET = withHandler(async request => {
  const params = new URL(request.url).searchParams;
  const input = query.parse(Object.fromEntries([...params.keys()].map(key => [key, params.getAll(key).length === 1 ? params.get(key) : null])));
  const actor = await requirePermission('teaching.assignment.manage', { branchId: input.branchId });
  return schoolTeacherSummaries(actor, input);
});
