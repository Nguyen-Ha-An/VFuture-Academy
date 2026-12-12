import { z } from 'zod';

import { AttemptIdSchema, BranchIdSchema, examOperation, QuestionIdSchema } from '@/features/exams/http';
import { createServerExamService, studioExamActor } from '@/features/exams/server';
import { ApiError, parseBody, withHandler } from '@/lib/api';
import { getActor, hasGlobalPermission, requirePermission } from '@/lib/permissions';

type RouteContext = { params: Promise<{ id: string }> };
const bodySchema = z.object({
  branchId: BranchIdSchema.nullable(),
  questionId: QuestionIdSchema,
  points: z.number().finite().min(0),
  feedback: z.unknown(),
}).strict();

export const POST = withHandler(async (request, context) => {
  const { branchId, questionId, points, feedback } = await parseBody(bodySchema, request);
  const actor = branchId === null ? await getActor() : await requirePermission('submission.grade', { branchId });
  if (!actor) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required');
  if (branchId === null && (!hasGlobalPermission(actor, 'submission.grade') || !hasGlobalPermission(actor, 'teaching.scope.all'))) {
    throw new ApiError(403, 'FORBIDDEN', 'Permission denied');
  }
  const attemptId = AttemptIdSchema.parse((await (context as RouteContext).params).id);
  return examOperation(() => createServerExamService().manualGrade(
    studioExamActor(actor, branchId, 'submission.grade'),
    attemptId,
    questionId,
    points,
    feedback,
  ));
});
