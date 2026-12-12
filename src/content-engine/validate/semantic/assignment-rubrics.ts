import { itemRef, makeDiagnostic, type Diagnostic } from '../../diagnostics';
import type { L10nString } from '../../schema/common';
import type { AssignmentBody } from '../../schema/types';
import { rubricMaxPoints } from '../../schema/questions/base';
import { walkBlocks } from '../walk';
import type { ParsedWorkspace } from '../workspace';

function named(value: L10nString) {
  return typeof value === 'string' ? value.trim().length > 0 : Object.values(value).every(text => text?.trim());
}

/** Historical documents and unfinished drafts stay readable. Only publication requires a complete score. */
export function checkAssignmentRubrics(workspace: ParsedWorkspace, publish: boolean): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const severity = publish ? 'error' : 'warning';
  for (const [id, item] of Object.entries(workspace.items)) {
    const ref = itemRef(id);
    function check({ rubric, passPoints }: AssignmentBody, base: string) {
      if (!rubric) {
        // Neither field is present on a feedback-only assignment. Zero is still an explicit threshold.
        if (passPoints !== undefined) diagnostics.push(makeDiagnostic('E_ASSIGNMENT_RUBRIC', { ref, path: base + '/passPoints', severity }));
        return;
      }
      rubric.criteria.forEach(({ name, maxPoints, levels }, index) => {
        const path = base + '/rubric/criteria/' + index;
        if (!named(name)) diagnostics.push(makeDiagnostic('E_ASSIGNMENT_LABEL', { ref, path: path + '/name', severity }));
        if (maxPoints <= 0) diagnostics.push(makeDiagnostic('E_ASSIGNMENT_RUBRIC', { ref, path: path + '/maxPoints', severity }));
        const scores = new Set<number>();
        levels?.forEach(({ points, label }, level) => {
          if (!named(label)) diagnostics.push(makeDiagnostic('E_ASSIGNMENT_LABEL', { ref, path: path + '/levels/' + level + '/label', severity }));
          if (scores.has(points) || points > maxPoints) diagnostics.push(makeDiagnostic('E_ASSIGNMENT_LEVEL', { ref, path: path + '/levels/' + level + '/points', severity }));
          scores.add(points);
        });
      });
      if (passPoints !== undefined && passPoints > rubricMaxPoints(rubric)) {
        diagnostics.push(makeDiagnostic('E_ASSIGNMENT_PASS_POINTS', { ref, path: base + '/passPoints', severity }));
      }
    }
    if (item.kind === 'assignment') check(item, '');
    if (item.kind === 'lesson') walkBlocks(item.blocks, '/blocks', ({ block, path }) => {
      if (block.type === 'assignment') check(block, path);
    });
  }
  return diagnostics;
}
