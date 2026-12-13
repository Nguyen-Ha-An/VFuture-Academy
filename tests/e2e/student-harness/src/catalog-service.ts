import type { CatalogFilters } from '@/features/catalog/service';
import { fixtureScenario } from '../../learner-harness/src/scenarios';
import { listCatalog as scenarioCatalog, getCourse as scenarioCourse } from '../../learner-harness/src/data';
const items = [{ id: 'lesson-1', title: 'First lesson', type: 'lesson', status: 'completed', required: true }, { id: 'lesson-2', title: 'Practice with a deliberately long localized title for wrapping', type: 'lesson', status: 'not_started', required: false }];
// Proposal picker options (/app/projects/new); ids stay clear of the project fixture's skills so project filters keep their labels.
const courseSkills: Record<string, Array<{ id: string; name: string }>> = { 'ai-basics': [{ id: 'prompt-design', name: 'Prompt design' }, { id: 'data-literacy', name: 'Data literacy' }], climate: [{ id: 'data-literacy', name: 'Data literacy' }, { id: 'climate-data', name: 'Khí hậu và dữ liệu' }] };
const course = (id: string, enrollment: { status: 'active' | 'completed'; courseVersionId: string } | null) => ({ id, title: id === 'ai-basics' ? 'AI foundations for a changing world' : 'Discoverable climate systems', summary: 'A deterministic local fixture with a long description for responsive browser acceptance.', level: 'foundation', difficulty: 'beginner', pathway: 'ai-emerging-technology', languages: ['vi', 'en'], skills: courseSkills[id] ?? [], versionId: `${id}-v1`, enrollment, estimatedMinutes: 90 });
export async function listCatalog(actor?: unknown, locale?: unknown, filters: CatalogFilters = {}) {
  if (fixtureScenario() !== 'baseline') return scenarioCatalog(actor, locale, filters);
  return [course('ai-basics', { status: 'active', courseVersionId: 'ai-basics-v1' }), course('climate', null)]
    .filter(row => (!filters.level || row.level === filters.level) && (!filters.pathway || row.pathway === filters.pathway)
      && (!filters.difficulty || row.difficulty === filters.difficulty) && (!filters.language || row.languages.includes(filters.language)));
}
export async function completedPrerequisiteIds(actor: unknown, ids: string[]) {
  return new Set((await listCatalog(actor)).filter(course => course.enrollment?.status === 'completed' && ids.includes(course.id)).map(course => course.id));
}
export async function listMyCourses(actor?: unknown, locale?: unknown, filters: CatalogFilters = {}) {
  const courses = (await listCatalog(actor, locale, filters)).filter(course => course.enrollment);
  return Promise.all(courses.map(async course => ({ ...course, outline: (await getCourse(actor, course.id)).outline })));
}
export async function getCourse(actor: unknown, id: string) { if (fixtureScenario() !== 'baseline') return scenarioCourse(actor, id); return { id, meta: { title: 'AI foundations for a changing world', summary: 'A localized course overview fixture.', pathway: 'ai-emerging-technology', learningOutcomes: ['Explain a system.'] }, outline: { modules: [{ id: 'module-1', title: 'Start here', items }] }, skills: [], enrollment: { id: 'fixture-enrollment', status: 'active' as const, enrolledAt: null, completedAt: null }, progress: { completedItems: 1, totalItems: 2, items: {} }, completion: { requirements: [], complete: false, certificate: false, completedAt: null } }; }
