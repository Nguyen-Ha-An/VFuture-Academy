import 'server-only';
import { resolveL10nString, type L10nString, type Locale } from '@/content-engine';
import { membershipEligibleEnrollments } from '@/features/learning/membership-access';
import { databaseFailure, recordOf, recordsOf, type LearnerDatabase } from '@/features/learning/shared';
import type { Actor } from '@/lib/permissions';
import { supabaseService } from '@/lib/supabase/server';

type EnrollmentPin = { course_id: string; course_version_id: string; status: 'active' | 'completed'; enrolled_at?: unknown; branch_id?: unknown; branch_scope_known?: unknown };

/** A suspended school loses only its own pins. Enrollment order drives both the tray and My courses. */
export async function eligibleEnrollmentPins(actor: Actor, database: LearnerDatabase) {
  const result = await database.from('enrollments')
    .select('course_id,course_version_id,status,enrolled_at,branch_id,branch_scope_known')
    .eq('user_id', actor.userId)
    .in('status', ['active', 'completed'])
    .order('enrolled_at', { ascending: false });
  databaseFailure(result.error, 'Course enrollments could not be loaded');
  const rows = recordsOf(result.data).filter((row): row is EnrollmentPin =>
    typeof row.course_id === 'string' && typeof row.course_version_id === 'string'
    && (row.status === 'active' || row.status === 'completed'));
  return membershipEligibleEnrollments(actor, rows, database);
}

/** Resolve titles at each enrollment's immutable version, including retired courses. */
export async function listEnrolledCourses(actor: Actor, locale: Locale, database: LearnerDatabase = supabaseService() as unknown as LearnerDatabase) {
  const accessible = await eligibleEnrollmentPins(actor, database);
  if (!accessible.length) return { courses: [] };
  const outlines = await database.from('course_version_outline').select('version_id,course_id,meta,default_language').in('version_id', [...new Set(accessible.map(row => row.course_version_id))]);
  databaseFailure(outlines.error, 'Course titles could not be loaded');
  const byVersion = new Map(recordsOf(outlines.data).map(row => [row.version_id, row]));
  return { courses: accessible.flatMap(row => {
    const outline = byVersion.get(row.course_version_id);
    if (!outline || outline.course_id !== row.course_id) return [];
    const title = recordOf(outline.meta)?.title;
    const localized = typeof title === 'string' ? title : recordOf(title) ? resolveL10nString(title as L10nString, locale, outline.default_language === 'en' ? 'en' : 'vi') : '';
    return [{ id: row.course_id, title: localized || row.course_id }];
  }) };
}
