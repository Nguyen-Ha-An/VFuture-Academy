#!/usr/bin/env node
// Local only. The existing fixture owns both the PG17 process and its Unix socket.
import assert from 'node:assert/strict';
import { deriveCatalogContract, readRepairCatalog } from './forward-56-catalog.mjs';
import { rehearseAssignmentGrading } from './rehearse-assignment-grading.mjs';
import { withLocalAcademyDatabase } from './rehearse-forward-55.mjs';
import { applyAzureSchema, buildAzureSchema } from './schema.mjs';

if (process.argv.length !== 2) throw new Error('The staff rehearsal takes no arguments');

const files = [
  '20261128000100_scoped_course_creation.sql',
  '20261212000100_grading_queue.sql',
  '20261212000200_assignment_grading.sql',
  '20261212000300_invitation_reissue.sql',
  '20261212000400_teacher_summaries.sql',
  '20261212000500_staff_reports.sql',
];
const baseline = buildAzureSchema({ through: '20261128000001_academy_private_assignment_files.sql' });
assert.equal(baseline.receipt.migrations.length, 68);
assert.equal(baseline.receipt.schemaSha256, 'a138b53a12ca89911f789c7a01062c0aeb9df0fa851d92cd7e05c0d41055ccf5',
  'Review any change to the pre-staff Azure schema, including both Files journals');
const release = buildAzureSchema({ through: files.at(-1) });
const prior = new Set(baseline.steps.map(step => step.id));
const steps = release.steps.filter(step => !prior.has(step.id));
assert.deepEqual(steps.map(step => step.id), files.map(file => 'supabase/migrations/' + file));
assert.deepEqual(release.steps.filter(step => prior.has(step.id)), baseline.steps);

const grade = 'uuid,uuid,text,uuid,jsonb,numeric,numeric,jsonb,text,boolean,timestamptz,boolean';
const service = [
  'studio_create_course(text,uuid,jsonb,text)',
  'studio_import_course(text,uuid,jsonb,jsonb,text)',
  'grading_queue(uuid,text,text,uuid,text,text,text,text,timestamptz,text,uuid,integer,boolean)',
  'admin_management_read(uuid,text,text,text,jsonb)',
  'admin_management_write(uuid,text,text,text,jsonb)',
  'teaching_teacher_summaries(uuid,text[],text,integer,integer,boolean,text)',
  'studio_learning_report(uuid,text,text,date,date,text,boolean)',
];
const internal = [
  'grading_workload(uuid,text,boolean)',
  `grade_assignment_submission_before_teaching_scope(${grade},jsonb,jsonb)`,
  `grade_assignment_submission(${grade},text,jsonb,jsonb)`,
  'admin_management_read_before_reissue(uuid,text,text,text,jsonb)',
  'admin_management_write_before_reissue(uuid,text,text,text,jsonb)',
];
// The older Studio overloads and the guarded grading entry point must still work.
const retained = [
  'studio_create_course(text,uuid,jsonb)',
  'studio_import_course(text,uuid,jsonb,jsonb)',
  `grade_assignment_submission_guarded(${grade},jsonb,jsonb)`,
];

async function checkAccess(db) {
  const exposed = [...service, ...retained];
  const signatures = [...exposed, ...internal];
  const { rows } = await db.query(`
    select s.signature, has_function_privilege('service_role',p.oid,'execute') as service,
      has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute')
        or exists (select from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
          where a.grantee not in (p.proowner, 'service_role'::regrole)) as bypass
    from unnest($1::text[]) s(signature)
    join pg_proc p on p.oid=('public.' || s.signature)::regprocedure`, [signatures]);
  assert.equal(rows.length, signatures.length);
  for (const row of rows) {
    assert.equal(row.service, exposed.includes(row.signature), row.signature);
    assert.equal(row.bypass, false, row.signature);
  }
  const families = [...new Set(signatures.map(signature => signature.split('(')[0]))];
  const result = await db.query(`select count(*)::int n from pg_proc
    where pronamespace = 'public'::regnamespace and proname = any($1::text[])`, [families]);
  assert.equal(result.rows[0].n, signatures.length, 'Unexpected staff RPC overload');
}

async function catalog(db) {
  await db.query('begin read only');
  try { return await readRepairCatalog(db); }
  finally { await db.query('rollback'); }
}

async function journals(db) {
  return (await db.query(`select to_jsonb(r) as resource, to_jsonb(a) as assignment
    from public.resource_files_pilot r cross join public.academy_assignment_files a`)).rows;
}

const upgraded = await withLocalAcademyDatabase(async ({ db, connect }) => {
  await applyAzureSchema(db, baseline);
  const actor = '66000000-0000-4000-8000-000000000001';
  const version = '66000000-0000-4000-8000-000000000002';
  await db.query("insert into academy_identity.users(id,email) values($1,'staff@example.test')", [actor]);
  await db.query("insert into public.courses(id,owner_id,status) values('staff',$1,'published')", [actor]);
  await db.query(`insert into public.course_versions(id,course_id,version,manifest,checksum,summary,published_by)
    values($1,'staff',1,'{}','fixture','{}',$2)`, [version, actor]);
  await db.query(`insert into public.course_version_items(version_id,item_id,kind,source,grading,checksum)
    values($1,'task','assignment','{}','{}','fixture')`, [version]);
  await db.query(`insert into public.resources(id,document,status,owner_id,branch_scope)
    values('staff','{}','draft',$1,'{"scope":"global"}')`, [actor]);
  await db.query(`insert into public.resource_files_pilot(resource_id,operation_id,created_by,file_name,size_bytes,sha256,title)
    values('staff',gen_random_uuid(),$1,'public.pdf',30,repeat('a',64),'Fixture')`, [actor]);
  await db.query(`insert into public.academy_assignment_files
    (operation_id,asset_id,owner_id,course_id,course_version_id,item_id,filename,size_bytes,sha256,source_ref)
    values(gen_random_uuid(),'asset_staff',$1,'staff',$2,'task','private.pdf',30,repeat('b',64),'assignment/'||repeat('c',64))`,
    [actor, version]);
  const saved = await journals(db);
  assert.equal(saved.length, 1);
  const before = await catalog(db);

  // A failure after the final DDL must also restore every earlier rename and revoke.
  const last = steps.at(-1);
  const broken = [...steps.slice(0, -1), { ...last, sql: last.sql + '\n; select 1/0;' }];
  await assert.rejects(applyAzureSchema(db, { steps: broken }),
    error => error.code === '22012' && error.schemaStep === last.id);
  assert.deepEqual(await catalog(db), before, 'Failed upgrade left catalog changes');
  assert.deepEqual(await journals(db), saved);

  await applyAzureSchema(db, { steps });
  const after = await catalog(db);
  const expected = [...service, ...internal].map(signature => 'routine public.' + signature.split('(')[0]);
  assert.deepEqual(deriveCatalogContract(before, after).names, expected.sort(), 'Review the staff catalog change set');
  await checkAccess(db);
  assert.deepEqual(await journals(db), saved);
  await rehearseAssignmentGrading({ db, connect, actor, version });
  return after;
});

// A separate cluster gets fresh roles and the usual Azure bootstrap ordering.
await withLocalAcademyDatabase(async ({ db }) => {
  await applyAzureSchema(db, release);
  assert.deepEqual(await catalog(db), upgraded, 'Fresh and upgraded Azure catalogs diverge');
});
console.log('Local PG17 staff upgrade 68 → 74 passed rollback, Files journal preservation, RPC grants, concurrent grading and fresh catalog comparison.');
