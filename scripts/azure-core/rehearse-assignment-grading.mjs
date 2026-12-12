import assert from 'node:assert/strict';

// Runs only in the disposable PG17 staff upgrade fixture, after its catalog checks.
export async function rehearseAssignmentGrading({ db, connect, actor, version }) {
  const id = n => '66000000-0000-4000-8000-' + String(n).padStart(12, '0');
  const learner = id(31);
  const first = id(32), revision = id(33);
  await db.query("insert into academy_identity.users(id,email) values($1,'feedback@example.test')", [learner]);
  await db.query("insert into public.role_assignments(user_id,role_definition_id) values ($1,'central_admin')", [actor]);
  await db.query("insert into public.enrollments(user_id,course_id,course_version_id) values ($1,'staff',$2)", [learner, version]);
  const submit = (submission, attempt) => db.query(
    "insert into public.assignment_submissions(id,user_id,course_version_id,item_id,attempt_no,payload) values ($1,$2,$3,'task',$4,'{}')",
    [submission, learner, version, attempt],
  );
  await submit(first, 1);
  const clients = await Promise.all([connect(), connect()]);
  for (const client of clients) await client.query("set role service_role; set statement_timeout='5s'");

  const stamp = n => new Date(Date.UTC(2026, 11, 12, 4, 0, 0, n)).toISOString();
  const save = async (client, submission, n, expected, decision = null, legacy = false) => {
    const before = legacy ? { grade: { graded_at: expected } } : { expectedGradedAt: expected };
    const response = await client.query(
      "select public.grade_assignment_submission_guarded($1,$2,'staff',$3,'{}',0,0,$4,$5,false,$6,$7,$8,'{}') result",
      [submission, learner, actor, { en: 'Edit ' + n, vi: 'Bản ' + n }, decision ?? 'approved', stamp(n), !!decision, before],
    );
    return response.rows[0].result;
  };
  async function race(submission, expected, decision, conflict) {
    const results = await Promise.allSettled(clients.map((client, index) => save(client, submission, index + 2, expected, decision)));
    const successes = results.filter(result => result.status === 'fulfilled');
    const failures = results.filter(result => result.status === 'rejected');
    assert.equal(successes.length, 1, failures.map(result => result.reason.message).join(', '));
    assert.equal(failures[0].reason.message, conflict);
    assert.equal(successes[0].value.became_released_approved, decision === 'approved');
    return stamp(results.indexOf(successes[0]) + 2);
  }

  const client = clients[0];
  await save(client, first, 1, null);
  const winningDraft = await race(first, stamp(1), null, 'STALE_GRADE');
  // The old application must still be able to edit a draft after a code rollback.
  await save(client, first, 4, winningDraft, null, true);
  await assert.rejects(save(client, first, 5, winningDraft, null, true), /STALE_GRADE/);
  const returned = await save(client, first, 6, stamp(4), 'changes_requested');
  assert.equal(returned.became_released_approved, false);
  await assert.rejects(save(client, first, 7, stamp(6), 'approved'), /GRADE_RELEASED/);
  await submit(revision, 2);
  await assert.rejects(save(client, first, 8, stamp(6)), /STALE_SUBMISSION/);
  await save(client, revision, 1, null);
  const winningRelease = await race(revision, stamp(1), 'approved', 'GRADE_RELEASED');
  await assert.rejects(save(client, revision, 5, winningRelease), /GRADE_RELEASED/);
  const durable = await db.query(
    "select decision, released, feedback, graded_at from public.grades where submission_id=$1", [revision],
  );
  const editNumber = new Date(winningRelease).getUTCMilliseconds();
  assert.deepEqual(durable.rows, [{ decision: 'approved', released: true,
    feedback: { en: 'Edit ' + editNumber, vi: 'Bản ' + editNumber },
    graded_at: new Date(winningRelease) }]);
  const audit = await db.query(
    "select count(*)::int n from public.audit_log where target_id=$1 and action='submission.grade'", [revision],
  );
  assert.equal(audit.rows[0].n, 2, 'Only one draft and one successful approval may be logged');
}
