import 'server-only';
import { z } from 'zod';
import type { AdminContext } from '@/features/admin/context';
import { ApiError } from '@/lib/api';
import { can, type Actor } from '@/lib/permissions';
import { routes } from '@/lib/routes';
import { supabaseService } from '@/lib/supabase/server';
import { TeacherRole, TeachingCourseId } from './assignment-contracts';
import type { TeachingLocale } from './titles';

const summary = z.object({
  courseId: TeachingCourseId,
  title: z.string(),
  branchId: z.string(),
  branchName: z.string(),
  revision: z.number().int().nonnegative(),
  teachers: z.array(z.object({ userId: z.uuid(), displayName: z.string(), role: TeacherRole })),
});
const summaries = z.object({ courses: z.array(summary), hasMore: z.boolean() });
export type TeacherSummary = z.infer<typeof summary>;
export type TeacherSummaries = z.infer<typeof summaries>;

export function canManageSchoolTeachers(actor: Actor, branchId: string) {
  const scope = { kind: 'branch', branchId } as const;
  return can(actor, 'admin.access', scope) && can(actor, 'branch.read', scope) && can(actor, 'teaching.assignment.manage', scope);
}

type Page = { locale: TeachingLocale; page: number; pageSize: number; courseId?: string };

async function loadSummaries(actor: Actor, branchIds: string[], missingOnly: boolean, input: Page) {
  const { data, error } = await supabaseService().rpc('teaching_teacher_summaries', {
    p_actor_id: actor.userId, p_branch_ids: branchIds, p_locale: input.locale,
    p_page: input.page, p_page_size: input.pageSize, p_missing_only: missingOnly,
    p_course_id: input.courseId ?? null,
  });
  if (error?.code === '42501') throw new ApiError(403, 'FORBIDDEN', 'Permission denied');
  const result = summaries.safeParse(data);
  if (error || !result.success || result.data.courses.length > input.pageSize ||
    result.data.courses.some(c => !branchIds.includes(c.branchId) || (input.courseId && c.courseId !== input.courseId))) {
    throw new ApiError(503, 'TEACHING_UNAVAILABLE', 'Teacher assignments are unavailable');
  }
  return result.data;
}

export function schoolTeacherSummaries(actor: Actor, input: Page & { branchId: string }) {
  if (!canManageSchoolTeachers(actor, input.branchId)) throw new ApiError(403, 'FORBIDDEN', 'Permission denied');
  return loadSummaries(actor, [input.branchId], false, input);
}

export async function missingTeacherCourses({ actor, branches, scope }: AdminContext, locale: TeachingLocale) {
  const branchIds = branches.filter(({ id }) => (scope.kind === 'central' || scope.branchId === id)
    && canManageSchoolTeachers(actor, id)).map(({ id }) => id);
  if (!branchIds.length) return [];
  const { courses } = await loadSummaries(actor, branchIds, true, { locale, page: 1, pageSize: 5 });
  return courses.map(({ branchId, branchName, title, courseId }) => ({
    branchId, branchName, title, courseId, href: routes.admin.branch(branchId, { tab: 'courses', courseId }),
  }));
}
