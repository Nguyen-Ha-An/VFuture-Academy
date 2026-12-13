import type { AssignmentGradingSettings } from '@/content-engine/compile';
import type { AssignmentAction } from './contracts';

const MAX_ASSIGNMENT_ATTEMPTS = 20;
type Submission = { submissionId: string; attemptNo: number; grade?: { decision: string } };

/** Shared by the writer and learner task projections. Newest first, released decisions only. */
export function assignmentAction(
  policy: AssignmentGradingSettings['resubmission'],
  submissions: readonly Submission[],
): { attemptsUsed: number; action: AssignmentAction } {
  const attemptsUsed = submissions.reduce((maximum, entry) => Math.max(maximum, entry.attemptNo), 0);
  const latest = submissions[0];
  let action: AssignmentAction;
  if (submissions.some(({ grade }) => grade?.decision === 'approved')) {
    action = { allowed: false, reason: 'approved' };
  } else if (attemptsUsed >= MAX_ASSIGNMENT_ATTEMPTS) {
    action = { allowed: false, reason: 'attempt_limit' };
  } else if (!latest) {
    action = { allowed: true, kind: 'initial', expectedLatestSubmissionId: null, nextAttemptNo: 1 };
  } else if (policy === 'until_approved'
    || (policy === 'once' && attemptsUsed < 2 && latest.grade?.decision === 'changes_requested')) {
    action = { allowed: true, kind: 'revision', expectedLatestSubmissionId: latest.submissionId, nextAttemptNo: attemptsUsed + 1 };
  } else {
    action = { allowed: false, reason: policy === 'once' && attemptsUsed < 2 ? 'awaiting_review' : 'policy' };
  }
  return { attemptsUsed, action };
}
