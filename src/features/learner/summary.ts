import 'server-only';

import { resolveL10nString, type L10nString, type Locale } from '@/content-engine';
import { listCertificateRecords, type CertificateDatabase } from '@/features/certificates/service';
import { completionFromRecords, itemIsComplete, loadAudienceBranchId, outlineItems } from '@/features/learning/shared';
import { batched } from '@/features/learning/paging';
import { membershipEligibleEnrollments } from '@/features/learning/membership-access';
import {
  createOpportunityService,
  type LocalizedOpportunity,
  type OpportunityContext,
  type OpportunityDatabase,
} from '@/features/opportunities/service';
import type { listMyCourses } from '@/features/catalog/service';
import type { ActionItem } from './next-action';
import type { Actor } from '@/lib/permissions';
import { supabaseService } from '@/lib/supabase/server';
import { databaseFailure, recordOf, recordsOf, type LearnerDatabase } from '@/features/learning/shared';
import { createXpService, type XpDatabase } from '@/features/xp/service';

export type LearnerRewards = {
  profile: {
    displayName: string;
    handle: string | null;
    avatarUrl: string | null;
    locale: Locale;
    profilePublic: boolean;
  };
  xpTotal: number;
  streak: { current: number; longest: number; lastActiveDate: string | null };
  certificates: Array<{
    id: string;
    courseId: string;
    courseTitle: string;
    serial: string;
    issuedAt: string;
    pdfAssetId: string | null;
    verificationCode: string;
  }>;
};

export type LearnerHomeSummary = {
  actionItems?: ActionItem[];
  /** Server-only counts keyed by the authorized enrollment version. */
  progressByVersion?: Map<string, { courseId: string; completedItems: number; totalItems: number }>;
  rewards: { profile: Pick<LearnerRewards['profile'], 'displayName' | 'handle'>; certificates: LearnerRewards['certificates'] };
  continueLearning: LearningTarget | null;
  nextRequired: LearningTarget | null;
  upcomingExam: (LearningTarget & { openAt: string | null; closeAt: string | null }) | null;
  feedback: LearnerFeedback | null;
  recommendedOpportunity: Pick<LocalizedOpportunity, 'id' | 'title' | 'organization' | 'type'> | null;
};

export type LearnerFeedback = LearningTarget & {
  submissionId?: string;
  blockId?: string;
  decision: 'approved' | 'changes_requested';
  message: string;
  at: string;
};

export type LearnerHomeDependencies = {
  recommended(context: OpportunityContext): Promise<LocalizedOpportunity | undefined>;
};

export type LearningTarget = {
  courseId: string;
  courseTitle: string;
  itemId: string;
  itemTitle: string;
  kind: 'lesson' | 'exam' | 'assignment';
  /** Present only for an owned, active exam attempt at the enrollment's exact pin. */
  attemptId?: string;
  courseVersionId?: string;
  startedAt?: string;
};

function titleOf(value: unknown, locale: Locale, defaultLocale: Locale): string {
  if (typeof value === 'string') return value;
  const record = recordOf(value);
  return record ? resolveL10nString(record as L10nString, locale, defaultLocale) : '';
}

export async function readLearnerRewards(
  actor: Actor,
  locale: Locale,
  database: LearnerDatabase = supabaseService() as unknown as LearnerDatabase,
): Promise<LearnerRewards> {
  const xp = createXpService({ database: database as unknown as XpDatabase });
  const [profileResult, xpResult, certificates] = await Promise.all([
    database.from('profiles')
      .select('display_name,handle,avatar_url,locale,profile_public')
      .eq('id', actor.userId)
      .maybeSingle(),
    xp.summary(actor.userId),
    listCertificateRecords(database as unknown as Pick<CertificateDatabase, 'from'>, actor.userId),
  ]);

  const profile = profileResult.error ? null : recordOf(profileResult.data);
  const versionIds = certificates.map((row) => row.courseVersionId);
  const outlineResult = versionIds.length > 0
    ? await database.from('course_version_outline')
      .select('version_id,meta,default_language')
      .in('version_id', versionIds)
    : { data: [], error: null };
  const outlineByVersion = new Map(recordsOf(outlineResult.error ? [] : outlineResult.data).flatMap((row) => (
    typeof row.version_id === 'string' ? [[row.version_id, row] as const] : []
  )));

  return {
    profile: {
      displayName: typeof profile?.display_name === 'string' ? profile.display_name : '',
      handle: typeof profile?.handle === 'string' ? profile.handle : null,
      avatarUrl: typeof profile?.avatar_url === 'string' ? profile.avatar_url : null,
      locale: profile?.locale === 'en' ? 'en' : profile?.locale === 'vi' ? 'vi' : locale === 'en' ? 'en' : 'vi',
      profilePublic: profile?.profile_public === true,
    },
    xpTotal: xpResult.total,
    streak: xpResult.streak,
    certificates: certificates.map((certificate) => {
      const outline = outlineByVersion.get(certificate.courseVersionId);
      const meta = recordOf(outline?.meta);
      const defaultLocale: Locale = outline?.default_language === 'en' ? 'en' : 'vi';
      return {
        id: certificate.id,
        courseId: certificate.courseId,
        courseTitle: titleOf(meta?.title, locale, defaultLocale),
        serial: certificate.serial,
        issuedAt: certificate.issuedAt,
        pdfAssetId: certificate.pdfAssetId,
        verificationCode: certificate.verificationCode,
      };
    }),
  };
}

function localizedOutlineRow(row: Record<string, unknown>, locale: Locale) {
  const defaultLocale: Locale = row.default_language === 'en' ? 'en' : 'vi';
  const meta = recordOf(row.meta);
  const modules = recordOf(row.outline)?.modules;
  return {
    versionId: typeof row.version_id === 'string' ? row.version_id : '',
    courseId: typeof row.course_id === 'string' ? row.course_id : '',
    defaultLocale,
    courseTitle: titleOf(meta?.title, locale, defaultLocale),
    items: Array.isArray(modules) ? modules.flatMap((moduleValue) => {
      const items = recordOf(moduleValue)?.items;
      return Array.isArray(items) ? items.flatMap((itemValue) => {
        const item = recordOf(itemValue);
        return item
          && typeof item.id === 'string'
          && (item.type === 'lesson' || item.type === 'exam' || item.type === 'assignment')
          ? [{
            id: item.id,
            kind: item.type as LearningTarget['kind'],
            title: titleOf(item.title, locale, defaultLocale),
            required: item.required !== false,
          }]
          : [];
      }) : [];
    }) : [],
  };
}

function defaultHomeDependencies(database: LearnerDatabase): LearnerHomeDependencies {
  const opportunities = createOpportunityService({
    database: database as unknown as OpportunityDatabase,
    requirePermission: async () => { throw new Error('Learner summary cannot mutate opportunities'); },
  });
  return {
    recommended: (context) => opportunities.recommended(context),
  };
}

function releasedFeedback(
  targets: Array<LearningTarget & { versionId: string }>,
  submissions: Record<string, unknown>[],
  locale: Locale,
): LearnerFeedback | null {
  const candidates = targets.flatMap(target => submissions.flatMap((value) => {
    const submission = recordOf(value);
    if (!submission || submission.course_version_id !== target.versionId || submission.item_id !== target.itemId
      || (target.kind === 'lesson' && !submission.block_id)) return [];
    const grades = Array.isArray(submission.grades) ? recordsOf(submission.grades) : [recordOf(submission.grades)].filter(Boolean) as Record<string, unknown>[];
    return grades.flatMap((grade) => {
      if (grade.released !== true || (grade.decision !== 'approved' && grade.decision !== 'changes_requested')) return [];
      const message = titleOf(grade.feedback, locale, locale);
      const at = typeof grade.graded_at === 'string'
        ? grade.graded_at
        : typeof submission.submitted_at === 'string' ? submission.submitted_at : '';
      return message && at ? [{
        courseId: target.courseId,
        courseTitle: target.courseTitle,
        itemId: target.itemId,
        itemTitle: target.itemTitle,
        kind: target.kind,
        ...(typeof submission.id === 'string' ? { submissionId: submission.id } : {}),
        ...(typeof submission.block_id === 'string' ? { blockId: submission.block_id } : {}),
        decision: grade.decision,
        message,
        at,
      } satisfies LearnerFeedback] : [];
    });
  }));
  return candidates.sort((left, right) => Date.parse(right.at) - Date.parse(left.at))[0] ?? null;
}

export async function readLearnerHome(
  actor: Actor,
  locale: Locale,
  database: LearnerDatabase = supabaseService() as unknown as LearnerDatabase,
  now = new Date(),
  dependencies: LearnerHomeDependencies = defaultHomeDependencies(database),
  courses?: Awaited<ReturnType<typeof listMyCourses>>,
): Promise<LearnerHomeSummary> {
  const [profileResult, enrollmentResult, branchId] = await Promise.all([
    database.from('profiles').select('display_name,handle').eq('id', actor.userId).maybeSingle(),
    courses ? { error: null, data: courses.map(course => ({
      course_id: course.id, course_version_id: course.enrollment.courseVersionId, status: course.enrollment.status,
    })) } : database.from('enrollments')
      .select('course_id,course_version_id,status,enrolled_at,branch_id,branch_scope_known')
      .eq('user_id', actor.userId)
      .in('status', ['active', 'completed'])
      .order('enrolled_at', { ascending: false }),
    courses ? null : loadAudienceBranchId(database, actor),
  ]);
  // The certificate slot streams separately. XP and profile evidence belong to Profile.
  const profile = recordOf(profileResult.data);
  const rewards = { profile: {
    displayName: typeof profile?.display_name === 'string' ? profile.display_name : '',
    handle: typeof profile?.handle === 'string' ? profile.handle : null,
  }, certificates: [] };
  databaseFailure(enrollmentResult.error, 'Course enrollments unavailable');
  const candidates = recordsOf(enrollmentResult.data).filter((row) => (
    typeof row.course_id === 'string'
      && typeof row.course_version_id === 'string'
      && (row.status === 'active' || row.status === 'completed')
  ));
  const enrollments = courses ? candidates : await membershipEligibleEnrollments(actor, candidates, database);
  const versionIds = [...new Set(enrollments.map((row) => row.course_version_id as string))];
  if (versionIds.length === 0) {
    const recommended = courses ? null : await dependencies.recommended({ userId: actor.userId, branchId, locale, now });
    return {
      rewards,
      continueLearning: null,
      nextRequired: null,
      upcomingExam: null,
      feedback: null,
      recommendedOpportunity: recommended ?? null,
    };
  }

  const outlinesResult = courses ? { error: null, data: courses.map(course => ({
    course_id: course.id, version_id: course.enrollment.courseVersionId, outline: course.outline,
    meta: { title: course.title }, default_language: course.defaultLocale,
  })) } : await database.from('course_version_outline')
    .select('version_id,course_id,outline,meta,default_language')
    .in('version_id', versionIds);
  databaseFailure(outlinesResult.error, 'Course outlines unavailable');
  const outlinesByVersion = new Map(recordsOf(outlinesResult.data)
    .map((row) => localizedOutlineRow(row, locale))
    .filter(({ versionId, courseId }) => versionId && courseId)
    .map((outline) => [outline.versionId, outline] as const));
  const outlines = enrollments.flatMap((enrollment) => {
    const outline = outlinesByVersion.get(enrollment.course_version_id as string);
    return outline && outline.courseId === enrollment.course_id ? [{ ...outline, enrollmentStatus: enrollment.status }] : [];
  });
  const allTargets = outlines.flatMap((outline) => outline.items.map((item): LearningTarget & { versionId: string; required: boolean; enrollmentStatus: unknown } => ({
    courseId: outline.courseId,
    courseTitle: outline.courseTitle,
    itemId: item.id,
    itemTitle: item.title,
    kind: item.kind,
    versionId: outline.versionId,
    required: item.required,
    enrollmentStatus: outline.enrollmentStatus,
  })));
  const targets = allTargets.filter((target) => target.enrollmentStatus === 'active');
  const activeVersionIds = [...new Set(targets.map((target) => target.versionId))];
  const examIds = [...new Set(targets.flatMap((target) => target.kind === 'exam' ? [target.itemId] : []))];
  const renderLocales = [...new Set<Locale>([locale, ...outlines.map((outline) => outline.defaultLocale)])];
  const emptyResult = { data: [], error: null };

  // Page shared facts in a stable order so a busy course cannot truncate another course's bar.
  const lessonsRead = batched(activeVersionIds, ids => database.from('lesson_progress')
    .select('course_version_id,item_id,status').eq('user_id', actor.userId)
    .in('course_version_id', ids).order('course_version_id').order('item_id'), 'Learning progress unavailable');
  const examsRead = batched(activeVersionIds, ids => database.from('exam_grades')
    .select('course_version_id,item_id,passed').eq('user_id', actor.userId)
    .in('course_version_id', ids).order('course_version_id').order('item_id'), 'Exam grades unavailable');
  const assignmentsRead = batched(versionIds, ids => database.from('assignment_submissions')
    .select('id,course_version_id,item_id,block_id,status,submitted_at,grades(decision,released,feedback,graded_at)')
    .eq('user_id', actor.userId).in('course_version_id', ids)
    .order('submitted_at', { ascending: false }).order('id'), 'Assignment progress unavailable');
  const [lessons, examRows, assignmentRows, activityResult, rendersResult, activeAttemptsResult] = await Promise.all([
    lessonsRead, examsRead.catch(() => null), assignmentsRead.catch(() => null),
    activeVersionIds.length > 0 ? database.from('activity_state')
      .select('course_version_id,item_id,updated_at')
      .eq('user_id', actor.userId)
      .in('course_version_id', activeVersionIds)
      .order('updated_at', { ascending: false })
      .limit(50) : Promise.resolve(emptyResult),
    !courses && examIds.length > 0
      ? database.from('course_version_item_renders')
        .select('version_id,item_id,locale,payload')
        .in('version_id', activeVersionIds)
        .in('item_id', examIds)
        .in('locale', renderLocales)
      : Promise.resolve({ data: [], error: null }),
    !courses && examIds.length > 0 ? database.from('exam_attempts')
      .select('id,user_id,course_version_id,item_id,status,started_at')
      .eq('user_id', actor.userId)
      .in('course_version_id', activeVersionIds)
      .eq('status', 'in_progress')
      .order('started_at', { ascending: false })
      .order('id', { ascending: false }) : Promise.resolve(emptyResult),
  ]);
  const exams = examRows ?? [];
  const assignments = assignmentRows ?? [];
  // A failed optional read falls back to the individual course loader. Never present
  // missing evidence as a zero or reuse another enrollment's completion facts.
  const progressByVersion: LearnerHomeSummary['progressByVersion'] = courses && examRows && assignmentRows
    ? new Map() : undefined;
  if (courses && progressByVersion) {
    const byVersion = (rows: Record<string, unknown>[]) => Map.groupBy(rows, row => row.course_version_id);
    const lessonGroups = byVersion(lessons), examGroups = byVersion(exams), assignmentGroups = byVersion(assignments);
    for (const course of courses) {
      const version = course.enrollment.courseVersionId;
      if (course.enrollment.status !== 'active' || course.versionId !== version) continue;
      const items = outlineItems(course.outline);
      // Quiz scores affect course certification, never the item counts shown here.
      const { facts } = completionFromRecords(items, lessonGroups.get(version) ?? [],
        examGroups.get(version) ?? [], assignmentGroups.get(version) ?? [], []);
      progressByVersion.set(version, { courseId: course.id, totalItems: items.length,
        completedItems: items.filter(item => itemIsComplete(item, facts)).length });
    }
  }
  const complete = (target: (typeof targets)[number]) => {
    if (target.kind === 'lesson') return lessons.some((row) => row.course_version_id === target.versionId && row.item_id === target.itemId && row.status === 'completed');
    if (target.kind === 'exam') return exams.some((row) => row.course_version_id === target.versionId && row.item_id === target.itemId && row.passed === true)
      || lessons.some((row) => row.course_version_id === target.versionId && row.item_id === target.itemId && row.status === 'completed');
    return assignments.some((row) => row.course_version_id === target.versionId
      && row.item_id === target.itemId
      && (Array.isArray(row.grades) ? recordsOf(row.grades) : recordsOf([row.grades])).some((grade) => grade.released === true && grade.decision === 'approved'));
  };
  const strip = ({ versionId: _versionId, required: _required, enrollmentStatus: _enrollmentStatus, ...target }: (typeof targets)[number]): LearningTarget => target;
  // The additional read can improve resume priority, but cannot remove the existing
  // lesson/required-work fallback or change any completion fact when unavailable.
  const activeAttempts = (activeAttemptsResult.error ? [] : recordsOf(activeAttemptsResult.data))
    .filter((attempt) => attempt.user_id === actor.userId && attempt.status === 'in_progress'
      && typeof attempt.id === 'string' && typeof attempt.started_at === 'string'
      && Number.isFinite(Date.parse(attempt.started_at)))
    .sort((left, right) => Date.parse(right.started_at as string) - Date.parse(left.started_at as string)
      || (right.id as string).localeCompare(left.id as string));
  let activeExamResume: LearningTarget | null = null;
  for (const attempt of activeAttempts) {
    const target = targets.find((candidate) => candidate.kind === 'exam'
      && candidate.versionId === attempt.course_version_id && candidate.itemId === attempt.item_id);
    if (!target) continue;
    activeExamResume = { ...strip(target), attemptId: attempt.id as string,
      courseVersionId: target.versionId, startedAt: attempt.started_at as string };
    break;
  }
  const nextRequiredTarget = targets.find((target) => target.required && !complete(target));
  const recentTarget = (activityResult.error ? [] : recordsOf(activityResult.data)).reduce<(typeof targets)[number] | undefined>((found, activity) => (
    found ?? targets.find((target) => (
      target.versionId === activity.course_version_id
        && target.itemId === activity.item_id
        && !complete(target)
    ))
  ), undefined);

  const renderRows = rendersResult.error ? [] : recordsOf(rendersResult.data);
  const examWindows = targets.flatMap((target) => {
    if (target.kind !== 'exam') return [];
    const outline = outlinesByVersion.get(target.versionId);
    const row = renderRows.find((candidate) => (
      candidate.version_id === target.versionId
        && candidate.item_id === target.itemId
        && candidate.locale === locale
    )) ?? renderRows.find((candidate) => (
      candidate.version_id === target.versionId
        && candidate.item_id === target.itemId
        && candidate.locale === outline?.defaultLocale
    ));
    if (!row) return [];
    const payload = recordOf(row.payload);
    if (payload?.kind !== 'exam') return [];
    const availability = recordOf(recordOf(payload.settings)?.availability);
    const openAt = typeof availability?.openAt === 'string' ? availability.openAt : null;
    const closeAt = typeof availability?.closeAt === 'string' ? availability.closeAt : null;
    if (!openAt && !closeAt) return [];
    const closeTime = closeAt ? Date.parse(closeAt) : Number.POSITIVE_INFINITY;
    if (Number.isFinite(closeTime) && closeTime <= now.getTime()) return [];
    return !complete(target) ? [{ ...strip(target), openAt, closeAt }] : [];
  }).sort((a, b) => Date.parse(a.openAt ?? a.closeAt ?? '') - Date.parse(b.openAt ?? b.closeAt ?? ''));

  const assignmentTargets = allTargets.filter(target => target.kind !== 'exam');
  const recommended = courses ? null : await dependencies.recommended({ userId: actor.userId, branchId, locale, now });
  const activity = recordsOf(activityResult.data);
  const actionItems = targets.map((target): ActionItem => {
    const saved = activity.find(row => row.course_version_id === target.versionId && row.item_id === target.itemId);
    return {
      courseId: target.courseId, courseTitle: target.courseTitle, versionId: target.versionId,
      itemId: target.itemId, title: target.itemTitle, kind: target.kind, required: target.required,
      completed: complete(target), lastActivity: typeof saved?.updated_at === 'string' ? saved.updated_at : undefined,
    };
  });
  return {
    actionItems,
    ...(progressByVersion ? { progressByVersion } : {}),
    rewards,
    continueLearning: activeExamResume ?? (recentTarget ? strip(recentTarget) : nextRequiredTarget ? strip(nextRequiredTarget) : null),
    nextRequired: nextRequiredTarget ? strip(nextRequiredTarget) : null,
    upcomingExam: examWindows[0] ?? null,
    feedback: releasedFeedback(assignmentTargets, assignments, locale),
    recommendedOpportunity: recommended ?? null,
  };
}

export async function readItemActivitySummary(
  actor: Actor,
  courseVersionId: string,
  itemId: string,
  database: LearnerDatabase = supabaseService() as unknown as LearnerDatabase,
): Promise<{ attemptsUsed: number; completionMode: 'view' | 'activities' | null }> {
  const [attemptsResult, gradingResult] = await Promise.all([
    database.from('exam_attempts')
      .select('id')
      .eq('user_id', actor.userId)
      .eq('course_version_id', courseVersionId)
      .eq('item_id', itemId),
    database.from('course_version_items')
      .select('grading')
      .eq('version_id', courseVersionId)
      .eq('item_id', itemId)
      .maybeSingle(),
  ]);
  const grading = gradingResult.error ? null : recordOf(recordOf(gradingResult.data)?.grading);
  return {
    attemptsUsed: attemptsResult.error ? 0 : recordsOf(attemptsResult.data).length,
    completionMode: grading?.lessonCompletionMode === 'activities'
      ? 'activities'
      : grading?.lessonCompletionMode === 'view' ? 'view' : null,
  };
}

export async function recentLessonActivity(actor: Actor, versionId: string) {
  const database = supabaseService() as unknown as LearnerDatabase;
  const result = await database.from('activity_state').select('item_id,updated_at')
    .eq('user_id', actor.userId).eq('course_version_id', versionId)
    .order('updated_at', { ascending: false }).limit(50);
  databaseFailure(result.error, 'Recent activity unavailable');
  const times = new Map<string, string>();
  for (const row of recordsOf(result.data)) {
    if (typeof row.item_id === 'string' && typeof row.updated_at === 'string' && !times.has(row.item_id)) {
      times.set(row.item_id, row.updated_at);
    }
  }
  return times;
}

export async function recentCertificate(actor: Actor, locale: Locale, now: Date) {
  const database = supabaseService();
  const { data, error } = await database.from('certificates')
    .select('course_id,course_version_id')
    .eq('user_id', actor.userId)
    .gte('issued_at', new Date(now.getTime() - 7 * 86_400_000).toISOString())
    .lte('issued_at', now.toISOString())
    .order('issued_at', { ascending: false }).order('id').limit(1).maybeSingle();
  databaseFailure(error, 'Recent certificate unavailable');
  const newest = recordOf(data);
  if (typeof newest?.course_id !== 'string' || typeof newest.course_version_id !== 'string') return null;
  const result = await database.from('course_version_outline').select('meta,default_language')
    .eq('version_id', newest.course_version_id).eq('course_id', newest.course_id).maybeSingle();
  const row = recordOf(result.data);
  return { id: newest.course_id, title: titleOf(recordOf(row?.meta)?.title, locale, row?.default_language === 'en' ? 'en' : 'vi') };
}
