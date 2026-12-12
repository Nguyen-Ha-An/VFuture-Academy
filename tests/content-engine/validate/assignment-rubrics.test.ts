import { describe, expect, it } from 'vitest';
import { compileCourse } from '@/content-engine/compile';
import { fixtureResolver, FIXTURES } from '@/content-engine/fixtures';
import { validateWorkspace } from '@/content-engine/validate';
import intro from '@/content-engine/fixtures/minimal/items/intro.json';
import minimal from '@/content-engine/fixtures/minimal/course.json';

function assignment(criteria: unknown[], passPoints?: number) {
  const hello = minimal.modules[0]!.items[1]!;
  return { ...hello, ...(criteria.length ? { rubric: { criteria } } : {}), passPoints };
}
function workspace(item: ReturnType<typeof assignment>) {
  const firstModule = minimal.modules[0]!;
  return { ...FIXTURES.minimal, manifest: { ...minimal, modules: [{ ...firstModule, items: [firstModule.items[0], item] }] } };
}
const criterion = { id: 'writing', name: 'Writing', maxPoints: 5 };

describe('assignment publication', () => {
  it.each([
    [assignment([{ ...criterion, name: '  ' }]), 'E_ASSIGNMENT_LABEL', '/rubric/criteria/0/name'],
    [assignment([], 0), 'E_ASSIGNMENT_RUBRIC', '/passPoints'],
    [assignment([{ ...criterion, maxPoints: 0 }]), 'E_ASSIGNMENT_RUBRIC', '/rubric/criteria/0/maxPoints'],
    [assignment([criterion], 6), 'E_ASSIGNMENT_PASS_POINTS', '/passPoints'],
    [assignment([{ ...criterion, levels: [{ points: 1, label: 'A' }, { points: 1, label: 'B' }] }]), 'E_ASSIGNMENT_LEVEL', '/rubric/criteria/0/levels/1/points'],
  ] as const)('allows preview but blocks an invalid score at %s', async (item, code, path) => {
    const source = workspace(item);
    const draft = await validateWorkspace(source, fixtureResolver, { save: true });
    expect(draft.ok).toBe(true);
    expect(draft.warnings).toContainEqual(expect.objectContaining({ code, path, docId: 'hello' }));
    const published = await compileCourse(source, fixtureResolver, { publish: true });
    expect(published.ok).toBe(false);
    expect(published.report.errors).toContainEqual(expect.objectContaining({ code, path, docId: 'hello' }));
  });

  it('detects an assignment inside a lesson container', async () => {
    const nested = { type: 'reveal', id: 'show', label: 'Show', blocks: [{ ...assignment([], 1), id: 'nested' }] };
    const source = { ...FIXTURES.minimal, items: { intro: { ...intro, blocks: [...intro.blocks, nested] } } };
    const report = await validateWorkspace(source, fixtureResolver, { publish: true });
    expect(report.errors).toContainEqual(expect.objectContaining({ code: 'E_ASSIGNMENT_RUBRIC', docId: 'intro', path: '/blocks/3/blocks/0/passPoints' }));
  });

  it('keeps feedback-only work and valid rubrics publishable', async () => {
    for (const source of [FIXTURES.minimal, workspace(assignment([criterion], 5))]) {
      expect((await validateWorkspace(source, fixtureResolver, { publish: true })).errors).toEqual([]);
    }
  });
});
