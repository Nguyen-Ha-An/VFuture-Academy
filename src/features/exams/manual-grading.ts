import type { GradingQuestion } from '@/content-engine/compile';
import { gradeQuestion, round2, type QuestionResult } from '@/content-engine/grading';
import type { ExamAnswerRecord, ExamAttemptRecord } from './types';

export function manualResult(pending: QuestionResult, points: number): QuestionResult {
  const score = round2(points);
  return {
    ...pending,
    points: score,
    status: score >= pending.maxPoints ? 'correct' : score > 0 ? 'partial' : 'incorrect',
  };
}

function groupStatus(children: QuestionResult[]): QuestionResult['status'] {
  if (children.some((child) => child.status === 'pending_manual')) return 'pending_manual';
  if (children.every((child) => child.status === 'incomplete')) return 'incomplete';
  if (children.every((child) => child.status === 'correct' || child.status === 'self_assessed')) return 'correct';
  return children.some((child) => child.points > 0) ? 'partial' : 'incorrect';
}

export type AttemptQuestion = {
  grading: GradingQuestion;
  sectionId: string;
  order: number;
  parents: string[];
  answer: unknown;
  stored: ExamAnswerRecord | undefined;
  pending: QuestionResult | null;
  result: QuestionResult;
  submittedResult: QuestionResult | null;
};

/**
 * Only the pinned section roots contribute to the total. A group stores the original
 * responses, while a child's separate row stores its draft. Never use a parent score
 * or trust cached result totals to override the pinned grading rules.
 */
export function gradeAttempt(attempt: ExamAttemptRecord, answers: readonly ExamAnswerRecord[]) {
  const byId = new Map(answers.map((row) => [row.questionId, row]));
  const questions = new Map<string, AttemptQuestion>();
  const outstanding: string[] = [];
  const invalid: string[] = [];
  const results: QuestionResult[] = [];

  for (const section of attempt.questionSet.sections) {
    let order = 0;
    function visit(
      grading: GradingQuestion,
      answer: unknown,
      base: QuestionResult,
      submittedResult: QuestionResult | null,
      parents: string[],
    ): QuestionResult {
      const stored = byId.get(grading.id);
      const pending = grading.type !== 'question_group' && base.status === 'pending_manual' ? base : null;
      const question: AttemptQuestion = {
        grading, sectionId: section.id, order: order++, parents, answer: answer ?? null,
        stored, pending, result: base, submittedResult,
      };
      questions.set(grading.id, question);
      if (grading.type === 'question_group') {
        const values = answer && typeof answer === 'object' && !Array.isArray(answer)
          ? answer as Record<string, unknown> : {};
        const children = (grading.children ?? []).map((child, index) => visit(
          child,
          values[child.id] ?? values[child.id.slice(grading.id.length + 1)],
          base.children![index],
          submittedResult?.children?.find((entry) => entry.questionId === child.id) ?? null,
          [...parents, grading.id],
        ));
        question.result = {
          ...base, children, status: groupStatus(children),
          points: round2(children.reduce((sum, child) => sum + child.points, 0)),
        };
      } else if (pending) {
        const score = stored?.manualPoints;
        if (score != null && (!Number.isFinite(score) || score < 0 || score > pending.maxPoints)) {
          invalid.push(grading.id);
        } else if (score != null && stored?.result) {
          question.result = manualResult(pending, score);
        }
        if (question.result.status === 'pending_manual') outstanding.push(grading.id);
      }
      return question.result;
    }

    for (const id of section.questionIds) {
      const grading = attempt.gradingSnapshot.questions[id];
      if (!grading || grading.id !== id || questions.has(id)) {
        throw new Error('Invalid pinned exam question');
      }
      const stored = byId.get(id);
      results.push(visit(grading, stored?.answer, gradeQuestion(grading, stored?.answer), stored?.result ?? null, []));
    }
  }
  const points = round2(results.reduce((sum, result) => sum + result.points, 0));
  const maxPoints = results.reduce((sum, result) => sum + result.maxPoints, 0);
  return {
    results, questions, outstanding, invalid, points, maxPoints,
    percent: maxPoints ? round2((points / maxPoints) * 100) : 0,
    pendingManual: outstanding.length > 0,
  };
}
