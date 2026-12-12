#!/usr/bin/env node
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { loadPGlite } from './lib/admin-db-harness.mjs';
import { createFullAdminDatabase } from './verify-admin-migrations.mjs';
const loaded = await loadPGlite(process.env.PGLITE_MODULE_PATH);
let db;
try {
  db = await createFullAdminDatabase(loaded.PGlite, { until: '20261212000400_teacher_summaries.sql', hostedFunctionDefaults: true });
  const admin='98000000-0000-4000-8000-000000000001';
  const teacher='98000000-0000-4000-8000-000000000002';
  const assistant='98000000-0000-4000-8000-000000000003';
  const learner='98000000-0000-4000-8000-000000000004';
  const readOnly='98000000-0000-4000-8000-000000000006';
  const globalTeacher='98000000-0000-4000-8000-000000000005';
  const version='98000000-0000-4000-8000-000000000010';
  await db.exec(`
    insert into auth.users(id,email) values ('${admin}','assignment-admin@example.test'),('${teacher}','assignment-teacher@example.test'),('${assistant}','assignment-assistant@example.test'),('${learner}','assignment-learner@example.test'),('${globalTeacher}','assignment-global@example.test'),('${readOnly}','assignment-readonly@example.test');
    insert into public.branch_memberships(user_id,branch_id) values ('${admin}','ans'),('${teacher}','ans'),('${assistant}','ans'),('${learner}','ans'),('${readOnly}','ans');
    insert into public.role_assignments(user_id,role_definition_id,branch_id) values ('${admin}','school_admin','ans'),('${teacher}','teacher','ans'),('${assistant}','teacher','ans');
    insert into public.role_definitions(id,name,scope_kind,permissions) values ('test_global_teacher','Global teaching capability','central',array['learning.read','submission.grade']);
    insert into public.role_definitions(id,name,scope_kind,permissions) values ('test_readonly_teacher','Learning read only','branch',array['learning.read','grading.read','grading.manage']);
    insert into public.role_assignments(user_id,role_definition_id,branch_id) values ('${readOnly}','test_readonly_teacher','ans');
    insert into public.role_assignments(user_id,role_definition_id) values ('${globalTeacher}','test_global_teacher');
    insert into public.courses(id,owner_id,status) values ('assignment-course','${admin}','published'),('foreign-course','${admin}','published');
    insert into public.course_versions(id,course_id,version,manifest,checksum,summary,published_by) values ('${version}','assignment-course',1,'{}','fixture','{}','${admin}');
    update public.courses set current_version_id='${version}' where id='assignment-course';
    insert into public.course_version_outline(version_id,course_id,outline,meta,access,completion,skills,languages,default_language)
      values ('${version}','assignment-course','{}','{"title":{"vi":"Khóa học","en":"Course"}}','{"scope":"global"}','{}','{}',array['vi'],'vi');
    update public.profiles set branch_id='ans' where id='${learner}';
    insert into public.enrollments(user_id,course_id,course_version_id) values ('${learner}','assignment-course','${version}');
  `);
  const replace=(actor,revision,teachers,course='assignment-course',branch='ans')=>db.query('select public.replace_course_teachers($1,$2,$3,$4,$5) result',[actor,course,branch,revision,JSON.stringify(teachers)]).then(r=>r.rows[0].result);
  const primary={userId:teacher,role:'primary'};
  const secondary={userId:assistant,role:'assistant'};
  const permits=(actor,course='assignment-course',branch='ans',permission='submission.grade')=>db.query('select public.teaching_has_course_permission($1,$2,$3,$4) allowed',[actor,permission,course,branch]).then(r=>r.rows[0].allowed);
  assert.equal(await permits(teacher),false,'Teaching capability alone does not grant course access');
  assert.equal(await permits(globalTeacher),false,'Global teaching capability does not bypass assignment');
  assert.equal(await permits(admin,'assignment-course','ans','learning.read'),true,'School admin scope-all covers learning, preserving base permissions');
  assert.equal(await permits(admin,'assignment-course','other','learning.read'),false,'School admin bypass is confined to its school');
  const summaries = (actor = admin, schools = ['ans'], missing = false, page = 1, size = 1, courseId = null) =>
    db.query("select public.teaching_teacher_summaries($1,$2,'en',$3,$4,$5,$6) result",
      [actor, schools, page, size, missing, courseId]).then(r => r.rows[0].result);
  const initial = await summaries(admin, ['ans'], true);
  assert.equal(initial.courses[0].title, 'Course');
  assert.equal(initial.courses[0].revision, 0);
  assert.equal(initial.hasMore, false);
  assert.deepEqual(await summaries(admin, ['ans'], false, 1, 10, 'foreign-course'), { courses: [], hasMore: false });
  await assert.rejects(summaries(teacher), /Permission denied/);
  await assert.rejects(summaries(admin, ['ans','other'], true), /Permission denied/);
  await assert.rejects(summaries(admin, ['ans'], false, 1, 51), /Invalid summary/);
  const first=await replace(admin,0,[primary,secondary]);
  const assignedSummary = (await summaries()).courses[0];
  assert.equal(assignedSummary.revision, first.revision);
  assert.deepEqual(assignedSummary.teachers, first.teachers);
  assert.deepEqual((await summaries(admin, ['ans'], true)).courses, []);
  await db.exec(`
    insert into public.courses(id,owner_id,status) values ('second-course','${admin}','published');
    insert into public.course_versions(id,course_id,version,manifest,checksum,summary,published_by)
      values ('98000000-0000-4000-8000-000000000011','second-course',1,'{}','fixture','{}','${admin}');
    update public.courses set current_version_id='98000000-0000-4000-8000-000000000011' where id='second-course';
    insert into public.course_version_outline(version_id,course_id,outline,meta,access,completion,skills,languages,default_language)
      values ('98000000-0000-4000-8000-000000000011','second-course','{}','{"title":"Second"}','{"scope":"branches","branchIds":["ans"]}','{}','{}',array['vi'],'vi');
  `);
  assert.equal((await summaries()).hasMore, true);
  const next = await summaries(admin, ['ans'], false, 2);
  assert.equal(next.hasMore, false);
  assert.equal(next.courses[0].title, 'Second');
  assert.equal((await summaries(admin, ['ans'], true)).courses[0].courseId, 'second-course');
  assert.equal(first.revision,1); assert.equal(first.teachers.length,2);
  assert.equal(await permits(teacher),true); assert.equal(await permits(teacher,'foreign-course'),false);
  assert.equal(await permits(teacher,'assignment-course','other'),false); assert.equal(await permits(teacher,'assignment-course',null),false);
  assert.equal(await permits(admin),false,'School admin does not receive grading automatically');
  await assert.rejects(replace(teacher,1,[primary]),/Permission denied/);
  await assert.rejects(replace(admin,0,[primary]),/assignments changed/);
  await assert.rejects(replace(admin,1,[secondary]),/Invalid teachers/);
  await assert.rejects(replace(admin,1,[primary,{...secondary,role:'primary'}]),/Invalid teachers/);
  await assert.rejects(replace(admin,1,[primary,primary]),/Invalid teachers/);
  await assert.rejects(replace(admin,1,[{userId:learner,role:'primary'}]),/teaching capability/);
  await assert.rejects(replace(admin,1,[{userId:readOnly,role:'primary'}]),/teaching capability/);
  await db.exec(`
    insert into public.course_versions(id,course_id,version,manifest,checksum,summary,published_by)
      values ('98000000-0000-4000-8000-000000000012','assignment-course',2,'{}','private','{}','${admin}');
    insert into public.course_version_outline(version_id,course_id,outline,meta,access,completion,skills,languages,default_language)
      values ('98000000-0000-4000-8000-000000000012','assignment-course','{}','{"title":"Restricted"}','{"scope":"branches","branchIds":["other"]}','{}','{}',array['vi'],'vi');
    update public.courses set current_version_id='98000000-0000-4000-8000-000000000012' where id='assignment-course';
  `);
  assert.equal((await summaries()).courses[0].title, 'Course', 'A pinned enrollment cannot expose a different school’s newer title');
  await db.exec(`update public.courses set current_version_id='${version}' where id='assignment-course'`);
  const candidateList=(await db.query('select public.teaching_teacher_options($1,$2) result',[admin,'ans'])).rows[0].result;
  assert.ok(!candidateList.teachers.some(row=>row.userId===readOnly),'Learning/read-only or grading-only capability does not admit candidate without an enterable teaching destination');
  await assert.rejects(replace(admin,0,[primary],'foreign-course'),/Course not found/);
  const learnerRead=(await db.query('select public.teaching_course_teachers($1,$2,null) result',[learner,'assignment-course'])).rows[0].result;
  assert.equal(learnerRead.branchId,'ans'); assert.equal(learnerRead.teachers.length,2); assert.ok(!('userId' in learnerRead.teachers[0]));
  await db.exec(`update public.profiles set branch_id=null where id='${learner}'; update public.enrollments set status='completed' where user_id='${learner}'`);
  assert.equal((await db.query('select public.teaching_course_teachers($1,$2,null) result',[learner,'assignment-course'])).rows[0].result.branchId,'ans','Completed enrollment retains original branch after profile transfer');
  await assert.rejects(db.query('select public.teaching_course_teachers($1,$2,$3)',[learner,'assignment-course','other']),/Permission denied/);
  await db.exec(`update public.branch_memberships set status='suspended' where user_id='${teacher}'`);
  assert.equal(await permits(teacher),false);
  await assert.rejects(replace(admin,1,[primary]),/active/);
  const options=(await db.query('select public.teaching_teacher_options($1,$2,1,1) result',[admin,'ans'])).rows[0].result;
  assert.equal(options.teachers.length,1); assert.equal(options.hasMore,true,'Eligible school admin + assistant paginate by active capabilities');
  const activeRead=(await db.query('select public.teaching_course_teachers($1,$2,$3) result',[admin,'assignment-course','ans'])).rows[0].result;
  assert.equal((await summaries(admin, ['ans'], true)).courses[0].courseId, 'assignment-course', 'Inactive primary needs replacement');
  assert.deepEqual((await summaries()).courses[0].teachers, activeRead.teachers);
  assert.equal(activeRead.teachers.length,2,'Manager sees full stored group, including teachers who must be replaced');
  const activeLearnerRead=(await db.query('select public.teaching_course_teachers($1,$2,null) result',[learner,'assignment-course'])).rows[0].result;
  assert.equal(activeLearnerRead.teachers.length,1,'Learner sees only currently active teachers');
  await db.exec(`update public.branch_memberships set status='active' where user_id='${teacher}'; alter table public.audit_log add constraint reject_assignment_audit check(action<>'teaching.assignment.replace') not valid`);
  await assert.rejects(replace(admin,1,[]),/reject_assignment_audit/);
  assert.equal((await db.query("select revision from public.course_teaching_groups where course_id='assignment-course'")).rows[0].revision,1,'Audit failure rolls back group revision');
  assert.equal((await db.query("select count(*)::integer n from public.course_teaching_assignments")).rows[0].n,2,'Audit failure rolls back replacement');
  await db.exec('alter table public.audit_log drop constraint reject_assignment_audit');
  await db.exec('set role service_role');
  const cleared=await replace(admin,1,[]);
  const clearedSummary = (await summaries()).courses[0];
  assert.equal(clearedSummary.revision, 2);
  assert.deepEqual(clearedSummary.teachers, []);
  await db.exec('reset role'); assert.equal(cleared.revision,2); assert.deepEqual(cleared.teachers,[]);
  await assert.rejects(replace(admin,1,[primary]),/assignments changed/);
  assert.equal((await replace(admin,2,[primary])).revision,3,'Cleared group revision survives absence of teachers');
  const assigned=(await db.query("select public.teaching_assigned_courses($1,'en') result",[teacher])).rows[0].result;
  assert.equal(assigned.courses[0].title,'Course');
  assert.deepEqual((await db.query("select public.teaching_assigned_courses($1,'vi') result",[learner])).rows[0].result,{courses:[]});
  await db.exec(`delete from public.enrollments where user_id='${learner}'; insert into public.enrollments(user_id,course_id,course_version_id) values ('${learner}','assignment-course','${version}')`);
  assert.deepEqual((await db.query('select public.teaching_course_teachers($1,$2,null) result',[learner,'assignment-course'])).rows[0].result,{courseId:'assignment-course',branchId:null,branchScopeKnown:false,revision:0,teachers:[]});
  await db.exec(`update public.user_accounts set status='suspended',suspended_at=now() where user_id='${teacher}'`);
  assert.equal(await permits(teacher),false);
  assert.deepEqual((await db.query('select public.teaching_assigned_courses($1) result',[teacher])).rows[0].result,{courses:[]});
  const privileges=(await db.query(`select has_table_privilege('service_role','public.course_teaching_assignments','insert') direct_write,
    has_function_privilege('authenticated','public.replace_course_teachers(uuid,text,text,integer,jsonb)','execute') client_rpc,
    has_function_privilege('anon','public.teaching_course_scope(uuid,text)','execute') anon_scope`)).rows[0];
  assert.deepEqual(privileges,{direct_write:false,client_rpc:false,anon_scope:false});
  const summaryPrivileges = (await db.query(`
    select has_function_privilege('authenticated', 'public.teaching_teacher_summaries(uuid,text[],text,integer,integer,boolean,text)', 'execute') auth,
      has_function_privilege('anon', 'public.teaching_teacher_summaries(uuid,text[],text,integer,integer,boolean,text)', 'execute') anon`)).rows[0];
  assert.deepEqual(summaryPrivileges, { auth: false, anon: false });
  const audit=(await db.query("select before,after from public.audit_log where action='teaching.assignment.replace' order by id")).rows;
  assert.deepEqual(audit.map(row=>row.after.revision),[1,2,3]);
  const role=(await db.query("select permissions from public.role_definitions where id='school_admin'")).rows[0].permissions;
  assert.ok(role.includes('teaching.assignment.manage')); assert.ok(role.includes('teaching.scope.all')); assert.ok(!role.includes('submission.grade'));
  console.log('Teacher assignment replacement, revisions, eligibility, historical learner reads, SQL scopes, audit rollback and grants passed.');
} finally {
  if(db) await db.close();
  if(loaded.temporaryPrefix) rmSync(loaded.temporaryPrefix,{recursive:true,force:true});
}
