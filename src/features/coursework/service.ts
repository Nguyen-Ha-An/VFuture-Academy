import 'server-only';

import { cache } from 'react';
import { z } from 'zod';
import { IdSchema, LocaleSchema, resolveL10nString, type L10nString, type Locale } from '@/content-engine';
import { assignmentAction } from '@/features/submissions/assignment-action';
import { assertEnrollmentMembershipAccess, enrollmentBranch, membershipEligibleEnrollments } from '@/features/learning/membership-access';
import { databaseFailure, oneRecord, outlineItems, recordOf, recordsOf, type LearnerDatabase, type LearnerQuery } from '@/features/learning/shared';
import type { Actor } from '@/lib/permissions';
import { routes } from '@/lib/routes';
import { supabaseService } from '@/lib/supabase/server';
import type { CourseResult, CourseTask, CourseworkIdentity, LearningAnnouncement, LearningCalendar, LearningCalendarEvent } from './contracts';

export const CourseworkQuerySchema = z.object({ courseId: IdSchema.optional(), locale: LocaleSchema.default('vi') }).strict();
export const CalendarQuerySchema = CourseworkQuerySchema.extend({
  start: z.iso.datetime({ offset: true }), end: z.iso.datetime({ offset: true }),
}).refine(({ start, end }) => Date.parse(end) > Date.parse(start) && Date.parse(end) - Date.parse(start) <= 366 * 86400000,
  { message: 'Calendar range must be positive and at most 366 days', path: ['end'] });
type Query = { courseId?: string; locale?: Locale };
type CalendarQuery = Query & { start: string; end: string };
type Row = Record<string, unknown>;
type Context = { enrollment: Row; outline: Row; courseId: string; versionId: string; branchId: string | null; locale: Locale };
type Target = CourseworkIdentity & { kind: 'assignment' | 'exam'; grading: Row };

function text(value: unknown, locale: Locale, fallback: Locale): string {
  if (typeof value === 'string') return value;
  const map = recordOf(value);
  return map ? resolveL10nString(map as L10nString, locale, fallback) : '';
}
function number(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
function timestamp(value: unknown): string | null {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
}
function key(itemId: unknown, blockId: unknown): string { return JSON.stringify([itemId, blockId ?? null]); }
function targetKey(target: CourseworkIdentity): string { return key(target.itemId, target.blockId); }
function href(courseId: string, itemId: string, blockId: string | null): string {
  return `${routes.learner.courseItem(courseId, itemId)}${blockId ? `#${encodeURIComponent(blockId)}` : ''}`;
}

export type ActionTask = CourseTask & { actionable: boolean; startedAt?: string; closeAt?: string; openAt?: string };

const PAGE_SIZE = 500;
type PagedQuery = LearnerQuery & { range(from: number, to: number): LearnerQuery };

/** Always page in a stable order. Batching must not silently drop another course at a PostgREST row limit. */
async function pages(build: () => LearnerQuery, failure: string) {
  const rows: Row[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const result = await (build() as PagedQuery).range(offset, offset + PAGE_SIZE - 1);
    databaseFailure(result.error, failure);
    const page = recordsOf(result.data);
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

async function batched(ids: string[], build: (subset: string[]) => LearnerQuery, failure: string) {
  const rows: Row[] = [];
  // Bound encoded IN lists for both UUID pins and authored course IDs.
  for (let offset = 0; offset < ids.length; offset += 32) {
    const subset = ids.slice(offset, offset + 32);
    rows.push(...await pages(() => build(subset), failure));
  }
  return rows;
}

function matching(query: LearnerQuery, column: string, ids: string[]) {
  return ids.length === 1 ? query.eq(column, ids[0]) : query.in(column, ids);
}

function groupBy<T>(rows: T[], identify: (row: T) => unknown) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const id = identify(row);
    if (typeof id !== 'string') continue;
    const entries = groups.get(id);
    if (entries) entries.push(row);
    else groups.set(id, [row]);
  }
  return groups;
}

function actionFor(target: Target, history: Row[], status: string, time: number): Pick<ActionTask, 'actionable' | 'startedAt' | 'openAt' | 'closeAt'> {
  const row = history[0];
  if (target.kind === 'exam') {
    const exam = recordOf(target.grading.exam);
    const openAt = timestamp(exam?.openAt) ?? undefined;
    const closeAt = timestamp(exam?.closeAt) ?? undefined;
    const startedAt = timestamp(row?.started_at) ?? undefined;
    const deadline = timestamp(row?.deadline_at);
    // An attempt has its own timer. Only a new start uses the opening/closing window.
    const resume = status === 'in_progress' && !!startedAt && typeof row?.id === 'string'
      && (row.deadline_at == null || (deadline !== null && time <= Date.parse(deadline) + 30_000));
    const start = !row && Number(exam?.attemptsAllowed ?? 1) > 0
      && (exam?.openAt == null || !!openAt && time >= Date.parse(openAt))
      && (exam?.closeAt == null || !!closeAt && time < Date.parse(closeAt));
    return { actionable: !!exam && (resume || start), startedAt, openAt, closeAt };
  }
  if (!row) return { actionable: true };
  if (status !== 'changes_requested') return { actionable: false };
  const settings = recordOf(recordOf(target.grading.assignments)?.[target.blockId ?? target.itemId]);
  const policy = settings?.resubmission ?? 'until_approved';
  if (!settings || (policy !== 'once' && policy !== 'until_approved')) return { actionable: false };
  const submissions = history.map(entry => {
    const grade = oneRecord(entry.grades);
    return { submissionId: String(entry.id), attemptNo: Number(entry.attempt_no),
      grade: grade?.released === true ? { decision: String(grade.decision) } : undefined };
  });
  return { actionable: submissions.every(entry => Number.isSafeInteger(entry.attemptNo) && entry.attemptNo > 0)
    && assignmentAction(policy, submissions).action.allowed };
}

export function createCourseworkReadService(database: LearnerDatabase, now: () => Date = () => new Date()) {
  // React cache is request-local. Membership and historical record scope remain separate checks.
  const enrollmentsFor = cache(async (userId: string, courseId?: string) => {
    const rows = await pages(() => {
      const query = database.from('enrollments').select('course_id,course_version_id,status,branch_id,branch_scope_known')
        .eq('user_id', userId).in('status', ['active', 'completed']).order('course_id');
      return courseId ? query.eq('course_id', courseId) : query;
    }, 'Course enrollments could not be loaded');
    return rows.filter(row => typeof row.course_id === 'string' && typeof row.course_version_id === 'string'
      && ['active', 'completed'].includes(String(row.status)) && (!courseId || row.course_id === courseId));
  });

  function contexts(actor: Actor, query: Query, history = false) {
    return loadContexts(actor, query.courseId, query.locale ?? 'vi', history);
  }
  const loadContexts = cache(async (actor: Actor, courseId: string | undefined, locale: Locale, history: boolean): Promise<Context[]> => {
    let enrollments = await enrollmentsFor(actor.userId, courseId);
    // Results use the branch recorded on each attempt, never the current enrollment's branch.
    if (!history) {
      if (courseId && enrollments.length) await assertEnrollmentMembershipAccess(actor, enrollments[0], database);
      else enrollments = await membershipEligibleEnrollments(actor, enrollments, database);
    }
    const byCourse = new Map(enrollments.map(row => [row.course_id as string, row]));
    const versions = history
      ? await batched([...byCourse.keys()], ids => database.from('course_versions').select('id,course_id')
        .in('course_id', ids).order('id'), 'Historical course versions could not be loaded')
      : enrollments.map(row => ({ id: row.course_version_id, course_id: row.course_id }));
    const pins = new Map<string, string>();
    for (const version of versions) {
      if (typeof version.id === 'string' && typeof version.course_id === 'string' && byCourse.has(version.course_id)) {
        pins.set(version.id, version.course_id);
      }
    }
    const outlines = await batched([...pins.keys()], ids => database.from('course_version_outline')
      .select('version_id,course_id,outline,meta,default_language').in('version_id', ids).order('version_id'),
      'Course outlines could not be loaded');
    const byVersion = new Map(outlines.map(row => [row.version_id, row]));
    const output: Context[] = [];
    for (const [versionId, courseId] of pins) {
      const outline = byVersion.get(versionId);
      const enrollment = byCourse.get(courseId);
      if (!enrollment || !outline || outline.course_id !== courseId) continue;
      output.push({ enrollment, outline, courseId, versionId, branchId: history ? null : enrollmentBranch(enrollment), locale });
    }
    return output;
  });

  async function itemsFor(versions: string[]) {
    const rows = await batched(versions, ids => database.from('course_version_items')
      .select('version_id,item_id,kind,grading').in('version_id', ids).order('version_id').order('item_id'),
      'Pinned course tasks could not be loaded');
    return groupBy(rows, row => row.version_id);
  }

  async function attempts(actor: Actor, versions: string[], table: string, columns: string) {
    const rows = await batched(versions, ids => matching(database.from(table)
      .select('id,user_id,course_version_id,item_id,' + columns).eq('user_id', actor.userId), 'course_version_id', ids)
      .order('id'), 'Coursework history could not be loaded');
    return groupBy(rows.filter(row => row.user_id === actor.userId), row => row.course_version_id);
  }

  function targets(context: Context, rows: Row[]): Target[] {
    const items = new Map(rows.map(row => [row.item_id, row]));
    const fallback = context.outline.default_language === 'en' ? 'en' : 'vi';
    const courseTitle = text(recordOf(context.outline.meta)?.title, context.locale, fallback);
    return outlineItems(context.outline.outline).flatMap((item): Target[] => {
      const stored = items.get(item.id);
      const grading = recordOf(stored?.grading);
      if (!stored || !grading) return [];
      const base = { courseId: context.courseId, courseVersionId: context.versionId, branchId: context.branchId,
        itemId: item.id, title: text(item.title, context.locale, fallback), courseTitle };
      if (stored.kind === 'exam' && item.type === 'exam') return [{ ...base, blockId: null, kind: 'exam', grading,
        href: href(context.courseId, item.id, null) }];
      const assignments = recordOf(grading.assignments);
      if (!assignments || stored.kind !== item.type) return [];
      return Object.keys(assignments).flatMap((assignmentId): Target[] => {
        if (stored.kind === 'assignment' && assignmentId !== item.id) return [];
        if (stored.kind !== 'assignment' && stored.kind !== 'lesson') return [];
        const blockId = stored.kind === 'assignment' ? null : assignmentId;
        return [{ ...base, blockId, kind: 'assignment', grading, href: href(context.courseId, item.id, blockId) }];
      });
    });
  }

  async function schedules(list: Context[]) {
    const output = new Map<string, Map<string, string | null>>();
    for (const [branchId, scoped] of groupBy(list, context => context.branchId)) {
      const versions = scoped.map(context => context.versionId);
      const rows = await batched(versions, ids => matching(database.from('assignment_schedules')
        .select('course_version_id,branch_id,item_id,block_id,due_at').eq('branch_id', branchId), 'course_version_id', ids)
        .order('id'), 'Assignment schedules could not be loaded');
      for (const [version, entries] of groupBy(rows, row => row.course_version_id)) {
        if (!versions.includes(version)) continue;
        output.set(version, new Map(entries.filter(row => row.branch_id === branchId)
          .map(row => [key(row.item_id, row.block_id), timestamp(row.due_at)])));
      }
    }
    return output;
  }

  async function actionTasks(actor: Actor, query: Query = {}): Promise<ActionTask[]> {
    const output: ActionTask[] = [];
    const list = await contexts(actor, query);
    const versions = list.map(context => context.versionId);
    const [items, dates, submissions, exams] = await Promise.all([
      itemsFor(versions), schedules(list),
      attempts(actor, versions, 'assignment_submissions', 'block_id,status,attempt_no,late,grades(released,decision)'),
      attempts(actor, versions, 'exam_attempts', 'status,attempt_no,late,started_at,deadline_at'),
    ]);
    const time = now().getTime();
    for (const context of list) {
      const allTargets = targets(context, items.get(context.versionId) ?? []);
      const dueDates = dates.get(context.versionId);
      const byAssignment = groupBy(submissions.get(context.versionId) ?? [], entry => key(entry.item_id, entry.block_id));
      const byExam = groupBy(exams.get(context.versionId) ?? [], entry => entry.item_id);
      for (const target of allTargets) {
        const history = (target.kind === 'assignment' ? byAssignment.get(targetKey(target)) : byExam.get(target.itemId)) ?? [];
        history.sort((left, right) => Number(right.attempt_no) - Number(left.attempt_no));
        const row = history[0];
        const grade = oneRecord(row?.grades);
        const status = target.kind === 'assignment' && row && grade?.released !== true
          ? row.status === 'submitted' ? 'submitted' : 'in_review'
          : grade?.released === true && typeof grade.decision === 'string' ? grade.decision : typeof row?.status === 'string' ? row.status : 'not_started';
        const { grading: _grading, ...identity } = target;
        const action = actionFor(target, history, status, time);
        output.push({ ...identity, ...action, actionable: action.actionable && context.enrollment.status === 'active', id: `${context.versionId}:${targetKey(target)}`, status,
          dueAt: target.kind === 'assignment' ? dueDates?.get(targetKey(target)) ?? null : null,
          submissionId: typeof row?.id === 'string' ? row.id : null, late: typeof row?.late === 'boolean' ? row.late : null });
      }
    }
    // Preserve the full authorized set and its existing relative order in each group.
    // An active exam is a resume action; its attempt timer is not a schedule deadline.
    const activeExams = output.filter((task) => task.kind === 'exam' && task.status === 'in_progress');
    const otherTasks = output.filter((task) => task.kind !== 'exam' || task.status !== 'in_progress');
    return [...activeExams, ...otherTasks];
  }

  async function tasks(actor: Actor, query: Query = {}): Promise<CourseTask[]> {
    return (await actionTasks(actor, query)).map(({ actionable: _allowed, startedAt: _start,
      openAt: _open, closeAt: _close, ...task }) => task);
  }

  async function results(actor: Actor, query: Query = {}): Promise<CourseResult[]> {
    const output: CourseResult[] = [];
    const list = await contexts(actor, query, true);
    const versions = list.map(context => context.versionId);
    const scope = 'branch_id,branch_scope_known,submitted_at,';
    const [assignments, exams, quizzes] = await Promise.all([
      attempts(actor, versions, 'assignment_submissions', scope + 'block_id,grades(released,decision,total_points,max_points,passed,graded_at)'),
      attempts(actor, versions, 'exam_attempts', scope + 'status,points,max_points,percent,result_available_at,released_at,grading_snapshot'),
      attempts(actor, versions, 'quiz_attempts', scope + 'quiz_id,points,max_points,percent,passed'),
    ]);
    const owned = [...assignments.values(), ...exams.values(), ...quizzes.values()].flat();
    const [eligible, items] = await Promise.all([
      membershipEligibleEnrollments(actor, owned, database),
      // A quiz uses the original outline. Only recorded assignments and exams need their item definitions.
      itemsFor(versions.filter(version => assignments.has(version) || exams.has(version))),
    ]);
    const allowed = new Set(eligible);
    for (const context of list) {
      const allTargets = targets(context, items.get(context.versionId) ?? []);
      const byTarget = new Map(allTargets.map((target) => [targetKey(target), target]));
      for (const row of assignments.get(context.versionId) ?? []) {
        const target = byTarget.get(key(row.item_id, row.block_id));
        const grade = oneRecord(row.grades);
        if (!target || target.kind !== 'assignment' || grade?.released !== true || !allowed.has(row)) continue;
        add(row, target, 'assignment', grade.total_points, grade.max_points, null, grade.passed, grade.graded_at, grade.decision);
      }
      for (const row of exams.get(context.versionId) ?? []) {
        const target = byTarget.get(key(row.item_id, null));
        const settings = recordOf(recordOf(row.grading_snapshot)?.exam);
        const showScore = recordOf(settings?.review)?.showScore;
        const available = row.status === 'graded' && (timestamp(row.result_available_at) !== null
          || showScore === 'immediately' || (showScore === 'on_release' && timestamp(row.released_at) !== null));
        if (!target || target.kind !== 'exam' || !available || !allowed.has(row)) continue;
        add(row, target, 'exam', row.points, row.max_points, row.percent, null, row.result_available_at ?? row.submitted_at, row.status);
      }
      const fallback = context.outline.default_language === 'en' ? 'en' : 'vi';
      const outlined = new Map(outlineItems(context.outline.outline).map((item) => [item.id, item]));
      for (const row of quizzes.get(context.versionId) ?? []) {
        const item = typeof row.item_id === 'string' ? outlined.get(row.item_id) : undefined;
        if (!item || typeof row.quiz_id !== 'string' || !allowed.has(row)) continue;
        const identity = { courseId: context.courseId, courseVersionId: context.versionId, branchId: context.branchId,
          itemId: item.id, blockId: row.quiz_id, title: text(item.title, context.locale, fallback),
          courseTitle: text(recordOf(context.outline.meta)?.title, context.locale, fallback), href: href(context.courseId, item.id, row.quiz_id) };
        add(row, identity, 'quiz', row.points, row.max_points, row.percent, row.passed, row.submitted_at, 'recorded');
      }
    }
    return output.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
    function add(row: Row, target: CourseworkIdentity, kind: CourseResult['kind'], rawPoints: unknown, rawMax: unknown,
      rawPercent: unknown, passed: unknown, recorded: unknown, status: unknown) {
      const points = number(rawPoints), maxPoints = number(rawMax), recordedAt = timestamp(recorded);
      if (typeof row.id !== 'string' || points === null || maxPoints === null || !recordedAt) return;
      // Select only the identity: grading snapshots and draft feedback never leave the service.
      const { courseId, courseVersionId, itemId, blockId, title, courseTitle } = target;
      const branchId = row.branch_scope_known === true && typeof row.branch_id === 'string' ? row.branch_id : null;
      const recordPath = kind === 'exam'
        ? routes.learner.examReview(courseId, itemId, row.id)
        : kind === 'assignment' ? routes.learner.assignmentReview(courseId, itemId, row.id)
          : routes.learner.quizReview(courseId, itemId, row.id);
      const recordHref = `${recordPath}${blockId ? `#${encodeURIComponent(blockId)}` : ''}`;
      const feedbackOnly = kind === 'assignment' && maxPoints === 0;
      output.push({ id: row.id, courseId, courseVersionId, branchId, itemId, blockId, title, courseTitle, href: recordHref,
        kind, points: feedbackOnly ? null : points, maxPoints: feedbackOnly ? null : maxPoints,
        percent: number(rawPercent), passed: !feedbackOnly && typeof passed === 'boolean' ? passed : null,
        recordedAt, status: typeof status === 'string' ? status : 'recorded' });
    }
  }

  async function calendar(actor: Actor, query: CalendarQuery): Promise<LearningCalendar> {
    const parsed = CalendarQuerySchema.parse(query);
    const start = Date.parse(parsed.start), end = Date.parse(parsed.end);
    const events: LearningCalendarEvent[] = [];
    const list = await contexts(actor, parsed);
    const [items, dates] = await Promise.all([itemsFor(list.map(context => context.versionId)), schedules(list)]);
    for (const context of list) {
      const allTargets = targets(context, items.get(context.versionId) ?? []);
      const dueDates = dates.get(context.versionId);
      for (const target of allTargets) {
        const exam = recordOf(target.grading.exam);
        const dates: Array<[LearningCalendarEvent['kind'], unknown]> = target.kind === 'assignment'
          ? [['assignment_due', dueDates?.get(targetKey(target))]] : [['exam_open', exam?.openAt], ['exam_close', exam?.closeAt]];
        for (const [kind, date] of dates) {
          const at = timestamp(date);
          if (!at || Date.parse(at) < start || Date.parse(at) >= end) continue;
          const { grading: _grading, kind: _targetKind, ...identity } = target;
          events.push({ ...identity, id: `${context.versionId}:${targetKey(target)}:${kind}`, kind, at });
        }
      }
    }
    return { timeZone: 'Asia/Ho_Chi_Minh', events: events.sort((a, b) => a.at.localeCompare(b.at)) };
  }

  async function announcements(actor: Actor, query: Query = {}): Promise<LearningAnnouncement[]> {
    const output: LearningAnnouncement[] = [];
    for (const [branchId, scoped] of groupBy(await contexts(actor, query), context => context.branchId)) {
      const byCourse = new Map(scoped.map(context => [context.courseId, context]));
      const rows = await batched([...byCourse.keys()], ids => matching(database.from('teaching_announcements')
        .select('id,branch_id,course_id,title,body,published_at').eq('branch_id', branchId)
        .eq('status', 'published'), 'course_id', ids).order('id'), 'Course announcements could not be loaded');
      for (const row of rows) {
        const context = typeof row.course_id === 'string' ? byCourse.get(row.course_id) : null;
        if (!context || row.branch_id !== branchId) continue;
        const publishedAt = timestamp(row.published_at);
        if (typeof row.id !== 'string' || typeof row.title !== 'string' || typeof row.body !== 'string' || !publishedAt || Date.parse(publishedAt) > now().getTime()) continue;
        output.push({ id: row.id, branchId, courseId: context.courseId,
          courseTitle: text(recordOf(context.outline.meta)?.title, context.locale, context.outline.default_language === 'en' ? 'en' : 'vi'),
          title: row.title, body: row.body, publishedAt });
      }
    }
    return output.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  }
  return { tasks, actionTasks, results, calendar, announcements };
}
const service = cache(() => createCourseworkReadService(supabaseService() as unknown as LearnerDatabase));
export const listActionTasks = (actor: Actor, query: Query = {}) => service().actionTasks(actor, query);
export const listCourseTasks = (actor: Actor, query: Query = {}) => service().tasks(actor, query);
export const listCourseResults = (actor: Actor, query: Query = {}) => service().results(actor, query);
export const listLearningCalendar = (actor: Actor, query: CalendarQuery) => service().calendar(actor, query);
export const listLearningAnnouncements = (actor: Actor, query: Query = {}) => service().announcements(actor, query);
