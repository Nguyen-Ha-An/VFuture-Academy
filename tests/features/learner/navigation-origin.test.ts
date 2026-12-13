import { describe, expect, it } from 'vitest';
import { courseOrigin, reviewReturn, withLearnerOrigin } from '@/features/learner/navigation';
import { routes } from '@/lib/routes';
import { createApiRuntime } from '@/features/runtime/api-runtime';

describe('course return context', () => {
  const item = routes.learner.courseItem('math', 'exercise');
  it('keeps the originating calendar and catalog filters across an embedded task and notebook', () => {
    const params = { month: '2026-11', view: 'calendar', level: 'foundation', tab: 'discover' };
    const query = 'tab=discover&level=foundation&view=calendar&month=2026-11';
    expect(withLearnerOrigin(item + '#work', params)).toEqual(`${item}?${query}#work`);
    const runtime = createApiRuntime({ courseId: 'math', itemId: 'exercise', locale: 'en', initialState: {}, origin: courseOrigin(params) });
    expect(runtime.notebookHref?.({ blockId: 'work' })).toEqual(`${item}/notebook?${query}&blockId=work`);
    runtime.dispose();
  });

  it('does not copy unknown parameters, repeated filters or cross-course destinations', () => {
    expect(courseOrigin({ tab: 'learning', view: 'unknown', language: ['vi', 'en'], month: '2026-13', next: '/admin', token: 'secret' })).toEqual({});
    expect(withLearnerOrigin(item, { view: 'overview' })).toEqual(item);
    expect(withLearnerOrigin(item, { view: 'modules', month: '2026-12' })).toEqual(item + '?view=modules');
    expect(withLearnerOrigin(item, { view: 'calendar', month: '2026-00' })).toEqual(item + '?view=calendar');
  });

  it('links back to grades only for a course-originated review', () => {
    expect(reviewReturn('math', { view: 'grades', courseId: 'other', language: 'vi' }, 'en').href).toEqual('/app/courses/math?language=vi&view=grades');
    expect(reviewReturn('math', { view: 'modules' }, 'vi')).toEqual({ href: '/app/results', label: 'Quay lại kết quả' });
  });
});
