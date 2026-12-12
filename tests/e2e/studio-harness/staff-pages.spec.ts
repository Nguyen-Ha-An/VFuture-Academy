import { expect, test, type Page } from '@playwright/test';
import { describeStaffPages, openView, pageShot, type StaffPage } from './staff-pages-support';
import { expectNoHorizontalScroll, messages, withQuery } from './staff-ui-support';
import studioContent from '../../../src/messages/staff-ui/studio-content.json';
import gradingHome from '../../../src/messages/staff-ui/grading-home.json';
import gradingWorkbench from '../../../src/messages/staff-ui/grading-workbench.json';

/** Catmin page views in the studio harness (studio home, courses, media, grading home and queue), inside the staff shell. */
const { vi } = messages;
const content = studioContent.vi.content;

/** Media tiles and the details preview load `/api/v1/media/<id>`; answer with a small grey image. */
async function stubMedia(page: Page) {
  await page.route('**/api/v1/media/**', (route) => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="#d4d4d8"/><circle cx="52" cy="45" r="18" fill="#a1a1aa"/></svg>',
  }));
}

const PAGES: StaffPage[] = [
  {
    harness: 'studio', key: 'home', path: '/studio', heading: 'Không gian nội dung',
    actions: (page) => [page.getByRole('link', { name: 'Xem tất cả mục chờ duyệt' }), page.getByRole('link', { name: 'Xem tất cả bản nháp' })],
  },
  {
    harness: 'studio', key: 'courses', path: '/studio/courses', heading: vi.studio.courses.title, kpis: true,
    actions: (page) => [page.getByRole('button', { name: vi.studio.courses.newCourse, exact: true })],
  },
  {
    harness: 'studio', key: 'media', path: '/studio/media', heading: 'Tệp phương tiện', prepare: stubMedia,
    actions: (page) => [page.getByRole('button', { name: content.media.openDetails.replace('{name}', 'so-do-mang-no-ron.png') })],
  },
  {
    harness: 'studio', key: 'grading-home', path: '/grading', heading: vi.gradingNav.overview,
    actions: (page) => [page.getByRole('link', { name: gradingHome.vi.home.gradeNext })],
  },
  {
    harness: 'studio', key: 'queue', path: '/grading/queue', heading: 'Grading queue',
    actions: (page) => [page.getByRole('table').getByRole('link', { name: /Grade/ }).first()],
  },
  {
    // The Vietnamese queue: diacritics in filters, statuses and the one page header.
    harness: 'studio', key: 'queue-vi', path: '/grading/queue', query: { lang: 'vi' }, heading: 'Hàng chờ chấm bài',
    actions: (page) => [page.getByRole('table').getByRole('link', { name: vi.studio.grading.gradeAction }).first()],
  },
];

describeStaffPages(PAGES);

test.describe('studio page interactions', () => {
  test('studio tasks open the pinned submission and preserve the pending filter', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.context().addCookies([{ name: 'locale', value: 'en', url: 'http://127.0.0.1:4174' }]);
    await page.goto(withQuery('/studio', { lang: 'en' }));
    const tasks = page.locator('.canvas-studio-home');
    await expect(tasks.getByRole('heading', { level: 2 })).toHaveCount(3);
    await expect(tasks.locator('dl, [data-slot="chart-skeleton"]')).toHaveCount(0);
    await expectNoHorizontalScroll(page);
    const pending = tasks.getByRole('region', { name: 'Waiting for review' });
    await pending.getByRole('link', { name: 'Khóa học tối giản' }).click();
    await expect(page).toHaveURL(/\/studio\/reviews\/fixture-review-1\?/);
    await expect(page.getByRole('button', { name: 'Request changes' })).toBeVisible();
    await page.getByRole('link', { name: 'Back to review queue' }).click();
    await expect(page).toHaveURL(/\/studio\/reviews\?status=pending/);
  });

  test('studio library creation and media links reach exact destinations', async ({ page }) => {
    await stubMedia(page);
    await page.goto(withQuery('/studio/library', { lang: 'en' }));
    await page.getByRole('button', { name: 'Create content' }).click();
    for (const [label, path] of [
      ['Create resource', 'resources/new'], ['Create opportunity', 'opportunities/new'],
      ['Create project', 'projects/new'], ['Question bank', 'bank'], ['Upload media', 'media'],
    ]) {
      await expect(page.getByRole('menuitem', { name: label })).toHaveAttribute('href', `/studio/${path}?ownership=central`);
    }
    await page.keyboard.press('Escape');
    await page.getByRole('link', { name: 'so-do-mang-no-ron.png' }).click();
    await expect(page.getByRole('dialog', { name: 'so-do-mang-no-ron.png' })).toBeVisible();
  });

  test('assessment work filters preserve release scope and all phone attempt details', async ({ page }, info) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(withQuery('/grading/assessments', { lang: 'en', theme: 'light' }));
    const table = page.getByRole('table', { name: 'Exam attempts' });
    await expect(table.getByRole('row', { name: /Nguyễn Thị Thanh Hương/ })).toContainText('Integrity events');
    await expect(table.getByRole('row', { name: /Nguyễn Thị Thanh Hương/ })).toContainText('Submitted');
    await expectNoHorizontalScroll(page);
    await page.getByRole('tab', { name: 'Waiting to grade (0)' }).click();
    await expect(page.getByText('No attempts in this state.')).toBeVisible();
    // Release remains scoped to the selected exam, even when the work filter is empty.
    await expect(page.getByRole('button', { name: 'Release results', exact: true })).toBeEnabled();
    await page.getByRole('tab', { name: 'Graded (1)' }).click();
    await expect(page.getByRole('table', { name: 'Exam attempts' })).toContainText('Nguyễn Thị Thanh Hương');
    await pageShot(page, info, 'teaching-exam-attempts-390-light');
    await page.getByRole('tab', { name: 'Assignments', exact: true }).click();
    await expect(page.getByRole('table', { name: 'Assignment list' })).toContainText('Physics and data analysis');
    await expect(page.getByRole('table', { name: 'Assignment list' })).toContainText('1 criterion · 5 points');
    await expectNoHorizontalScroll(page);
    await pageShot(page, info, 'teaching-assignments-390-light');
  });

  test('grading workbench: review and grading panels remain reachable at 320px', async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(withQuery('/grading/assignments/sub-001', { theme: 'light' }));
    await expect(page.getByRole('heading', { level: 1, name: /Nguyễn Minh Anh/ })).toBeVisible();
    await expectNoHorizontalScroll(page);
    const reviewTab = page.getByRole('tab', { name: 'Review' });
    const gradingTab = page.getByRole('tab', { name: 'Rubric and points' });
    await expect(reviewTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('button', { name: gradingWorkbench.en.workbench.panels.complete })).toBeHidden();
    await gradingTab.click();
    await expect(gradingTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('button', { name: gradingWorkbench.en.workbench.panels.save })).toBeVisible();
    await expect(page.getByRole('button', { name: gradingWorkbench.en.workbench.panels.complete })).toBeVisible();
    await expectNoHorizontalScroll(page);
    await pageShot(page, info, 'studio-workbench-320-light-grading');
  });

  test('exam workbench: question navigation and manual scoring fit at 320px', async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(withQuery('/grading/exams/fixture-attempt', { theme: 'light' }));
    await expect(page.getByRole('heading', { level: 1, name: /Fixture learner/ })).toBeVisible();
    await page.getByRole('combobox', { name: 'Questions', exact: true }).click();
    await page.getByRole('option', { name: /^2\. Essay/ }).click();
    await expect(page.getByRole('combobox', { name: 'Questions', exact: true })).toHaveValue(/2\. Essay/);
    await page.getByRole('tab', { name: 'Grading' }).click();
    await expect(page.getByRole('spinbutton', { name: 'Points / 4', exact: true })).toBeVisible();
    await expect(page.getByRole('spinbutton', { name: 'Points / 4', exact: true })).toHaveValue('2');
    await expect(page.getByRole('button', { name: gradingWorkbench.en.workbench.panels.complete })).toBeVisible();
    await expectNoHorizontalScroll(page);
    await pageShot(page, info, 'studio-exam-workbench-320-light-grading');
  });

  test('courses: the table pages with an honest total and "New course" opens and closes its sheet', async ({ page }, info) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openView(page, PAGES[1]!, { theme: 'light' });
    const courses = page.getByRole('table');
    await expect(courses.getByRole('row')).toHaveCount(21);
    await expect(page.getByText(/1–20/)).toContainText('34');
    await page.getByRole('button', { name: vi.studio.courses.newCourse, exact: true }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('textbox').first()).toBeVisible();
    await pageShot(page, info, 'studio-courses-1440-light-new-course-sheet', { fullPage: false });
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
  });

  test('media: a file opens one details sheet with alt text and workflow, and closes again', async ({ page }, info) => {
    await stubMedia(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openView(page, PAGES[2]!, { theme: 'light' });
    await page.getByRole('button', { name: content.media.openDetails.replace('{name}', 'bieu-do-thong-ke.png') }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('textbox').first()).toBeEnabled();
    await pageShot(page, info, 'studio-media-1440-light-details-sheet', { fullPage: false });
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expectNoHorizontalScroll(page);
  });

  test('grading home: "Grade next" opens the oldest waiting submission in the workbench', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openView(page, PAGES[3]!, { theme: 'light' });
    await page.getByRole('link', { name: gradingHome.vi.home.gradeNext }).click();
    await expect(page).toHaveURL(/\/grading\/assignments\/sub-001/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Nguyễn Minh Anh');
  });

  test('queue: oldest assignment leads to the next manual exam and returns to the same list', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openView(page, PAGES[4]!, { theme: 'light' });
    const rows = page.getByRole('table').getByRole('row');
    await expect(rows).toHaveCount(51);
    await expect(rows.nth(1)).toContainText('Nguyễn Minh Anh');
    await expect(rows.nth(2)).toContainText('Awaiting manual grading');
    await rows.nth(1).getByRole('link', { name: 'Grade' }).click();
    await expect(page).toHaveURL(/\/grading\/assignments\/sub-001/);
    const next = page.getByRole('link', { name: gradingWorkbench.en.workbench.next });
    await expect(next).toHaveAttribute('href', /\/grading\/exams\/fixture-attempt/);
    await next.click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Fixture learner');
    await page.getByRole('link', { name: 'Back to grading queue' }).click();
    await expect(rows).toHaveCount(51);
  });

  test('queue: filters, page, scroll and report return survive a grading round trip', async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 700 });
    await page.goto('/grading/queue?status=pending&back=%2Fgrading%2Freports');
    const rows = page.getByRole('table').getByRole('link', { name: 'Grade', exact: true });
    await page.getByRole('combobox', { name: 'Type', exact: true }).click();
    await page.getByRole('option', { name: 'Assignment', exact: true }).click();
    await page.getByRole('link', { name: 'Apply filters' }).click();
    await expect(page).toHaveURL(/kind=assignment/);
    await page.getByRole('link', { name: 'Next page' }).click();
    await expect(rows).toHaveCount(12);
    const grade = rows.nth(11);
    await grade.scrollIntoViewIfNeeded();
    const top = await page.evaluate(() => scrollY);
    expect(top).toBeGreaterThan(0);
    await grade.click();
    await page.getByRole('link', { name: 'Back to grading queue' }).click();
    await expect(rows).toHaveCount(12);
    await expect(page.getByRole('combobox', { name: 'Type', exact: true })).toHaveValue('Assignment');
    await expect(page.getByRole('link', { name: 'Go back', exact: true })).toHaveAttribute('href', '/grading/reports');
    await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(top, -1);
    await page.getByRole('link', { name: 'Previous page' }).click();
    await expect(rows).toHaveCount(50);
  });
});
