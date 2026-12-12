#!/usr/bin/env node
// Run with node scripts/verify-grading-queue.mjs against disposable PostgreSQL.
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { loadPGlite } from './lib/admin-db-harness.mjs';
import { createFullAdminDatabase } from './verify-admin-migrations.mjs';

const loaded = await loadPGlite(process.env.PGLITE_MODULE_PATH);
let db;
try {
  db = await createFullAdminDatabase(loaded.PGlite, {
    until: '20261212000100_grading_queue.sql', hostedFunctionDefaults: true,
  });
  const id = n => '91000000-0000-4000-8000-' + String(n).padStart(12, '0');
  const users = [1, 2, 3, 4, 5, 6, 7].map(id);
  const [teacher, manager, learner, other, unknown, global, central] = users;
  const [v1, v2, foreign] = [11, 12, 13].map(id);
  const stamp = '2026-12-01T01:30:00.123456Z';
  await db.exec(`
    insert into auth.users(id,email) values ${users.map((user, i) => "('" + user + "','grading" + i + "@example.test')").join(',')};
    insert into public.branch_memberships(user_id,branch_id) values
      ('${teacher}','ans'),('${manager}','ans'),('${learner}','ans'),('${other}','vinsmc');
    insert into public.role_assignments(user_id,role_definition_id,branch_id) values
      ('${teacher}','teacher','ans'),('${manager}','school_admin','ans');
    insert into public.role_definitions(id,name,scope_kind,permissions) values
      ('test_grading','Global grading capability','central',array['submission.grade']);
    insert into public.role_assignments(user_id,role_definition_id) values
      ('${global}','test_grading'),('${central}','central_admin');
    insert into public.courses(id,owner_id,status) values
      ('grading-course','${manager}','published'),('foreign-course','${manager}','published');
    insert into public.course_versions(id,course_id,version,manifest,checksum,summary,published_by) values
      ('${v1}','grading-course',1,'{}','v1','{}','${manager}'),
      ('${v2}','grading-course',2,'{}','v2','{}','${manager}'),
      ('${foreign}','foreign-course',1,'{}','v1','{}','${manager}');
    update public.courses set current_version_id='${v2}' where id='grading-course';
    insert into public.course_version_items(version_id,item_id,kind,source,grading,checksum)
      select v.id,i.item,i.kind,'{}','{}','fixture' from public.course_versions v
      cross join (values ('essay','assignment'),('final','exam')) i(item,kind)
      where v.course_id in ('grading-course','foreign-course');
    update public.profiles set branch_id='ans',display_name='Learner' where id='${learner}';
    update public.profiles set branch_id='vinsmc' where id='${other}';
    insert into public.enrollments(user_id,course_id,course_version_id) values
      ('${learner}','grading-course','${v1}'),('${learner}','foreign-course','${foreign}'),
      ('${other}','grading-course','${v1}'),('${unknown}','grading-course','${v1}');
    select public.replace_course_teachers('${manager}','grading-course','ans',0,
      '[{"userId":"${teacher}","role":"primary"}]');

    -- Exactly 50 assignments tie with the exam at the page boundary.
    insert into public.assignment_submissions(id,user_id,course_version_id,item_id,block_id,attempt_no,payload,submitted_at)
      select ('91000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid,
        '${learner}','${v1}','essay','block-'||n,1,'{"private":"hidden"}','${stamp}'
      from generate_series(101,150) n;
    insert into public.assignment_submissions(id,user_id,course_version_id,item_id,block_id,attempt_no,payload,submitted_at) values
      ('${id(21)}','${learner}','${v1}','essay','retry',1,'{}','2026-01-01'),
      ('${id(22)}','${learner}','${v1}','essay','retry',2,'{}','2026-12-02'),
      ('${id(23)}','${learner}','${v1}','essay','closed',1,'{}','2026-02-01'),
      ('${id(24)}','${learner}','${v1}','essay','closed',2,'{}','2026-03-01'),
      ('${id(25)}','${learner}','${v1}','essay',null,1,'{}','2026-02-02'),
      ('${id(26)}','${learner}','${v1}','essay',null,2,'{}','2026-12-03'),
      ('${id(27)}','${other}','${v1}','essay','other-school',1,'{}','2026-02-02'),
      ('${id(28)}','${unknown}','${v1}','essay','no-school',1,'{}','2026-02-02'),
      ('${id(29)}','${learner}','${foreign}','essay','other-course',1,'{}','2026-02-02');
    insert into public.grades(submission_id,user_id,grader_id,total_points,max_points,decision,released) values
      ('${id(22)}','${learner}','${teacher}',0,1,'approved',false),
      ('${id(23)}','${learner}','${teacher}',1,1,'approved',true),
      ('${id(25)}','${learner}','${teacher}',0,1,'changes_requested',true);
    insert into public.exam_attempts(id,user_id,course_version_id,item_id,attempt_no,status,question_set,grading_snapshot,submitted_at) values
      ('${id(101)}','${learner}','${v1}','final',1,'pending_manual','{}','{}','${stamp}'),
      ('${id(32)}','${learner}','${v1}','final',2,'graded','{}','{}','2026-12-02'),
      ('${id(33)}','${learner}','${v1}','final',3,'graded','{}','{}','2026-12-02'),
      ('${id(34)}','${learner}','${v1}','final',4,'in_progress','{}','{}',null),
      ('${id(35)}','${other}','${v1}','final',1,'pending_manual','{}','{}','2026-12-02'),
      ('${id(36)}','${unknown}','${v1}','final',1,'pending_manual','{}','{}','2026-12-02'),
      ('${id(37)}','${learner}','${foreign}','final',1,'pending_manual','{}','{}','2026-12-02');
    insert into public.exam_answers(attempt_id,user_id,question_id,manual_points,graded_by)
      values ('${id(32)}','${learner}','essay',0,'${teacher}');
    update public.enrollments set course_version_id='${v2}' where user_id='${learner}' and course_id='grading-course';
    insert into public.exam_attempts(id,user_id,course_version_id,item_id,attempt_no,status,question_set,grading_snapshot,submitted_at) values
      ('${id(38)}','${learner}','${v2}','final',1,'pending_manual','{}','{}','2026-12-04');
    update public.profiles set branch_id='vinsmc' where id='${learner}';
  `);

  const queue = async ({ actor = teacher, branch, course, version, item, assessment, kind, status = 'pending', cursor, limit = 50, allSchools = false } = {}) =>
    (await db.query('select public.grading_queue($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) result', [
      actor, branch ?? null, course ?? null, version ?? null, item ?? null, assessment ?? null, kind ?? null, status,
      cursor?.submitted_at ?? null, cursor?.kind ?? null, cursor?.id ?? null, limit, allSchools,
    ])).rows[0].result;

  const reports = await db.query(`select count(*)::integer n from public.grading_workload($1,'ans',true) where pending`, [teacher]);
  assert.equal(reports.rows[0].n, 54, 'Reports use the same pending workload');
  for (const role of ['anon', 'authenticated', 'service_role']) {
    await db.exec('set role ' + role);
    await assert.rejects(db.query('select * from public.grading_workload($1)', [teacher]), error => error.code === '42501');
    if (role !== 'service_role') await assert.rejects(queue(), error => error.code === '42501');
    await db.exec('reset role');
  }
  await db.exec('set role service_role');
  const first = await queue();
  assert.deepEqual(first.summary, { pending: 54, assignments: 52, exams: 2, completed: 3 });
  assert.equal(first.total, 54);
  assert.equal(first.hasPrevious, false);
  assert.equal(first.hasMore, true);
  assert.deepEqual(first.items.map(row => row.id), Array.from({ length: 50 }, (_, i) => id(101 + i)));
  assert.ok(first.items[0].submitted_at.includes('.123456'));
  assert.ok(first.items.every(row => row.branch_id === 'ans' && row.learner_name === 'Learner'));
  assert.ok(!JSON.stringify(first).match(/user_id|payload|grading_snapshot|question_set|feedback/));
  assert.ok(first.options.every(o => o.course_id === 'grading-course' && o.branch_id === 'ans'));
  const second = await queue({ cursor: first.items.at(-1) });
  assert.deepEqual(second.items.map(row => row.id), [id(101), id(22), id(26), id(38)]);
  assert.equal(second.items[0].kind, 'exam');
  assert.equal(second.items[1].status, 'in_review');
  assert.equal(second.hasMore, false);
  assert.equal(second.hasPrevious, true);
  assert.equal(second.previous, null);
  assert.deepEqual(second.summary, first.summary);
  const third = await queue({ cursor: first.items[39], limit: 20 });
  assert.equal(third.previous.id, id(120));
  assert.deepEqual((await queue({ cursor: third.previous, limit: 20 })).items, first.items.slice(20, 40));
  assert.deepEqual((await queue({ status: 'completed' })).items.map(row => row.id), [id(23), id(25), id(32)]);
  assert.equal((await queue({ status: 'all' })).total, 57);
  assert.equal((await queue({ branch: 'ans', course: 'grading-course', version: v2, item: 'final', kind: 'exam' })).total, 1);
  assert.equal((await queue({ assessment: 'retry', kind: 'assignment', status: 'in_review' })).total, 1);
  const empty = await queue({ course: 'foreign-course' });
  assert.equal(empty.total, 0);
  assert.deepEqual(empty.options, first.options);
  assert.equal((await queue({ branch: 'vinsmc' })).options.length, 0);
  for (const actor of [global, manager, learner]) assert.deepEqual((await queue({ actor })).options, []);
  assert.equal((await queue({ actor: central })).total, 60, 'Central scope-all includes unknown history');
  assert.equal((await queue({ actor: central, branch: 'ans' })).total, 56);
  const scoped = await queue({ actor: central, branch: 'ans', allSchools: true });
  assert.equal(scoped.total, 56);
  assert.ok(scoped.options.some(option => option.branch_id === 'vinsmc'));
  assert.ok(scoped.items.every(row => row.branch_id === 'ans'));
  assert.deepEqual((await queue({ branch: 'vinsmc', allSchools: true })).options, []);
  await assert.rejects(queue({ limit: 51 }), error => error.code === '22023');
  await assert.rejects(queue({ cursor: { id: id(101) } }), error => error.code === '22023');
  await db.exec(`reset role; update public.branch_memberships set status='suspended' where user_id='${teacher}'`);
  assert.equal((await queue()).total, 0);
  await db.exec(`update public.branch_memberships set status='active' where user_id='${teacher}';
    select public.replace_course_teachers('${manager}','grading-course','ans',1,'[]')`);
  assert.equal((await queue()).total, 0);
  console.log('Unified grading workload, teaching scope, filters, grants and cross-kind keyset pagination passed.');
} finally {
  if (db) await db.close();
  if (loaded.temporaryPrefix) rmSync(loaded.temporaryPrefix, { recursive: true, force: true });
}
