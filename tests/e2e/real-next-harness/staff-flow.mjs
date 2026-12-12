// Run on a fresh isolated stack, using only the local manifest and its private CA.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { request } from 'node:https';
import { createStudioFixtureClient } from '../../../scripts/lib/studio-postgres-fixture.mjs';
import { readLocalManifest } from './manifest.mjs';

const fixture = readLocalManifest(process.argv[2]);
const ca = readFileSync(fixture.ca);
const { branch, actors, courseId, itemId, answers } = fixture;
async function call(name, path, { method = 'GET', body, workspace, expected = 200, extra = {} } = {}) {
  const url = new URL(path, fixture.appOrigin);
  assert.equal(url.origin, fixture.appOrigin);
  const { cookie, userId } = actors[name];
  const headers = {
    cookie: cookie.name + '=' + cookie.value + '; locale=en',
    origin: fixture.appOrigin,
    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    ...(workspace ? {
      'x-vfuture-staff-workspace': workspace,
      'x-vfuture-staff-actor': userId,
      'x-vfuture-staff-scope': 'central',
      'x-vfuture-expected-saved-scope': '',
    } : {}),
    ...extra,
  };
  const result = await new Promise((resolve, reject) => {
    const req = request(url, { method, ca, headers, family: 4 }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode, text: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject);
    req.setTimeout(60000, () => req.destroy(new Error('Local staff request timed out')));
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
  assert.equal(result.status, expected, method + ' ' + url.pathname + ' returned ' + result.status);
  if (!path.startsWith('/api/')) {
    assert.match(result.text, /<h1\b/);
    return;
  }
  const payload = JSON.parse(result.text);
  return expected < 300 ? payload.data : payload.error;
}

for (const path of ['/studio', '/admin', '/grading', '/grading/queue']) await call('owner', path);
const manage = { workspace: 'admin', method: 'POST' };
const invitation = await call('owner', '/api/v1/admin/invitations', {
  ...manage, body: { branchId: branch, roleId: null, email: 'invite@routing.example.test' }, expected: 201,
});
const replacement = await call('owner', '/api/v1/admin/invitations/' + invitation.id + '/reissue', {
  ...manage, expected: 201,
});
assert.notEqual(replacement.id, invitation.id);
assert.notEqual(replacement.inviteUrl, invitation.inviteUrl);
await call('owner', '/api/v1/admin/invitations/' + replacement.id + '/revoke', manage);

const newId = 'staff-school-course';
const course = JSON.parse(readFileSync(new URL('../../../src/content-engine/fixtures/minimal/course.json', import.meta.url)));
course.id = newId;
course.access = { scope: 'branches', branchIds: [branch] };
delete course.relatedOpportunities;
course.modules[0].items = [course.modules[0].items[1]];
const write = { workspace: 'studio', method: 'POST' };
await call('owner', '/api/v1/studio/courses/import', { ...write, body: { text: JSON.stringify(course) } });
const content = '/api/v1/studio/content/course/' + newId;
const workflow = await call('owner', content + '/workflow', { workspace: 'studio' });
const expectedRevision = workflow.content.revisionKey;
await call('owner', content + '/reviews', { ...write, body: { expectedRevision }, expected: 201 });
const submitted = await call('owner', content + '/workflow', { workspace: 'studio' });
const checklist = { outcomesReviewed: true, answerKeysVerified: true, accessibilityReviewed: true,
  ageAppropriate: true, linksValid: true, warningsAcknowledged: true };
const publication = await call('owner', '/api/v1/studio/reviews/' + submitted.activeReview.id + '/approve-and-publish',
  { ...write, body: { expectedRevision, note: 'Reviewed synthetic assignment', checklist } });
assert.equal(publication.status, 'published');
const list = await call('owner', '/api/v1/teaching/teacher-summaries?branchId=' + branch, { workspace: 'admin' });
assert.ok(list.courses.some(course => course.courseId === courseId));
assert.ok(list.courses.some(course => course.courseId === newId));
await call('owner', '/api/v1/admin/users/' + actors.other.userId, { ...manage, method: 'PATCH',
  body: { action: 'role', roleId: 'teacher', branchId: branch, enabled: true } });
const teachersPath = '/api/v1/teaching/courses/' + courseId + '/teachers?branchId=' + branch;
const assign = (expectedRevision, teachers) => call('owner', teachersPath, { ...manage, method: 'PUT',
  body: { branchId: branch, expectedRevision, teachers } });
const assigned = await assign(0, [{ userId: actors.other.userId, role: 'primary' }]);
assert.equal(assigned.teachers[0].userId, actors.other.userId);
const queue = '/api/v1/grading/queue?courseId=' + courseId + '&locale=en';
await call('learner', queue, { expected: 403 });
const { attemptId } = await call('learner', '/api/v1/exams/' + itemId + '/attempts', { method: 'POST', body: { courseId } });
const learner = '/api/v1/exams/attempts/' + attemptId;
await call('learner', learner + '/answers', { method: 'PUT', body: { answers } });
await call('learner', learner + '/submit', { method: 'POST' });
const pending = await call('owner', queue, { workspace: 'grading' });
assert.equal(pending.items[0]?.id, attemptId);
assert.equal(pending.summary.exams, 1);
assert.equal((await call('other', queue)).total, 1);
await assign(assigned.revision, []);
assert.equal((await call('other', queue)).total, 0);
const detail = '/api/v1/studio/grading/exams/' + attemptId;
const before = await call('owner', detail, { workspace: 'grading' });
assert.ok(before.manualGrading.outstanding.length);
const grading = '/api/v1/studio/exams/attempts/' + attemptId;
const finish = { method: 'POST', body: {}, workspace: 'grading' };
const stale = await call('owner', grading + '/complete-grading', {
  ...finish, extra: { 'x-vfuture-staff-actor': actors.other.userId }, expected: 409,
});
assert.equal(stale.code, 'ACTOR_CHANGED');
for (const questionId of before.manualGrading.outstanding) {
  const question = before.questions.find(q => q.questionId === questionId);
  assert.notEqual(question.type, 'question_group');
  await call('owner', grading + '/manual-grade', {
    ...finish, body: { branchId: branch, questionId, points: question.maxPoints, feedback: 'Reviewed locally' },
  });
}
assert.equal((await call('owner', detail, { workspace: 'grading' })).manualGrading.complete, true);
const privateReview = await call('learner', learner + '/review');
assert.ok(!JSON.stringify(privateReview).includes('Reviewed locally'));
const completed = await call('owner', grading + '/complete-grading', finish);
assert.equal(completed.transitioned, true);
assert.equal(completed.attempt.releasedAt, null);
assert.equal((await call('owner', grading + '/complete-grading', finish)).transitioned, false);
assert.equal((await call('owner', queue, { workspace: 'grading' })).total, 0);
const review = await call('learner', learner + '/review');
assert.equal(review.score.points, completed.attempt.points);
assert.equal(review.revealed?.correctAnswers, undefined);
assert.ok(JSON.stringify(review.manualFeedback).includes('Reviewed locally'));
console.log('Actual Next staff pages, teacher summaries, mixed queue, grading and learner visibility passed.');

const enrollment = await call('learner', '/api/v1/courses/' + newId + '/enroll', { method: 'POST' });
const dueAt = '2027-01-31T17:30:00.000Z';
await call('owner', '/api/v1/teaching/schedules', {
  workspace: 'grading', method: 'PUT',
  body: { branchId: branch, courseVersionId: enrollment.courseVersionId, itemId: 'hello', blockId: null, dueAt },
});
const tasks = await call('learner', '/api/v1/learning/tasks?courseId=' + newId);
assert.equal(Date.parse(tasks[0].dueAt), Date.parse(dueAt));
const calendar = await call('learner', '/api/v1/learning/calendar?courseId=' + newId +
  '&start=2027-01-31T17:00:00Z&end=2027-02-28T17:00:00Z');
assert.equal(calendar.timeZone, 'Asia/Ho_Chi_Minh');
assert.equal(Date.parse(calendar.events[0].at), Date.parse(dueAt));

const announcements = '/api/v1/teaching/announcements';
const feed = '/api/v1/learning/announcements?courseId=' + newId;
const draft = await call('owner', announcements, { ...finish,
  body: { branchId: branch, courseId: newId, title: 'Welcome', body: 'Read the instructions.' } });
assert.equal((await call('learner', feed)).length, 0);
const post = announcements + '/' + draft.announcement.id;
const published = await call('owner', post + '/publish', { ...finish, body: { expectedRevision: draft.announcement.revision } });
assert.equal((await call('learner', feed))[0].title, 'Welcome');
await call('owner', post + '/archive', { ...finish, body: { expectedRevision: published.announcement.revision } });
assert.equal((await call('learner', feed)).length, 0);

const work = await call('learner', '/api/v1/assignments/submit', { method: 'POST',
  body: { courseId: newId, itemId: 'hello', payload: { text: 'My introduction.' } } });
const submissionId = work.session.submissions[0].submissionId;
const assignment = '/api/v1/studio/submissions/' + submissionId + '/grade?branchId=' + branch;
const results = '/api/v1/learning/results?courseId=' + newId;
const decision = { rubricScores: {}, feedback: 'Clear introduction.', decision: 'approved' };
const saved = await call('owner', assignment, { ...finish, body: { ...decision, release: false } });
assert.equal((await call('learner', results)).length, 0);
const approval = { ...decision, release: true, expectedGradedAt: saved.submission.grade.gradedAt };
await call('owner', assignment, { ...finish, body: approval });
await call('owner', assignment, { ...finish, expected: 409, body: approval });
const feedback = (await call('learner', results))[0];
assert.equal(feedback.status, 'approved');
assert.equal(feedback.points, null);
assert.equal(feedback.passed, null);
console.log('Course approval, enrollment, staff access changes, calendar, announcements and feedback-only results passed.');

const db = createStudioFixtureClient(fixture.postgres);
await db.connect();
try {
  const { rows } = await db.query(`
    select c.course_id, c.status,
      (select count(*)::int from certificates where course_id=c.course_id and user_id=c.user_id) as certificates,
      (select count(*)::int from skill_evidence where ref_id=c.course_id and user_id=c.user_id) as skills,
      (select count(*)::int from xp_events where ref_id=c.course_id and user_id=c.user_id and kind='course_completed') as xp
    from course_completion_effects c where c.user_id=$1 and c.course_id=any($2::text[])
  `, [actors.learner.userId, [courseId, newId]]);
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.equal(row.status, 'done', row.course_id);
    assert.equal(row.certificates, 1);
    assert.equal(row.skills, 1);
    assert.equal(row.xp, 1);
  }
} finally { await db.end(); }
console.log('Both course completions recorded one certificate, one skill and one XP award each.');
