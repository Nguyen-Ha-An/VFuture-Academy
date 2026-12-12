import Link from 'next/link';
import { forbidden, redirect } from 'next/navigation';
import { getLocale } from 'next-intl/server';
import { loginDestination } from '@/lib/auth';
import { can, getActor } from '@/lib/permissions';
import { routes, withQuery } from '@/lib/routes';
import { actorScopes, canEnter } from '@/lib/workspace-admission';
import { STAFF_WORKSPACES } from '@/lib/workspaces';
import { staffQuickStartHref } from '@/features/workspace/ui/StaffQuickStartLink';

const guide = {
  en: {
    title: 'Staff quick start',
    intro: 'Check the scope at the top of your workspace before doing any of these tasks. Choose Central for shared content or your school for school work.',
    sections: [
      {
        title: 'Create and publish a course', link: 'Open Studio courses', href: routes.studio.courses(), workspace: 'studio',
        steps: [
          'In Studio → Courses → New course, check who can edit and who can learn. In Central, choose All Academy learners or Selected schools. A global course may appear in the public catalog after publication.',
          'For a school-owned course, switch the Studio scope to your school before creating or importing it. The draft is owned by that school and its audience is limited to its learners. Central imports use the audience in the course document.',
          'Save and preview the draft, then submit it for review. A Central Reviewer opens Studio → Reviews, checks the audience and content, and publishes or requests changes.',
          'If an older school draft has the wrong audience, open its course manifest and set access to scope “branches” with only the owning school ID in branchIds. Save and submit the corrected version for review.',
        ],
      },
      {
        title: 'Assign teachers', link: 'Open Schools', href: routes.admin.branches(), workspace: 'admin',
        steps: [
          'As a School Admin, open Administration → Schools, select your school, then choose Manage teachers.',
          'Choose the course, select one primary teacher and any assistants, and save. Teachers must have an active membership and teaching access at that school.',
          'Assign the same shared course separately at each school. If a teacher cannot see the course in grading, check their course assignment and Teacher permissions for that school.',
        ],
      },
      {
        title: 'Grade learner work', link: 'Open grading queue', href: routes.grading.queue(), workspace: 'grading',
        steps: [
          'Open Teaching → Grading. Choose a school, course or type to filter the oldest waiting work. Review the learner, attempt, and rubric or questions.',
          'Enter scores and feedback. Save draft keeps them private. Complete grading shares the result with the learner and locks it in the workbench. For assignments, select Request changes if the learner should revise their work.',
          'Manage exam answer review separately in Assignments & exams. If a completed grade needs a correction, send the school lead the course, assessment, and attempt details.',
          'If the queue is empty, check the school and filters. Ask your School Admin to confirm your course assignment if the course is missing.',
        ],
      },
    ],
  },
  vi: {
    title: 'Hướng dẫn nhanh cho nhân sự',
    intro: 'Kiểm tra phạm vi ở đầu không gian làm việc trước khi thao tác. Chọn Trung tâm để quản lý nội dung dùng chung hoặc chọn trường của bạn để làm việc tại trường.',
    sections: [
      {
        title: 'Tạo và xuất bản khóa học', link: 'Mở Khóa học trong Studio', href: routes.studio.courses(), workspace: 'studio',
        steps: [
          'Vào Studio → Khóa học → Khóa học mới. Kiểm tra ai có thể chỉnh sửa và ai có thể học. Ở phạm vi Trung tâm, chọn Tất cả học viên Academy hoặc Các trường được chọn. Khóa học toàn hệ thống đủ điều kiện có thể xuất hiện trong danh mục công khai sau khi xuất bản.',
          'Để tạo khóa học do trường quản lý, chuyển phạm vi Studio sang trường của bạn trước khi tạo hoặc nhập khóa học. Bản nháp thuộc trường đó và chỉ dành cho học viên của trường. Khi nhập ở phạm vi Trung tâm, đối tượng học được lấy từ tài liệu khóa học.',
          'Lưu và xem trước bản nháp, rồi gửi duyệt. Người duyệt Trung tâm mở Studio → Duyệt nội dung, kiểm tra nội dung và đối tượng học, sau đó xuất bản hoặc yêu cầu chỉnh sửa.',
          'Nếu bản nháp cũ của trường có đối tượng học sai, mở tệp cấu hình khóa học. Đặt scope trong access thành “branches” và chỉ giữ mã trường sở hữu trong branchIds. Lưu rồi gửi duyệt lại.',
        ],
      },
      {
        title: 'Phân công giáo viên', link: 'Mở danh sách trường', href: routes.admin.branches(), workspace: 'admin',
        steps: [
          'Với vai trò Quản trị viên trường, mở Quản trị → Trường, chọn trường rồi chọn Phân công giáo viên.',
          'Chọn khóa học, chọn một giáo viên phụ trách và thêm trợ giảng nếu cần, sau đó lưu. Giáo viên cần có tư cách thành viên đang hoạt động và quyền giảng dạy tại trường.',
          'Phân công riêng cho từng trường dùng chung một khóa học. Nếu giáo viên không thấy khóa học trong khu vực chấm bài, hãy kiểm tra phân công và quyền Giáo viên tại trường đó.',
        ],
      },
      {
        title: 'Chấm bài cho học viên', link: 'Mở hàng chờ chấm bài', href: routes.grading.queue(), workspace: 'grading',
        steps: [
          'Vào Giảng dạy → Chấm bài. Chọn trường, khóa học hoặc loại bài để lọc danh sách bài đang chờ. Kiểm tra học viên, lượt làm bài và tiêu chí chấm hoặc câu hỏi.',
          'Nhập điểm và phản hồi. Lưu bản chấm để giữ riêng tư. Hoàn tất chấm để học viên xem kết quả và khóa chỉnh sửa. Với bài tập cần làm lại, chọn Yêu cầu chỉnh sửa.',
          'Quản lý việc xem đáp án riêng trong Bài tập & bài thi. Nếu cần sửa điểm đã hoàn tất, gửi thông tin khóa học, bài đánh giá và lượt làm cho người phụ trách của trường.',
          'Nếu hàng chờ trống, kiểm tra trường và bộ lọc. Nếu thiếu khóa học, nhờ Quản trị viên trường xác nhận phân công.',
        ],
      },
    ],
  },
} as const;

export default async function StaffQuickStartPage({ searchParams }: {
  searchParams: Promise<{ lang?: string }>;
}) {
  const [actor, locale, { lang }] = await Promise.all([getActor(), getLocale(), searchParams]);
  if (!actor) redirect(await loginDestination(staffQuickStartHref));
  const workspaces = STAFF_WORKSPACES.filter(workspace => canEnter(actor, workspace));
  if (!workspaces.length) forbidden();
  const language = lang === 'en' || lang === 'vi' ? lang : locale === 'vi' ? 'vi' : 'en';
  const copy = guide[language];
  const scopes = actorScopes(actor);
  const canOpen = {
    studio: workspaces.includes('studio') && scopes.some(scope => can(actor, 'course.read', scope)),
    admin: workspaces.includes('admin') && scopes.some(scope => can(actor, 'admin.access', scope) && can(actor, 'branch.read', scope)),
    grading: workspaces.includes('grading') && scopes.some(scope => can(actor, 'submission.grade', scope)),
  };

  return <main lang={language} className="mx-auto max-w-3xl space-y-8 px-4 py-10 sm:px-6">
    <nav aria-label={language === 'vi' ? 'Ngôn ngữ hướng dẫn' : 'Guide language'} className="flex gap-4 text-sm">
      <Link href={withQuery(staffQuickStartHref, { lang: 'vi' })} aria-current={language === 'vi' ? 'page' : undefined} lang="vi" className="underline">Tiếng Việt</Link>
      <Link href={withQuery(staffQuickStartHref, { lang: 'en' })} aria-current={language === 'en' ? 'page' : undefined} lang="en" className="underline">English</Link>
    </nav>
    <header className="space-y-3">
      <h1 className="text-3xl font-semibold">{copy.title}</h1>
      <p className="leading-relaxed">{copy.intro}</p>
    </header>
    {copy.sections.map(section => <section key={section.href} className="space-y-3 border-t border-border pt-5">
      <h2 className="text-xl font-semibold">{section.title}</h2>
      <ol className="list-decimal space-y-2 ps-6 leading-relaxed">
        {section.steps.map(step => <li key={step}>{step}</li>)}
      </ol>
      {canOpen[section.workspace] ? <Link href={section.href} className="font-medium text-primary underline underline-offset-4">{section.link}</Link> : null}
    </section>)}
  </main>;
}
