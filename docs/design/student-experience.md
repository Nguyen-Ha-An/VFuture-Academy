# Student experience and acceptance

Academy keeps its sign-in entrance. The public course, project, opportunity and resource aliases still lead into the student app, except for the configured public resource pilot. A local PostgreSQL reproduction of SQLSTATE 42P17 on profile update with RETURNING requires migration 75. The existing school-change trigger remains mandatory. No new permissions or credentials are required. The student shell shares the existing light, dark and system themes. Staff admission remains server-owned.

## Journeys and owning contracts

| Start | Expected outcome | Regression coverage |
| --- | --- | --- |
| Sign-in, registration, provider popup, recovery or invitation | Continue to the permitted destination after any required profile completion. Rejected links have a safe retry. | Auth, onboarding and invitation suites |
| Today, Tasks, Calendar | The primary action fits on the first phone screen. Assignment deadlines use ICT. Exam windows and attempt timers remain distinct. | Next-action, coursework, learner harness |
| My courses, Discover, enrollment | Use the enrollment version for learning and the published version for discovery. Preserve filters through each course tab and return trip. | Catalog, course overview and navigation tests |
| Lesson, embedded practice, assignment, exam or notebook | Guard pending work before leaving. Reconcile uncertain writes before retry. Keep owner-only uploads and historical review links. | Runtime, notebook, file and real Next fixtures |
| Results and course grades | Show released records, with independent score and answer permissions, after version changes. | Historical review and staff-flow fixtures |
| Explore | Preserve list filters and eligibility through resources, interest actions and project proposals. | Student and ecosystem suites |
| Profile, certificates and leaderboard | Refresh saved public identity, keep unsaved edits, and distinguish missing data from an unavailable service. | Profile, leaderboard and verification tests |

Run `node tests/e2e/real-next-harness/route-inventory.mjs` for the current route inventory. It records source entries only.

## Today

One server selector ranks the newest eligible active exam, then allowed revisions and deadlines within 24 hours including overdue work, then the latest unfinished lesson and remaining required and optional items. Revisions without deadlines follow dated urgent work. Eligibility belongs to the enrolled school and exact course version. The action opens the item. Only the exam session service can start or resume the attempt. A missing policy suppresses the assessment recommendation while preserving eligible lesson links.

The existing tasks API continues to return its original records. Server pages use the additional internal action flags. Results, announcements and the recent certificate use separate streaming boundaries. An unavailable primary read presents a retry instead of an empty enrollment. Use synthetic users to check response loss, stale submissions, suspended memberships and enrollment upgrades.

## Release

Run the ordered Graphify and local verification gates in AGENTS.md with full browser coverage, followed by the separate public, onboarding, notebook and real Next fixtures. Compare Today, course and assessment screens in English and Vietnamese. Record hosted acceptance separately, including login, downloads and notebook execution. Keep both Files write flags unchanged. After separate database approval and verification of migration 74 and the original school guard, apply only 20261213000100_student_profile_update.sql before web promotion. Test own visibility and locale writes, cross-owner denials and immutable school membership with synthetic identities. Keep the corrected policy during application rollback. During a separately approved release, monitor response failures, latency and duplicate writes. Roll back to the previous compatible application revision if checks fail.
