-- Keep the teaching/branch permission wrapper and its service-only signature intact.
-- Replace only its owner-only write function, retaining the learner revision lock from 0027.
create or replace function public.grade_assignment_submission_before_teaching_scope(
  p_submission_id uuid,
  p_user_id uuid,
  p_course_id text,
  p_grader_id uuid,
  p_rubric_scores jsonb,
  p_total_points numeric,
  p_max_points numeric,
  p_feedback jsonb,
  p_decision text,
  p_passed boolean,
  p_graded_at timestamptz,
  p_released boolean,
  p_audit_before jsonb,
  p_audit_after jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  stored_submission public.assignment_submissions%rowtype;
  existing_grade public.grades%rowtype;
  next_status text;
  became_released_approved boolean;
begin
  select submission.*
  into stored_submission
  from public.assignment_submissions as submission
  where submission.id = p_submission_id;

  if stored_submission.id is null then
    raise exception 'submission not found' using errcode = 'P0002';
  end if;
  if stored_submission.user_id is distinct from p_user_id then
    raise exception 'submission user does not match' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(
    concat_ws(
      ':',
      stored_submission.user_id::text,
      stored_submission.course_version_id::text,
      stored_submission.item_id,
      coalesce(stored_submission.block_id, '')
    ),
    0
  ));

  select submission.*
  into stored_submission
  from public.assignment_submissions as submission
  where submission.id = p_submission_id
  for update;

  if exists (
    select 1
    from public.assignment_submissions as newer
    where newer.user_id = stored_submission.user_id
      and newer.course_version_id = stored_submission.course_version_id
      and newer.item_id = stored_submission.item_id
      and newer.block_id is not distinct from stored_submission.block_id
      and (newer.attempt_no, newer.id) > (stored_submission.attempt_no, stored_submission.id)
  ) then
    raise exception 'STALE_SUBMISSION' using errcode = 'P0001';
  end if;

  select grade.*
  into existing_grade
  from public.grades as grade
  where grade.submission_id = p_submission_id
  for update;

  -- A returned decision belongs to that attempt, even when the learner may revise.
  -- An older approval also precludes a second award for this locator.
  if existing_grade.released or exists (
    select 1
    from public.assignment_submissions as prior
    join public.grades as grade on grade.submission_id = prior.id
    where prior.user_id = stored_submission.user_id
      and prior.course_version_id = stored_submission.course_version_id
      and prior.item_id = stored_submission.item_id
      and prior.block_id is not distinct from stored_submission.block_id
      and grade.released and grade.decision = 'approved'
  ) then
    raise exception 'GRADE_RELEASED' using errcode = 'P0001';
  end if;

  -- The service stamps its checked read revision in the audit preimage.
  -- The previous application included the timestamp inside the saved grade.
  -- Honor it on rollback while still checking for writes made since that read.
  if existing_grade.graded_at is distinct from (case
      when p_audit_before ? 'expectedGradedAt' then p_audit_before ->> 'expectedGradedAt'
      else p_audit_before #>> '{grade,graded_at}'
    end)::timestamptz
    or p_graded_at <= existing_grade.graded_at then
    raise exception 'STALE_GRADE' using errcode = 'P0001';
  end if;

  next_status := case when p_released then p_decision else 'in_review' end;
  became_released_approved := p_released and p_decision = 'approved';

  insert into public.grades as grade (
    submission_id,
    user_id,
    grader_id,
    rubric_scores,
    total_points,
    max_points,
    feedback,
    decision,
    passed,
    graded_at,
    released
  ) values (
    p_submission_id,
    p_user_id,
    p_grader_id,
    p_rubric_scores,
    p_total_points,
    p_max_points,
    p_feedback,
    p_decision,
    p_passed,
    p_graded_at,
    p_released
  )
  on conflict (submission_id) do update
  set user_id = excluded.user_id,
      grader_id = excluded.grader_id,
      rubric_scores = excluded.rubric_scores,
      total_points = excluded.total_points,
      max_points = excluded.max_points,
      feedback = excluded.feedback,
      decision = excluded.decision,
      passed = excluded.passed,
      graded_at = excluded.graded_at,
      released = excluded.released;

  update public.assignment_submissions
  set status = next_status
  where id = p_submission_id;

  insert into public.audit_log (
    actor_id, action, target_type, target_id, before, after
  ) values (
    p_grader_id,
    'submission.grade',
    'assignment_submission',
    p_submission_id::text,
    p_audit_before,
    p_audit_after
  );

  return jsonb_build_object(
    'id', p_submission_id,
    'status', next_status,
    'became_released_approved', became_released_approved
  );
end;
$$;

revoke all on function public.grade_assignment_submission_before_teaching_scope(uuid,uuid,text,uuid,jsonb,numeric,numeric,jsonb,text,boolean,timestamptz,boolean,jsonb,jsonb) from public, anon, authenticated, service_role;

-- The pre-0027 RPC must not bypass the scoped, revision-checked entry point.
revoke all on function public.grade_assignment_submission(uuid,uuid,text,uuid,jsonb,numeric,numeric,jsonb,text,boolean,timestamptz,boolean,text,jsonb,jsonb) from public, anon, authenticated, service_role;
