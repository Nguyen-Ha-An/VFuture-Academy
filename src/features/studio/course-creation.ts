import { z } from 'zod';

import { CourseAccessSchema, PATHWAYS } from '@/content-engine/schema/course';
import { IdSchema, L10nStringSchema, LocaleSchema } from '@/content-engine/schema/common';
import { scopeKey, type AdminScope } from '@/lib/admin-scope';

function hasNonblankTitleForDefaultLanguage(title: z.output<typeof L10nStringSchema>, defaultLanguage: z.output<typeof LocaleSchema>): boolean {
  if (typeof title === 'string') return title.trim().length > 0;
  return typeof title[defaultLanguage] === 'string' && title[defaultLanguage].trim().length > 0;
}

/** The course shell payload accepted consistently by the dialog, API and draft service. */
export const CourseCreationInputSchema = z.object({
  id: IdSchema,
  title: L10nStringSchema,
  languages: z.array(LocaleSchema).min(1).max(2),
  defaultLanguage: LocaleSchema,
  pathway: z.enum(PATHWAYS),
  level: z.enum(['foundation', 'specialization']),
  access: CourseAccessSchema.optional(),
}).strict().superRefine((value, context) => {
  if (!value.languages.includes(value.defaultLanguage)) {
    context.addIssue({
      code: 'custom',
      path: ['defaultLanguage'],
      message: 'defaultLanguage must be one of languages',
    });
  }
  if (!hasNonblankTitleForDefaultLanguage(value.title, value.defaultLanguage)) {
    context.addIssue({
      code: 'custom',
      path: ['title', value.defaultLanguage],
      message: 'title must be nonblank in defaultLanguage',
    });
  }
});

export type CourseCreationInput = z.output<typeof CourseCreationInputSchema>;

export type CourseCreationTarget = {
  actorId: string;
  scope: string;
  school: { id: string; name: string } | null;
  schools: readonly { id: string; name: string }[];
};

export function courseCreationTarget(context: {
  actor: { userId: string };
  scope: AdminScope;
  branches: CourseCreationTarget['schools'];
}): CourseCreationTarget {
  const schools = context.branches ?? [];
  const schoolId = context.scope.kind === 'branch' ? context.scope.branchId : null;
  const school = schoolId ? schools.find(branch => branch.id === schoolId) ?? { id: schoolId, name: schoolId } : null;
  return { actorId: context.actor.userId, scope: scopeKey(context.scope), school, schools: school ? [] : schools };
}
