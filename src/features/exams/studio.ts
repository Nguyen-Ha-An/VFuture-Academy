import { gradeAttempt } from './manual-grading';
import type { ExamAnswerRecord, ExamAttemptRecord } from './types';

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function questionNode(value: unknown, questionId: string): Record<string, unknown> | null {
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = questionNode(entry, questionId);
      if (found) return found;
    }
    return null;
  }
  const node = record(value);
  if (!node) return null;
  if (node.id === questionId && typeof node.type === 'string') return node;
  for (const entry of Object.values(node)) {
    const found = questionNode(entry, questionId);
    if (found) return found;
  }
  return null;
}

export function pendingManualQuestionsForAttempt(
  attempt: ExamAttemptRecord,
  answers: readonly ExamAnswerRecord[],
) {
  const graded = gradeAttempt(attempt, answers);
  return graded.outstanding.map((questionId) => {
    const row = graded.questions.get(questionId)!;
    const learner = questionNode(attempt.questionSet.learner, questionId);
    return {
      questionId,
      type: row.grading.type,
      ...(learner?.content !== undefined ? { content: structuredClone(learner.content) } : {}),
      answer: structuredClone(row.answer),
      maxPoints: row.result.maxPoints,
      points: row.stored?.manualPoints ?? null,
      feedback: structuredClone(row.stored?.manualFeedback ?? null),
    };
  });
}
