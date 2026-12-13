import { routes } from '@/lib/routes';

/** Shortcut order is stable even when the rail displays Calendar before Explore. */
export function learnerDestinations(locale: string) {
  const vi = locale === 'vi';
  return [
    { key: 'learning', href: routes.learner.dashboard(), label: vi ? 'Hôm nay' : 'Today', keywords: 'Today Hôm nay Dashboard Tổng quan Learning Học tập' },
    { key: 'courses', href: routes.learner.courses(), label: vi ? 'Khóa học' : 'Courses', keywords: 'Courses Khoá học' },
    { key: 'explore', href: routes.learner.explore(), label: vi ? 'Khám phá' : 'Explore', keywords: 'Explore Khám phá' },
    { key: 'calendar', href: routes.learner.calendar(), label: vi ? 'Lịch' : 'Calendar', keywords: 'Calendar Lịch học' },
    { key: 'tasks', href: routes.learner.tasks(), label: vi ? 'Tất cả nhiệm vụ' : 'All tasks', keywords: 'Tasks Assignments Nhiệm vụ Bài tập' },
    { key: 'results', href: routes.learner.results(), label: vi ? 'Kết quả' : 'Results', keywords: 'Results Grades Kết quả Điểm số' },
  ].map((item, index) => ({ ...item, code: `A${index + 1}`, shortcutKey: String(index + 1) }));
}

export function learnerSection(path: string) {
  if (path === routes.learner.dashboard()) return 'learning';
  if (/^\/app\/(explore|resources|opportunities|projects)(?:\/|$)/.test(path)) return 'explore';
  if (/^\/app\/(profile|leaderboard)(?:\/|$)/.test(path)) return 'profile';
  return path.startsWith('/app/') ? path.split('/')[2] : undefined;
}
