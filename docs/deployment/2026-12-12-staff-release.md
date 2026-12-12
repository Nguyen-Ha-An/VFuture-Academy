# Academy staff release and recovery

**Local rehearsal only.** Hosted inspection, database changes, authenticated probes, Vercel promotion and the merge to `main` require explicit authorization for the target environment. A push to `main` starts the production web deployment. Keep database work out of GitHub Actions.

## Database boundary

The starting point is the 68 numbered migrations on Academy `31aba144`, with the Azure bootstrap and identity, storage and access SQL included. Both Files migrations must already be present. Check the [public journal](2026-11-28-academy-files-pilot.md) and [private assignment journal](academy-private-assignment-files.md) independently on the target. A local file count or [November repair receipt](2026-11-20-academy-repairs.md) alone cannot establish that.

Apply only these six files from `supabase/migrations/`, in order, in one transaction.

| Order | File | Contract to inspect |
| --- | --- | --- |
| 69 | `20261128000100_scoped_course_creation.sql` | New ownership-aware create/import overloads alongside existing Studio signatures |
| 70 | `20261212000100_grading_queue.sql` | Service queue and owner-only workload helper used by reports |
| 71 | `20261212000200_assignment_grading.sql` | Guarded grading entry point, revision checks and revoked legacy writer |
| 72 | `20261212000300_invitation_reissue.sql` | Management wrappers, private predecessors and atomic invitation replacement |
| 73 | `20261212000400_teacher_summaries.sql` | Authorized school summaries and missing primary teachers |
| 74 | `20261212000500_staff_reports.sql` | Scoped report with current grading workload |

## Local rehearsal

Set `STUDIO_POSTGRES_BIN` to the absolute directory containing an existing native PostgreSQL 17 installation. From the repository root run

```sh
node scripts/azure-core/rehearse-staff.mjs
```

The script takes no arguments or database URL. It uses two disposable Unix-socket clusters. The first checks the historical Azure schema hash, seeds both journals and injects a division by zero after the last staff statement. It compares the rolled-back routines, relations, permissions and journal rows with the starting state. A successful retry checks the changed routine families, exact signatures, browser denial, service access, private helpers and retained journal data. The upgraded cluster also exercises concurrent grading with separate database sessions. The second builds a fresh 74-migration catalog for comparison. These checks use a local administrator and synthetic data. They do not establish hosted role capabilities, deployed receipts, PostgREST visibility or production performance.

After final edits, run `npm run graphify:refresh`, `npm run graphify:check` and `npm run verify:local` with the PostgreSQL directory exported. Review and commit the tracked Graphify manifest with the source. Record the tested commit and tree.

## Authorized release sequence

1. **Confirm the target and recovery path.** Record Academy's Azure subscription, resource group, private PostgreSQL server and database, migration identity, recovery point and restore drill. Record the production Vercel team, project, deployment ID, source SHA, canonical hostname and a compatible rollback deployment. Rehearse the candidate and rollback on an isolated environment using synthetic accounts. Retain both Files readers and their server-side configuration. Leave `ACADEMY_FILES_PILOT_WRITES_ENABLED` and `ACADEMY_FILES_ASSIGNMENT_WRITES_ENABLED` disabled for this rollout.
2. **Review a private read-only plan.** Use the approved Academy migration job inside the private network. Keep public database access disabled. Require a reviewed job that supports this exact suffix. The fixed `forward-56` job ends before Files, and the local rehearsal has no hosted apply mode. Stop if a suitable job or the predecessor evidence is unavailable. Never replay the bootstrap, importer or historical migrations against a live database.
3. **Match source and live state.** Verify the prior private receipts, both Files journals and their grants, assignment scope trigger, current routine definitions, overloads and grants. Compare all six original and Azure-transformed SQL hashes from `buildAzureSchema`, package digest and clean commit/tree with the release plan. Stop on drift or partial application. Prepare the matching Vercel production candidate without assigning the production domain. Confirm `READY` and verify that the canonical domain still serves the prior release.
4. **Apply before web promotion.** With database approval, pause affected staff writes, recheck the reviewed plan under the release lock, and commit the six steps with their private receipt atomically. Keep prior receipts intact. Read back the immutable job result and require a fresh read-only plan confirming the matching completed release. Reload the PostgREST schema cache. Verify every overload and named argument through the server role, including the guarded grade writer. Confirm browser roles lack direct access and the service role cannot invoke the internal helpers or legacy writer.
5. **Exercise the candidate.** With approved fixtures check both languages, central and school administrators, an assigned teacher, an unrelated school and a learner. Check scoped creation/import, missing teachers, queue pagination, manual exams, assignment drafts, stale saves, release visibility and report counts. Verify a replacement invalidates the original invitation without sending real email. Confirm cross-school denial, learner isolation and both Files and legacy reads. Record latency, errors and audit outcomes without tokens, private links, submissions or personal data.
6. **Promote and observe.** After database and candidate acceptance and release approval, promote the tested candidate. Verify its deployment ID and source at `academy.vfuturelabs.org` before resuming affected writes. Merge only the accepted tree. Check the deployment-only workflow's resulting Vercel `READY` state, actual source SHA/tree and canonical routing. Repeat authorized smoke checks and record the operator, UTC times, receipts, exceptions and remaining untested cases.

## Failure and rollback

- **Failed or ambiguous SQL job.** Hold promotion. Inspect the database through a fresh authorized read-only plan before retrying. An unchanged predecessor with no staff receipt permits a new reviewed apply. A matching receipt and complete catalog permit proceeding to cache verification. Stop on any other state, including missing evidence. These migrations rename functions and cannot safely be replayed blindly.
- **Committed SQL with a faulty web deployment.** Pause affected writes. With rollback approval, promote the recorded compatible Vercel deployment in the same project, confirm the canonical hostname and source, and repeat access, read and grading probes. Verify that edits pass the existing revision as `expectedGradedAt` or the prior application’s `grade.graded_at` in the audit preimage. Test a stale write and ensure it fails without changing the saved grade. Older applications may fetch that timestamp at save time, leaving stale browser edits undetected. Keep grading writes paused if compatibility is uncertain and ship a reviewed forward fix. Preserve the guarded grade function, ownership checks, invitation revocations, audit history, both journals and dual readers.
- **Data incident.** Follow the [incident procedure](../admin/incident-and-rollback.md). Freeze writers and reconcile accepted Azure changes before considering an independently authorized restore. A web rollback leaves the database at 74. Never reverse the migrations, restore old grants, reactivate invalidated invitations or switch to the frozen legacy Supabase source to undo this release.
