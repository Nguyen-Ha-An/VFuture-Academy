-- This relation is private to the queue and aggregate reports. A reporting
-- capability must never be enough to browse individual student records.
create function public.grading_workload(
  p_actor_id uuid, p_branch_id text default null, p_for_reports boolean default false
) returns table (
  id uuid, kind text, user_id uuid, branch_id text, course_id text,
  course_version_id uuid, item_id text, assessment_id text, status text,
  submitted_at timestamptz, attempt_no integer, late boolean, pending boolean
) language sql stable security definer set search_path = public, pg_temp as $$
  with submissions as (
    -- Match the locator of the atomic write guard (0027), even after a
    -- transfer. An older attempt cannot be graded in its previous school.
    select s.id, s.user_id, case when s.branch_scope_known then s.branch_id end as branch_id,
      s.course_version_id, s.item_id, coalesce(s.block_id, s.item_id) as assessment_id,
      s.submitted_at, s.attempt_no, s.late, g.released,
      case when g.released then g.decision
           when g.id is not null or s.status <> 'submitted' then 'in_review'
           else 'submitted' end as status,
      max(s.attempt_no) over locator as latest,
      bool_or(g.released and g.decision = 'approved') over locator as approved
    from public.assignment_submissions s
    left join public.grades g on g.submission_id = s.id
    window locator as (partition by s.user_id, s.course_version_id, s.item_id, s.block_id)
  ), records as (
    -- Released revisions remain available in completed history. Only the
    -- latest, unapproved attempt can still require work.
    select s.id, 'assignment'::text as kind, s.user_id, s.branch_id, s.course_version_id,
      s.item_id, s.assessment_id, s.status, s.submitted_at, s.attempt_no, s.late,
      s.released is not true as pending
    from submissions s
    where s.released or (s.attempt_no = s.latest and s.approved is not true)
    union all
    select a.id, 'exam', a.user_id, case when a.branch_scope_known then a.branch_id end,
      a.course_version_id, a.item_id, a.item_id, a.status,
      coalesce(a.submitted_at, a.started_at), a.attempt_no, a.late, a.status = 'pending_manual'
    from public.exam_attempts a
    where a.status = 'pending_manual'
       or (a.status = 'graded' and exists (
         select 1 from public.exam_answers x where x.attempt_id = a.id and x.manual_points is not null
       ))
  ), candidates as materialized (
    select r.*, v.course_id
    from records r join public.course_versions v on v.id = r.course_version_id
    where p_branch_id is null or r.branch_id = p_branch_id
  ), permitted as materialized (
    -- Resolve live authority once per distinct historical course and school.
    select k.* from (select distinct c.course_id, c.branch_id from candidates c) k
    where case when p_for_reports then public.teaching_report_scope(p_actor_id, k.course_id, k.branch_id)
      else public.teaching_has_course_permission(p_actor_id, 'submission.grade', k.course_id, k.branch_id) end
  )
  select c.id, c.kind, c.user_id, c.branch_id, c.course_id, c.course_version_id,
    c.item_id, c.assessment_id, c.status, c.submitted_at, c.attempt_no, c.late, c.pending
  from candidates c join permitted k on k.course_id = c.course_id and k.branch_id is not distinct from c.branch_id
$$;
revoke all on function public.grading_workload(uuid,text,boolean) from public,anon,authenticated,service_role;

create function public.grading_queue(
  p_actor_id uuid, p_branch_id text default null, p_course_id text default null,
  p_course_version_id uuid default null, p_item_id text default null, p_assessment_id text default null,
  p_kind text default null, p_status text default 'pending',
  p_after_at timestamptz default null, p_after_kind text default null, p_after_id uuid default null,
  p_limit integer default 50, p_all_school_options boolean default false
) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_limit is null or p_limit not between 1 and 50
    or p_kind not in ('assignment', 'exam') or p_after_kind not in ('assignment', 'exam')
    or num_nonnulls(p_after_at, p_after_kind, p_after_id) not in (0, 3)
    or p_status is null or p_status not in ('pending', 'completed', 'all', 'submitted',
      'in_review', 'approved', 'changes_requested', 'pending_manual', 'graded') then
    raise exception using errcode = '22023', message = 'Invalid grading queue filter';
  end if;

  return (
    with workload as materialized (
      select w.*, v.version, b.name as branch_name
      from public.grading_workload(p_actor_id, case when p_all_school_options
        and public.authorization_has_permission(p_actor_id, 'submission.grade', 'central', null)
        then null else p_branch_id end) w
      join public.course_versions v on v.id = w.course_version_id
      left join public.branches b on b.id = w.branch_id
    ), options as (
      select distinct branch_id, branch_name, course_id, course_version_id, version, item_id, assessment_id, kind
      from workload
    ), filtered as (
      select * from workload
      where (p_branch_id is null or branch_id = p_branch_id)
        and (p_course_id is null or course_id = p_course_id)
        and (p_course_version_id is null or course_version_id = p_course_version_id)
        and (p_item_id is null or item_id = p_item_id)
        and (p_assessment_id is null or assessment_id = p_assessment_id)
        and (p_kind is null or kind = p_kind)
    ), matches as (
      select * from filtered
      where case p_status when 'all' then true when 'pending' then pending
        when 'completed' then not pending else status = p_status end
    ), page as (
      select * from matches
      where p_after_at is null or (submitted_at, kind, id) > (p_after_at, p_after_kind, p_after_id)
      order by submitted_at, kind, id limit p_limit + 1
    ), prior as (
      select submitted_at, kind, id from matches
      where p_after_at is not null and (submitted_at, kind, id) <= (p_after_at, p_after_kind, p_after_id)
      order by submitted_at desc, kind desc, id desc limit p_limit + 1
    )
    select jsonb_build_object(
      'total', (select count(*) from matches),
      'summary', (select jsonb_build_object(
        'pending', count(*) filter (where pending), 'completed', count(*) filter (where not pending),
        'assignments', count(*) filter (where pending and kind = 'assignment'),
        'exams', count(*) filter (where pending and kind = 'exam')
      ) from filtered),
      'options', coalesce((select jsonb_agg(to_jsonb(o) order by course_id, version, branch_id, item_id, assessment_id, kind)
        from options o), '[]'::jsonb),
      'hasMore', (select count(*) > p_limit from page),
      'hasPrevious', exists(select 1 from prior),
      'previous', (select to_jsonb(r) from prior r order by submitted_at desc, kind desc, id desc offset p_limit limit 1),
      'items', coalesce((select jsonb_agg(
        (to_jsonb(q) - 'user_id' - 'pending') || jsonb_build_object('learner_name',
          coalesce(nullif(btrim(p.display_name), ''), '@' || p.handle, ''))
        order by q.submitted_at, q.kind, q.id)
        from (select * from page order by submitted_at, kind, id limit p_limit) q
        join public.profiles p on p.id = q.user_id), '[]'::jsonb)
    )
  );
end $$;
revoke all on function public.grading_queue(uuid,text,text,uuid,text,text,text,text,timestamptz,text,uuid,integer,boolean)
  from public,anon,authenticated;
grant execute on function public.grading_queue(uuid,text,text,uuid,text,text,text,text,timestamptz,text,uuid,integer,boolean)
  to service_role;
