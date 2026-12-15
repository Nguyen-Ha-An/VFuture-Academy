import 'server-only';

import { getTranslations } from 'next-intl/server';
import { nextAction } from '@/features/learner/next-action';
import type { ActionTask } from '@/features/coursework/service';
import { recentCertificate } from '@/features/learner/summary';
import { cache, Suspense } from 'react';

import { type Locale } from '@/content-engine';
import { localizedOutline } from '@/features/catalog/outline';
import { getCourse, type listCatalog, type listMyCourses } from '@/features/catalog/service';
import type { LearnerHomeSummary, LearningTarget } from '@/features/learner/summary';
import type { Actor } from '@/lib/permissions';
import { routes } from '@/lib/routes';
import { coursePartLabel, paceBand, prerequisiteLabels } from '../format';
import { TraceRail } from '../ui/TraceRail';
import { learnerActivitySeries } from './activity.server';
import { LearnerDashboardView, TodayAnnouncements, TodayResults, TodayCertificate } from './LearnerDashboardView';
import { dashboardTasks, dashboardResults, dashboardAnnouncements } from './canvas-read.server';
import { type BenchCourseRow, type BenchProgress, type DashboardResume, type LearnerDashboardData } from './model';

type CatalogCourse = Awaited<ReturnType<typeof listCatalog>>[number] | Awaited<ReturnType<typeof listMyCourses>>[number];
type CourseOverview = Awaited<ReturnType<typeof getCourse>>;
type CourseDetail = Pick<CourseOverview, 'id' | 'outline'> & {
  enrollment: { enrolledAt: unknown } | null;
  progress: Pick<CourseOverview['progress'], 'completedItems' | 'totalItems'>;
};
type OutlineItem = CourseDetail['outline']['modules'][number]['items'][number];

const COMPLETION_STRIP_MS = 7 * 86_400_000;

/** Shared by the Trace Rail and the XP readout so the page issues one xp_events query. */
const activityFor = cache(async (userId: string) => {
  const t = await getTranslations('bench.learner.trace');
  return learnerActivitySeries(userId, {
    points: points => t('points', { points }),
    kind: kind => (['exam_passed', 'assignment_approved', 'course_completed'].includes(kind) ? t(`kinds.${kind}` as 'kinds.exam_passed') : kind),
  });
});

// The dashboard needs only item positions and progress counts. The full course
// loader remains the fallback for a missing pin, failed fact read or older summary.
async function courseDetails(actor: Actor, courseIds: string[], locale: Locale, catalog: Map<string, CatalogCourse>,
  progress: LearnerHomeSummary['progressByVersion']) {
  const results = await Promise.allSettled(courseIds.map(async (id): Promise<CourseDetail> => {
    const course = catalog.get(id);
    if (progress && course && 'outline' in course && course.enrollment.status === 'active'
      && course.enrollment.courseVersionId === course.versionId) {
      const counts = progress.get(course.enrollment.courseVersionId);
      if (counts?.courseId === id) {
        return { id, enrollment: course.enrollment, progress: counts,
          outline: localizedOutline(course.outline, locale, course.defaultLocale, {}) };
      }
    }
    return getCourse(actor, id, locale);
  }));
  return new Map(courseIds.map((id, index) => {
    const result = results[index];
    if (result.status === 'rejected') console.error('[learner bench] course progress unavailable', id);
    return [id, result.status === 'fulfilled' ? result.value : null] as const;
  }));
}

function locate(detail: CourseDetail | null | undefined, itemId: string) {
  if (!detail) return null;
  for (const [moduleIndex, courseModule] of detail.outline.modules.entries()) {
    const itemIndex = courseModule.items.findIndex(item => item.id === itemId);
    if (itemIndex >= 0) return { moduleIndex, itemIndex, item: courseModule.items[itemIndex] };
  }
  return null;
}

function nextItem(detail: CourseDetail | null | undefined): OutlineItem | null {
  if (!detail) return null;
  const items = detail.outline.modules.flatMap(courseModule => courseModule.items);
  return items.find(item => item.required && item.status !== 'completed') ?? items.find(item => item.status !== 'completed') ?? null;
}

function progressOf(detail: CourseDetail | null | undefined, exam: LearnerHomeSummary['upcomingExam'], now: Date): BenchProgress | null {
  if (!detail) return null;
  // A band only for a real schedule: the enrolment start to this course's exam deadline.
  const due = exam && exam.courseId === detail.id ? exam.closeAt : null;
  const enrolledAt = typeof detail.enrollment?.enrolledAt === 'string' ? detail.enrollment.enrolledAt : null;
  return { completed: detail.progress.completedItems, total: detail.progress.totalItems, band: paceBand(enrolledAt, due, now), due };
}

export async function buildDashboardData({ actor, locale, summary, catalog, name, tasks, now = new Date() }: { tasks?: ActionTask[] | null; actor: Actor; locale: Locale; summary: LearnerHomeSummary; catalog: CatalogCourse[]; name: string; now?: Date }): Promise<LearnerDashboardData> {
  const [t, enums] = await Promise.all([getTranslations('bench.learner.dashboard'), getTranslations('learner.enums')]);
  const active = catalog.filter(course => course.enrollment?.status === 'active').slice(0, 3);
  const hasCompleted = catalog.some(course => course.enrollment?.status === 'completed');
  const byId = new Map(catalog.map(course => [course.id, course]));
  const pins = new Map(catalog.filter(course => course.enrollment?.status === 'active').map(course => [course.id, course.enrollment?.courseVersionId]));
  const items = summary.actionItems?.filter(item => pins.get(item.courseId) === item.versionId);
  const action = items ? nextAction(items, tasks ?? null, now) : null;
  const target: LearningTarget | null = action ? {
    courseId: action.courseId, itemId: action.itemId, kind: action.kind, courseTitle: action.courseTitle,
    itemTitle: action.title, attemptId: action.attemptId,
  } : items ? null : summary.continueLearning ?? summary.nextRequired;
  const ids = [...new Set([...(target ? [target.courseId] : []), ...active.map(course => course.id)])];
  const details = ids.length ? await courseDetails(actor, ids, locale, byId, items ? summary.progressByVersion : undefined) : new Map<string, CourseDetail | null>();
  const partOf = (courseId: string) => coursePartLabel(byId.get(courseId) ?? {});
  const code = (item: OutlineItem, moduleIndex: number, itemIndex: number) => item.type === 'lesson' ? `L${moduleIndex + 1}.${itemIndex + 1}` : t(item.type === 'exam' ? 'nextExam' : 'nextAssignment');

  const courses: BenchCourseRow[] = active.map(course => {
    const detail = details.get(course.id);
    const perCourse = items && nextAction(items.filter(item => item.courseId === course.id), tasks ?? null, now);
    const next = items ? perCourse && locate(detail, perCourse.itemId)?.item : nextItem(detail);
    const where = next ? locate(detail, next.id) : null;
    const sub = [
      detail ? t('items', { count: detail.progress.totalItems }) : null,
      course.estimatedMinutes ? t('minutes', { count: course.estimatedMinutes }) : null,
      enums(`level.${course.level}` as 'level.foundation'),
    ].filter(Boolean).join(' · ');
    return {
      id: course.id,
      title: course.title,
      part: coursePartLabel(course),
      dependsOn: prerequisiteLabels(course, catalog),
      href: routes.learner.course(course.id),
      sub,
      progress: progressOf(detail, summary.upcomingExam, now),
      next: next && where ? { code: code(next, where.moduleIndex, where.itemIndex), title: perCourse?.title ?? next.title, href: perCourse?.href ?? routes.learner.courseItem(course.id, next.id) } : null,
    };
  });

  const resumeFor = (courseId: string, courseTitle: string, itemId: string, itemTitle: string,
    kind?: LearningTarget['kind'], attemptId?: string): DashboardResume => {
    const detail = details.get(courseId);
    const where = locate(detail, itemId);
    return {
      title: itemTitle,
      href: action?.href ?? routes.learner.courseItem(courseId, itemId),
      reason: action?.reason, dueAt: action?.dueAt,
      courseTitle,
      part: partOf(courseId),
      itemId,
      ...(kind ? { kind } : {}),
      ...(kind === 'exam' && attemptId ? { attemptId } : {}),
      position: where ? `M${where.moduleIndex + 1} · ${code(where.item, where.moduleIndex, where.itemIndex)}` : undefined,
      minutes: where && typeof where.item.estimatedMinutes === 'number' ? where.item.estimatedMinutes : undefined,
      progress: progressOf(detail, summary.upcomingExam, now),
    };
  };
  // All caught up on required work: the anchor becomes the next unstarted (optional) item.
  const optional = target || items ? null : active.map(course => ({ course, item: nextItem(details.get(course.id)) })).find(entry => entry.item);
  const resume = target
    ? resumeFor(target.courseId, target.courseTitle, target.itemId, target.itemTitle, target.kind, target.attemptId)
    : optional?.item ? resumeFor(optional.course.id, optional.course.title, optional.item.id, optional.item.title,
      optional.item.type === 'exam' ? 'exam' : optional.item.type === 'assignment' ? 'assignment' : 'lesson') : null;

  const certificate = [...summary.rewards.certificates]
    .filter(entry => { const at = Date.parse(entry.issuedAt); return Number.isFinite(at) && now.getTime() - at >= 0 && now.getTime() - at <= COMPLETION_STRIP_MS; })
    .sort((left, right) => Date.parse(right.issuedAt) - Date.parse(left.issuedAt))[0];
  const exam = summary.upcomingExam ?? tasks?.filter(task => task.kind === 'exam'
    && pins.get(task.courseId) === task.courseVersionId && task.status === 'not_started'
    && (task.openAt || task.closeAt) && (!task.closeAt || Date.parse(task.closeAt) > now.getTime()))
    .sort((a,b) => Date.parse(a.openAt ?? a.closeAt!) - Date.parse(b.openAt ?? b.closeAt!))
    .map(task => ({ ...task, itemTitle: task.title, openAt: task.openAt ?? null, closeAt: task.closeAt ?? null }))[0];
  const feedback = summary.feedback;

  return {
    now,
    name,
    state: resume ? 'resume' : active.length ? 'caught-up' : hasCompleted ? 'completed' : 'first-run',
    resume,
    courses,
    exam: exam ? { title: exam.itemTitle, courseTitle: exam.courseTitle, part: partOf(exam.courseId), href: routes.learner.courseItem(exam.courseId, exam.itemId), openAt: exam.openAt, closeAt: exam.closeAt } : null,
    feedback: feedback ? { title: feedback.itemTitle, courseTitle: feedback.courseTitle, href: feedback.submissionId
        ? routes.learner.assignmentReview(feedback.courseId, feedback.itemId, feedback.submissionId) + (feedback.blockId ? '#' + encodeURIComponent(feedback.blockId) : '')
        : routes.learner.courseItem(feedback.courseId, feedback.itemId), decision: feedback.decision, message: feedback.message, at: feedback.at } : null,
    completion: certificate ? { courseTitle: certificate.courseTitle || byId.get(certificate.courseId)?.title || certificate.courseId, part: partOf(certificate.courseId) } : null,
  };
}

/** The learner Trace Rail on its own, for /app/profile (spec section 8). */
export async function LearnerActivityTrace({ userId }: { userId: string }) {
  const series = await activityFor(userId);
  return <TraceRail days={series.days} events={series.events} kind="learner" />;
}

type DashboardProps = { actor: Actor; locale: Locale; summary: LearnerHomeSummary; catalog: CatalogCourse[]; name: string; now?: Date };

async function ResultsSlot({ read }: { read: ReturnType<typeof dashboardResults> }) {
  return <TodayResults results={await read} />;
}

async function AnnouncementsSlot({ read }: { read: ReturnType<typeof dashboardAnnouncements> }) {
  return <TodayAnnouncements announcements={await read} />;
}

async function CertificateSlot({ actor, locale, now, catalog }: Pick<DashboardProps, 'actor' | 'locale' | 'catalog'> & { now: Date }) {
  try {
    const recent = await recentCertificate(actor, locale, now);
    if (!recent) return null;
    const course = catalog.find(row => row.id === recent.id);
    return <TodayCertificate completion={{ courseTitle: recent.title || course?.title || recent.id, part: coursePartLabel(course ?? {}) }} />;
  } catch {
    console.error('[learner dashboard] certificate unavailable');
    return null;
  }
}

/** Only the eligible work and course activity determine the first action. */
export async function LearnerDashboardBench({ actor, locale, summary, catalog, name, now = new Date() }: DashboardProps) {
  const tasksRead = dashboardTasks(actor, locale);
  const results = dashboardResults(actor, locale);
  const announcements = dashboardAnnouncements(actor, locale);
  const tasks = await tasksRead;
  const data = await buildDashboardData({ actor, locale, summary, catalog, name, tasks, now });
  const pending = <div className="today-loading" aria-busy="true" />;
  return <LearnerDashboardView data={data} tasks={tasks}
    resultsSlot={<Suspense fallback={pending}><ResultsSlot read={results} /></Suspense>}
    announcementsSlot={<Suspense fallback={pending}><AnnouncementsSlot read={announcements} /></Suspense>}
    certificateSlot={<Suspense fallback={null}><CertificateSlot actor={actor} locale={locale} now={now} catalog={catalog} /></Suspense>} />;
}
