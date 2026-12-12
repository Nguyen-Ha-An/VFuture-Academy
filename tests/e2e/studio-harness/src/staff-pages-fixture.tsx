import { useEffect, useState } from 'react';
import data from './studio-content-data.json';
import type { CourseRow } from '../../../../src/features/studio/courses-data';
import type { StudioHomeData } from '../../../../src/features/studio/home-data';
import { CoursesView } from '../../../../src/features/studio/ui/CoursesView';
import { StudioHomeView } from '../../../../src/features/studio/ui/StudioHomeView';
import { MediaLibraryView } from '../../../../src/features/studio/ui/content/MediaLibraryView';
import type { MediaAssetWithUsages } from '../../../../src/features/studio/ui/MediaLibrary';
import type { GradingQueueItem, GradingQueueFilter } from '../../../../src/features/grading/queue';
import { workbenchHref } from '../../../../src/features/grading/queue-navigation';
import { GradingHomeView } from '../../../../src/features/grading/ui/GradingHomeView';
import { GradingOperations } from '../../../../src/features/instructor-grading/GradingOperations';
import type { QueueTitles } from '../../../../src/features/instructor-grading/SubmissionsWorkspace';
import type { AssignmentMetadata, ExamOption } from '../../../../src/features/instructor-grading/types';
import { GradingFixture, type QueueWorkbenchFixture } from './grading-fixture';

/**
 * Browser-harness-only page fixtures for the Catmin page views (studio home, courses, media,
 * grading home and queue). Every value is plain data, as the server pages pass it; the fetch
 * stubs below answer only this harness and never reach a real server.
 */

/** Relative to the real clock, so feeds and waiting times read naturally whenever the harness runs. */
const NOW = new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString();
const DAY = 86_400_000;
const daysAgo = (days: number, hours = 0) => new Date(Date.parse(NOW) - days * DAY - hours * 3_600_000).toISOString();

const PEOPLE = [
  'Nguyễn Minh Anh', 'Trần Gia Bảo', 'Lê Thu Hà', 'Phạm Quốc Huy', 'Hoàng Ngọc Diệp', 'Vũ Đức Thắng', 'Đặng Thảo Vy',
  'Bùi Khánh Linh', 'Đỗ Hải Nam', 'Ngô Phương Thảo', 'Dương Tuấn Kiệt', 'Lý Mỹ Duyên', 'Hồ Thanh Tùng', 'Mai Anh Thư',
];
const COURSE_TITLES = [
  'Python cơ bản', 'Nền tảng trí tuệ nhân tạo', 'Tư duy thiết kế', 'Khoa học dữ liệu nhập môn', 'Lập trình web với React',
  'Toán rời rạc ứng dụng', 'Kỹ năng thuyết trình', 'Tiếng Anh học thuật', 'Robot và vi điều khiển', 'An toàn thông tin số',
  'Thống kê cho người mới', 'Thiết kế trò chơi', 'Kinh tế học vi mô', 'Sáng tạo nội dung số', 'Vật lý qua thí nghiệm',
  'Lịch sử khoa học', 'Học máy thực hành',
];

/* ------------------------------------------------------------------ /studio */

export const STUDIO_HOME: StudioHomeData = {
  content: {
    state: 'ready',
    drafts: [
      { key: 'course:minimal', title: 'Khóa học tối giản', contentType: 'course', href: '/studio/courses/minimal', date: daysAgo(0, 3) },
      { key: 'project:demo', title: data.project.title.vi, contentType: 'project', href: `/studio/projects/${data.project.id}`, date: daysAgo(1) },
    ],
    changes: [
      { key: 'resource:demo', title: data.resource.title.vi, contentType: 'resource', href: `/studio/resources/${data.resource.id}`, date: daysAgo(2) },
    ],
  },
  reviews: {
    state: 'ready',
    waiting: [
      { key: 'fixture-review-1', title: 'Khóa học tối giản', contentType: 'course', href: '/studio/reviews/fixture-review-1?returnTo=%2Fstudio%2Freviews%3Fstatus%3Dpending', date: daysAgo(4, 2) },
      { key: 'fixture-review-2', title: data.resource.title.vi, contentType: 'resource', href: '/studio/reviews/fixture-review-2?returnTo=%2Fstudio%2Freviews%3Fstatus%3Dpending', date: daysAgo(3, 5) },
    ],
  },
};

export function StudioHomeFixture() {
  return <StudioHomeView data={STUDIO_HOME} />;
}

/* ---------------------------------------------------------- /studio/courses */

const COURSE_STAGES: Array<Pick<CourseRow, 'status' | 'reviewStatus' | 'stage'>> = [
  { status: 'published', reviewStatus: 'published', stage: 'published' },
  { status: 'draft', reviewStatus: null, stage: 'draft' },
  { status: 'draft', reviewStatus: 'pending', stage: 'in_review' },
  { status: 'published', reviewStatus: 'changes_requested', stage: 'changes_requested' },
  { status: 'draft', reviewStatus: 'approved', stage: 'approved' },
  { status: 'archived', reviewStatus: null, stage: 'archived' },
];

/** 34 courses: more than one 20-row page, so the footer pages with an honest total. */
export const COURSE_ROWS: CourseRow[] = Array.from({ length: 34 }, (_, index) => {
  const base = COURSE_TITLES[index % COURSE_TITLES.length]!;
  const round = Math.floor(index / COURSE_TITLES.length);
  return {
    id: index === 0 ? 'minimal' : `khoa-hoc-${index + 1}`,
    ...COURSE_STAGES[index % COURSE_STAGES.length]!,
    title: index === 0 ? 'Khóa học tối giản' : round ? `${base} (khóa ${round + 1})` : base,
    version: index % COURSE_STAGES.length === 1 ? null : 1 + (index % 4),
    updatedAt: daysAgo(index % 20, index % 7),
    owner: index % 5 === 4 ? 'ANS · Hà Nội' : null,
  };
});

export function CoursesListFixture() {
  return <CoursesView rows={COURSE_ROWS} reviews="ready" canCreate />;
}

/* ------------------------------------------------------------ /studio/media */

const MEDIA: Array<[string, string, number, boolean]> = [
  ['so-do-mang-no-ron.png', 'image/png', 184_320, true],
  ['anh-bia-python-co-ban.jpg', 'image/jpeg', 402_113, true],
  ['bai-giang-tu-duy-thiet-ke.pdf', 'application/pdf', 2_310_442, false],
  ['thi-nghiem-con-lac.mp4', 'video/mp4', 18_402_118, true],
  ['phat-am-tieng-anh.mp3', 'audio/mpeg', 3_120_774, false],
  ['bieu-do-thong-ke.png', 'image/png', 96_222, false],
  ['robot-arduino.jpg', 'image/jpeg', 512_900, true],
  ['phieu-bai-tap-toan.pdf', 'application/pdf', 812_004, true],
  ['giao-dien-react.png', 'image/png', 233_510, true],
  ['ban-do-lich-su-khoa-hoc.jpg', 'image/jpeg', 1_004_883, false],
  ['huong-dan-an-toan-so.pdf', 'application/pdf', 640_000, true],
  ['nhac-nen-thuyet-trinh.mp3', 'audio/mpeg', 2_048_000, true],
];

export const MEDIA_ASSETS: MediaAssetWithUsages[] = MEDIA.map(([filename, mime, sizeBytes, hasAlt], index) => ({
  id: `asset_${String(index + 1).padStart(4, '0')}`,
  mime,
  sizeBytes,
  width: mime.startsWith('image/') ? 1600 : null,
  height: mime.startsWith('image/') ? 900 : null,
  filename,
  alt: hasAlt ? { vi: `Hình minh họa: ${filename.replace(/\.[a-z0-9]+$/, '').replaceAll('-', ' ')}`, en: `Illustration: ${filename}` } : { vi: '', en: '' },
  createdAt: daysAgo(index * 2, 3),
  usages: index % 3 === 0 ? [{ source: 'version', courseId: 'python-co-ban', itemId: 'bai-tap-vong-lap', version: 2 }] : index % 4 === 1 ? [{ source: 'resource', resourceId: 'huong-dan-hoc-tap' }] : [],
}));

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify({ data }), { status, headers: { 'Content-Type': 'application/json' } });
}

/** Installs local answers for the given fetch routes while the fixture is mounted. */
function useFetchStub(handler: (url: URL, init?: RequestInit) => Response | Promise<Response> | undefined) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const original = window.fetch;
    window.fetch = async (input, init) => {
      const url = new URL(String(input instanceof Request ? input.url : input), location.origin);
      return (await handler(url, init)) ?? original(input, init);
    };
    setReady(true);
    return () => { window.fetch = original; };
  // The handler is a module-level closure per fixture; installing it once is intended.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return ready;
}

export function MediaFixture() {
  const ready = useFetchStub((url, init) => {
    if (url.pathname.includes('/workflow')) {
      const id = url.pathname.split('/').at(-2) ?? 'asset_0001';
      return jsonResponse({ content: { contentType: 'media_asset', contentId: id, revisionKey: 'rev-1', status: 'draft', publishedRevisionKey: null }, activeReview: null, publication: null, actions: { requestReview: true, withdrawReview: false, approveAndPublish: false, mutate: true } });
    }
    const match = /\/api\/v1\/studio\/media\/([^/]+)$/.exec(url.pathname);
    if (match) {
      const asset = MEDIA_ASSETS.find((entry) => entry.id === decodeURIComponent(match[1]!));
      if (init?.method === 'PUT') return jsonResponse({ id: asset?.id, alt: JSON.parse(String(init.body)).alt, revisionKey: 'rev-2' });
      return jsonResponse({ id: asset?.id, alt: asset?.alt ?? { vi: '', en: '' }, revisionKey: 'rev-1' });
    }
    return undefined;
  });
  return ready ? <MediaLibraryView assets={MEDIA_ASSETS} initialAssetId={new URLSearchParams(location.search).get('id') ?? undefined} recoveryKeyPrefix="harness-media" /> : null;
}

/* ----------------------------------------------------------------- /grading */

const GRADING_COURSES = [
  { courseId: 'python-co-ban', title: 'Python cơ bản', versionId: '11111111-1111-4111-8111-111111111111', items: [['bai-tap-vong-lap', 'Bài tập vòng lặp'], ['du-an-cuoi-khoa', 'Dự án cuối khóa']] },
  { courseId: 'tu-duy-thiet-ke', title: 'Tư duy thiết kế', versionId: '22222222-2222-4222-8222-222222222222', items: [['phong-van-nguoi-dung', 'Phỏng vấn người dùng'], ['nguyen-mau-giay', 'Nguyên mẫu giấy']] },
  { courseId: 'khoa-hoc-du-lieu', title: 'Khoa học dữ liệu nhập môn', versionId: '33333333-3333-4333-8333-333333333333', items: [['lam-sach-du-lieu', 'Làm sạch dữ liệu']] },
] as const;

const ASSIGNMENTS: AssignmentMetadata[] = GRADING_COURSES.flatMap((course) => course.items.map(([itemId, itemTitle]) => ({
  courseId: course.courseId,
  courseTitle: course.title,
  courseVersionId: course.versionId,
  itemId,
  itemTitle,
  assignmentId: itemId,
  rubric: { criteria: [{ id: 'quality', name: { vi: 'Chất lượng', en: 'Quality' }, maxPoints: 4 }, { id: 'clarity', name: { vi: 'Trình bày', en: 'Clarity' }, maxPoints: 4 }] },
})));

const EXAMS: ExamOption[] = [{ courseId: 'python-co-ban', courseTitle: 'Python cơ bản', courseVersionId: GRADING_COURSES[0].versionId, version: 1, itemId: 'kiem-tra-giua-ky', itemTitle: 'Kiểm tra giữa kỳ' }];

export const QUEUE_TITLES: QueueTitles = Object.fromEntries(GRADING_COURSES.map((course) => [course.versionId, { courseTitle: course.title, items: Object.fromEntries(course.items) }]));

const RESPONSES = [
  'Em dùng vòng lặp for để duyệt danh sách điểm và tính trung bình, sau đó in ra các bạn đạt trên 8 điểm.',
  'Nhóm em phỏng vấn 5 bạn học sinh lớp 10 về thói quen học buổi tối và rút ra 3 vấn đề chính.',
  'Bộ dữ liệu có 12% giá trị thiếu ở cột tuổi; em thay bằng trung vị theo từng lớp.',
];

/** 62 assignments. A manual exam is added between the first two below. */
export const QUEUE_SUBMISSIONS = Array.from({ length: 62 }, (_, index) => {
  const assignment = ASSIGNMENTS[index % ASSIGNMENTS.length]!;
  return {
    id: `sub-${String(index + 1).padStart(3, '0')}`,
    userId: `learner-${index % PEOPLE.length}`,
    learnerName: PEOPLE[index % PEOPLE.length]!,
    branchId: 'school',
    courseVersionId: assignment.courseVersionId,
    itemId: assignment.itemId,
    blockId: assignment.assignmentId,
    assignmentId: assignment.assignmentId,
    attemptNo: 1 + (index % 3 === 2 ? 1 : 0),
    status: index % 9 === 4 ? 'in_review' : 'submitted',
    submittedAt: new Date(Date.parse(NOW) - (62 - index) * 3 * 3_600_000).toISOString(),
    payload: { text: RESPONSES[index % RESPONSES.length] },
    files: [],
  };
});

const workload: GradingQueueItem[] = QUEUE_SUBMISSIONS.map((submission, index) => {
  const assignment = ASSIGNMENTS[index % ASSIGNMENTS.length]!;
  return {
    ...submission, kind: 'assignment', status: submission.status === 'in_review' ? 'in_review' : 'submitted',
    branchName: 'VFuture school', courseId: assignment.courseId, courseTitle: assignment.courseTitle,
    itemTitle: assignment.itemTitle, assessmentId: assignment.assignmentId, version: 1, late: false,
  };
});
workload.splice(1, 0, {
  ...EXAMS[0]!, kind: 'exam', id: 'fixture-attempt', learnerName: 'Fixture learner', attemptNo: 1,
  assessmentId: EXAMS[0]!.itemId, branchName: 'VFuture school', branchId: 'school', status: 'pending_manual',
  submittedAt: new Date(Date.parse(workload[0]!.submittedAt) + 60000).toISOString(), late: false,
});

function matches(params: URLSearchParams) {
  return workload.filter(item =>
    (['kind', 'courseId', 'courseVersionId', 'itemId', 'assessmentId', 'branchId'] as const)
      .every(key => !params.has(key) || params.get(key) === item[key])
    && ['pending', 'all', item.status].includes(params.get('status') ?? 'pending'));
}

function nextQueueHref(id: string) {
  const back = new URLSearchParams(location.search).get('back') ?? '/grading/queue';
  const rows = matches(new URL(back, location.origin).searchParams);
  const index = rows.findIndex(item => item.id === id);
  return index >= 0 && rows[index + 1] ? workbenchHref(rows[index + 1]!, back) : null;
}

export function queueSubmission(id: string) {
  const submission = QUEUE_SUBMISSIONS.find((entry) => entry.id === id);
  if (!submission) return null;
  const course = GRADING_COURSES.find((entry) => entry.versionId === submission.courseVersionId)!;
  return { submission, titles: { course: course.title, item: QUEUE_TITLES[course.versionId]!.items[submission.itemId] ?? null } };
}

export function GradingQueueFixture() {
  const params = new URLSearchParams(location.search);
  const filter = Object.fromEntries([...params].filter(([key]) =>
    ['branchId', 'kind', 'courseId', 'courseVersionId', 'assessmentId', 'itemId', 'cursor', 'status'].includes(key))) as GradingQueueFilter;
  const ready = useFetchStub(url => {
    if (url.pathname !== '/api/v1/grading/queue') return undefined;
    const rows = matches(url.searchParams);
    const start = Number(url.searchParams.get('cursor') ?? 0);
    return jsonResponse({
      items: rows.slice(start, start + 50), options: workload, total: rows.length,
      previousCursor: start > 0 ? '' : null, nextCursor: rows.length > start + 50 ? String(start + 50) : null,
    });
  });
  return ready ? <GradingOperations actorId="fixture-grader" scope="branch:school" fixedSchool={{ id: 'school', name: 'VFuture school' }}
    filter={filter} back={params.get('back')} /> : null;
}

export function GradingHomeFixture() {
  return <GradingHomeView workload={{ items: workload.slice(0, 5), summary: { pending: 63, completed: 2, exams: 1, assignments: 62 } }} />;
}

/** `/grading/assignments/sub-…`: the workbench for a queue fixture submission, with its titles and "Next in queue". */
export function QueuedWorkbenchFixture({ id }: { id: string }) {
  const [queued] = useState<QueueWorkbenchFixture | null>(() => {
    const found = queueSubmission(id);
    return found ? { submission: found.submission, titles: found.titles, nextHref: nextQueueHref(id) } : null;
  });
  return <GradingFixture kind="assignments" queued={queued} />;
}
