import type { ExamAttemptRecord } from './types';

type ReviewState = Pick<ExamAttemptRecord, 'status' | 'releasedAt' | 'resultAvailableAt'>;
type ReviewPolicy = { releaseAt?: unknown; showScore?: unknown; showCorrectAnswers?: unknown; showExplanations?: unknown };

/** A release event and what the learner can see are different when a pinned policy says never. */
export function reviewAccess(attempt: ReviewState, policy: ReviewPolicy, now: Date) {
  const graded = attempt.status === 'graded';
  const released = graded && (attempt.releasedAt != null
    || (typeof policy.releaseAt === 'string' && now.getTime() >= Date.parse(policy.releaseAt)));
  const allowed = (setting: unknown) => setting === 'immediately' || (setting === 'on_release' && released);
  const completed = graded && attempt.resultAvailableAt != null;
  const legacyScore = graded && allowed(policy.showScore);
  const answers = allowed(policy.showCorrectAnswers);
  return {
    released,
    score: completed || legacyScore,
    feedback: completed || released,
    breakdown: legacyScore || (completed && answers),
    answers,
    explanations: allowed(policy.showExplanations),
    waitingForScoreRelease: graded && !completed && !released && policy.showScore === 'on_release',
  };
}
