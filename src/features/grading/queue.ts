import 'server-only';

import { z } from 'zod';

import { IdSchema, type Locale } from '@/content-engine/schema/common';
import { canGradeSubmissionBranch } from '@/features/submissions/permissions';
import { ApiError } from '@/lib/api';
import { allowedBranchIds, type Actor } from '@/lib/permissions';
import { supabaseService } from '@/lib/supabase/server';
import { resolveCourseTitle, resolveItemTitle, versionTitles } from './titles';

const Kind = z.enum(['assignment', 'exam']);
const Status = z.enum(['submitted', 'in_review', 'approved', 'changes_requested', 'pending_manual', 'graded']);
const Filter = z.object({
  branchId: IdSchema.optional(),
  courseId: IdSchema.optional(),
  courseVersionId: z.guid().optional(),
  itemId: IdSchema.optional(),
  assessmentId: IdSchema.optional(),
  kind: Kind.optional(),
  status: Status.or(z.enum(['pending', 'completed', 'all'])).optional(),
  limit: z.number().int().min(1).max(50).optional(),
  cursor: z.string().regex(/^[A-Za-z0-9_-]{1,512}$/).optional(),
}).strict();
export type GradingQueueFilter = z.infer<typeof Filter>;

const Cursor = z.object({
  submitted_at: z.iso.datetime({ offset: true }),
  kind: Kind,
  id: z.guid(),
}).strict();

// Preserve microseconds returned by PostgreSQL. A JS Date round trip can
// reintroduce the last item on every subsequent page.
export function gradingQueueCursorAfter(submittedAt: string, kind: z.infer<typeof Kind>, id: string): string {
  return Buffer.from(JSON.stringify(Cursor.parse({ submitted_at: submittedAt, kind, id }))).toString('base64url');
}

function decodeCursor(cursor?: string) {
  if (!cursor) return null;
  try {
    return Cursor.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
  } catch {
    throw new ApiError(400, 'INVALID_CURSOR', 'Invalid grading queue cursor');
  }
}

/** Accept existing assignment and exam deep links as well as the shared filters. */
export function parseGradingQueueFilter(params: URLSearchParams): GradingQueueFilter {
  const invalid = () => new ApiError(400, 'VALIDATION_ERROR', 'Conflicting grading queue filters');
  function value(key: string) {
    const values = params.getAll(key);
    if (values.length > 1) throw invalid();
    return values[0] || undefined;
  }
  function oneOf(...values: Array<string | undefined>) {
    const distinct = new Set(values.filter((entry): entry is string => entry !== undefined));
    if (distinct.size > 1) throw invalid();
    return [...distinct][0];
  }
  const tab = value('tab');
  const assignmentId = value('assignmentId');
  const exam = value('exam');
  const [version, item] = exam?.split(':') ?? [];
  if (exam && (!version || !item || exam !== version + ':' + item)) throw invalid();
  const limit = value('limit');
  const fields = {
    branchId: value('branchId'),
    courseId: value('courseId'),
    courseVersionId: oneOf(value('courseVersionId'), version),
    itemId: oneOf(value('itemId'), item),
    assessmentId: oneOf(value('assessmentId'), assignmentId, item),
    kind: oneOf(value('kind'), tab === 'assignments' || assignmentId ? 'assignment' : undefined,
      tab === 'exams' || exam ? 'exam' : undefined),
    status: value('status'),
    limit: limit ? Number(limit) : undefined,
    cursor: value('cursor'),
  };
  const filter = Filter.parse(Object.fromEntries(Object.entries(fields).filter(([, entry]) => entry !== undefined)));
  decodeCursor(filter.cursor);
  return filter;
}

const Option = z.object({
  branch_id: z.string().nullable(),
  branch_name: z.string().nullable(),
  course_id: z.string(),
  course_version_id: z.guid(),
  version: z.number().int(),
  item_id: z.string(),
  assessment_id: z.string(),
  kind: Kind,
});
const RecordRow = Option.extend({
  ...Cursor.shape,
  learner_name: z.string(),
  status: Status,
  attempt_no: z.number().int().positive(),
  late: z.boolean().nullable(),
});
const Count = z.number().int().nonnegative();
const Page = z.object({
  total: Count,
  summary: z.object({ pending: Count, completed: Count, assignments: Count, exams: Count }),
  options: z.array(Option),
  items: z.array(RecordRow).max(50),
  hasMore: z.boolean(),
  hasPrevious: z.boolean(),
  previous: Cursor.nullable(),
});

export type GradingQueueOption = {
  kind: z.infer<typeof Kind>;
  branchId: string | null;
  branchName: string | null;
  courseId: string;
  courseVersionId: string;
  version: number;
  itemId: string;
  assessmentId: string;
  courseTitle: string;
  itemTitle: string;
};
export type GradingQueueItem = GradingQueueOption & {
  id: string;
  learnerName: string;
  status: z.infer<typeof Status>;
  submittedAt: string;
  attemptNo: number;
  late: boolean | null;
};
export type GradingQueuePage = {
  items: GradingQueueItem[];
  options: GradingQueueOption[];
  /** Count before applying the cursor, with all filters including status. */
  total: number;
  /** Counts before the status filter. Assignments and exams count pending work. */
  summary: z.infer<typeof Page>['summary'];
  nextCursor: string | null;
  /** Empty string links to page one. Null means there is no prior page. */
  previousCursor: string | null;
};

export async function gradingQueue(
  actor: Actor,
  rawFilter: GradingQueueFilter = {},
  locale: Locale = 'en',
  { allSchoolOptions = false }: { allSchoolOptions?: boolean } = {},
): Promise<GradingQueuePage> {
  const filter = Filter.parse(rawFilter);
  if (filter.branchId ? !canGradeSubmissionBranch(actor, filter.branchId)
    : !canGradeSubmissionBranch(actor, null) && !allowedBranchIds(actor, 'submission.grade').length) {
    throw new ApiError(403, 'FORBIDDEN', 'Permission denied');
  }
  const after = decodeCursor(filter.cursor);
  const { data, error } = await supabaseService().rpc('grading_queue', {
    p_actor_id: actor.userId,
    p_branch_id: filter.branchId ?? null,
    p_course_id: filter.courseId ?? null,
    p_course_version_id: filter.courseVersionId ?? null,
    p_item_id: filter.itemId ?? null,
    p_assessment_id: filter.assessmentId ?? null,
    p_kind: filter.kind ?? null,
    p_status: filter.status ?? 'pending',
    p_after_at: after?.submitted_at ?? null,
    p_after_kind: after?.kind ?? null,
    p_after_id: after?.id ?? null,
    p_limit: filter.limit ?? 50,
    p_all_school_options: allSchoolOptions,
  });
  if (error?.code === '42501') throw new ApiError(403, 'FORBIDDEN', 'Permission denied');
  const parsed = Page.safeParse(data);
  if (error || !parsed.success) throw new ApiError(503, 'GRADING_QUEUE_UNAVAILABLE', 'Grading queue unavailable');
  const page = parsed.data;
  const titles = await versionTitles(page.options.map(row => row.course_version_id));
  const option = (row: z.infer<typeof Option>): GradingQueueOption => ({
    kind: row.kind,
    branchId: row.branch_id,
    branchName: row.branch_name,
    courseId: row.course_id,
    courseVersionId: row.course_version_id,
    version: row.version,
    itemId: row.item_id,
    assessmentId: row.assessment_id,
    courseTitle: resolveCourseTitle(titles, row.course_version_id, locale, row.course_id),
    itemTitle: resolveItemTitle(titles, row.course_version_id, row.item_id, locale),
  });
  const cursor = (row: z.infer<typeof Cursor>) => gradingQueueCursorAfter(row.submitted_at, row.kind, row.id);
  const last = page.items.at(-1);
  return {
    total: page.total,
    summary: page.summary,
    options: page.options.map(option),
    items: page.items.map(row => ({
      ...option(row),
      id: row.id,
      learnerName: row.learner_name || (locale === 'vi' ? 'Học viên' : 'Learner'),
      status: row.status,
      submittedAt: row.submitted_at,
      attemptNo: row.attempt_no,
      late: row.late,
    })),
    nextCursor: page.hasMore && last ? cursor(last) : null,
    previousCursor: page.previous ? cursor(page.previous) : page.hasPrevious ? '' : null,
  };
}
