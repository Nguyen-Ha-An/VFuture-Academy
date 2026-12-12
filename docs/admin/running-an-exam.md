# Run an exam

Open **Assignments & exams → Exams** in the grading workspace. Choose the school, course and published exam version. Grading requires `submission.grade`. Publishing review material requires `exam.release`. Each action checks access to the course and the school recorded on the attempt.

For sequential exams, **Next** saves the current question or section and closes that page to further edits. Reopening the exam resumes the server-confirmed page. A learner can skip an unanswered question by advancing or finish early by submitting. Free navigation and single-page exams keep every question accessible throughout the attempt.

Apply `20261120000500_sequential_exam_progress.sql` before rolling out the player and API together. Prefer a gap between exam sittings. An active attempt from the older player resumes at its furthest page with a saved response, or at the first page if it has no saved responses. The older player kept skipped-page navigation in the browser. During a rollout with active sittings, ask those learners to reload the player. Completed attempts keep their pinned review and release settings.

## Before publishing

1. Set `settings.availability.openAt` and `closeAt` as ISO-8601 UTC timestamps. `openAt` must be earlier than `closeAt`.
2. Choose `lateSubmission: "reject"` or `"accept_flagged"`; document the learner policy before the window opens.
3. Verify the total/section timer, attempt limit, scoring policy, pool tags, shuffle behavior, navigation mode, and integrity settings.
4. Set review visibility explicitly: `showScore`, `showCorrectAnswers`, and `showExplanations` are `immediately`, `on_release`, or `never`. Set `releaseAt` only for an approved automatic release time.
5. Complete the course publishing checklist and test with a non-admin learner account.
6. Confirm the scheduled internal exam sweep is configured with `CRON_SECRET`; it settles expired in-progress attempts.

## During the window

- Monitor application errors and capacity; do not change the published exam or its answer keys.
- List attempts with `GET /api/v1/studio/exams/<item-id>/attempts?branchId=<branch-id>&courseVersionId=<version-id>&page=1&status=all`. Each page contains at most 50 attempts. Filter by `pending_manual`, `graded`, `in_progress` or `released`. Counts cover the full selection. Released attempts also appear under Graded.
- Treat the server deadline as authoritative. Record any extension or incident decision outside the learner session.
- Never inspect or alter a learner's answer payload directly in the database.

## Manual grading and release

1. Open a **Waiting to grade** attempt. Review the learner response and pinned instructions. For groups, select each eligible child. The group total includes automatically graded siblings.
2. Save a private draft for each essay, upload, code response or deferred short answer that needs a score. Use the displayed maximum. A zero counts as a score. Blank responses and self-assessments are read-only.
3. Choose **Complete grading** once every required question has a valid saved score. The API operation is `POST /api/v1/studio/exams/attempts/<attempt-id>/complete-grading` with an empty JSON object. Wait for the confirmed final result. The learner can then see the score and written feedback. Completed grades are locked.
4. When the exam's review policy calls for release, confirm the school, exam and version before selecting **Release results**. This applies to eligible graded attempts on all pages, including those outside the current status filter. Answer keys, explanations and historical results follow the pinned review settings.
5. Check the released and skipped counts. Verify a learner review and the corresponding audit records.

Do not release correct answers while another authorized cohort is still inside its exam window.
