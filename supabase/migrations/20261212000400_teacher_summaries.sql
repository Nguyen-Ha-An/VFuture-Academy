-- One school per editor. The Admin home can request missing primaries across
-- its authorized schools. Check all the supplied schools before reading any.
create function public.teaching_teacher_summaries(
  p_actor_id uuid, p_branch_ids text[], p_locale text, p_page integer,
  p_page_size integer, p_missing_only boolean, p_course_id text
) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  school text;
begin
  if coalesce(cardinality(p_branch_ids), 0) < 1 or p_missing_only is null
    or (not p_missing_only and cardinality(p_branch_ids) <> 1)
    or p_locale is null or p_locale not in ('vi','en')
    or p_page is null or p_page not between 1 and 1000000
    or p_page_size is null or p_page_size not between 1 and 50 then
    raise exception using errcode = '22023', message = 'Invalid summary query';
  end if;
  foreach school in array p_branch_ids loop
    perform public.authorization_assert_actor(p_actor_id, 'admin.access', 'branch', school);
    perform public.authorization_assert_actor(p_actor_id, 'branch.read', 'branch', school);
    perform public.authorization_assert_actor(p_actor_id, 'teaching.assignment.manage', 'branch', school);
  end loop;

  return (
    with candidates as materialized (
      select b.id as branch_id, b.name as branch_name, c.id as course_id,
        coalesce(current_outline.meta, historical.meta)->'title' as title
      from public.branches b
      cross join public.courses c
      -- Prefer the current title only when this school can read the publication.
      left join public.course_version_outline current_outline
        on current_outline.version_id = c.current_version_id and current_outline.course_id = c.id
        and c.status = 'published' and (current_outline.access->>'scope' = 'global'
          or (current_outline.access->>'scope' = 'branches' and (current_outline.access->'branchIds') ? b.id))
      -- A historical enrollment does not grant access to newer private versions.
      left join lateral (
        select o.meta
        from public.enrollments e
        join public.course_version_outline o on o.version_id = e.course_version_id and o.course_id = e.course_id
        where current_outline.version_id is null and e.course_id = c.id
          and e.branch_id = b.id and e.branch_scope_known and e.status in ('active','completed')
        order by e.enrolled_at desc, e.course_version_id
        limit 1
      ) historical on true
      where b.id = any(p_branch_ids)
        and (current_outline.version_id is not null or historical.meta is not null)
        and (p_course_id is null or c.id = p_course_id)
        and (c.ownership_kind = 'central' or c.owner_branch_id = b.id)
        and (not p_missing_only or not exists (
          select 1 from public.course_teaching_assignments a
          where a.course_id = c.id and a.branch_id = b.id and a.role = 'primary'
            and public.teaching_candidate(a.user_id, b.id)
        ))
      order by b.id, c.id
      limit p_page_size + 1 offset (p_page - 1)::bigint * p_page_size
    ), page_rows as (
      select * from candidates order by branch_id, course_id limit p_page_size
    )
    select jsonb_build_object(
      'hasMore', (select count(*) > p_page_size from candidates),
      'courses', coalesce(jsonb_agg(jsonb_build_object(
        'branchId', r.branch_id, 'branchName', r.branch_name, 'courseId', r.course_id,
        'title', coalesce(nullif(btrim(r.title->>p_locale), ''), nullif(btrim(r.title->>'vi'), ''),
          nullif(btrim(r.title->>'en'), ''), case when jsonb_typeof(r.title) = 'string' then nullif(btrim(r.title #>> '{}'), '') end, r.course_id),
        'revision', coalesce(g.revision, 0),
        'teachers', case when p_missing_only then '[]'::jsonb else coalesce((
          select jsonb_agg(jsonb_build_object('userId', a.user_id, 'displayName', p.display_name, 'role', a.role)
            order by (a.role = 'primary') desc, lower(p.display_name), a.user_id)
          from public.course_teaching_assignments a join public.profiles p on p.id = a.user_id
          where a.course_id = r.course_id and a.branch_id = r.branch_id
        ), '[]'::jsonb) end
      ) order by r.branch_id, r.course_id), '[]'::jsonb)
    )
    from page_rows r
    left join public.course_teaching_groups g on g.course_id = r.course_id and g.branch_id = r.branch_id
  );
end;
$$;

revoke all on function public.teaching_teacher_summaries(uuid,text[],text,integer,integer,boolean,text) from public, anon, authenticated;
grant execute on function public.teaching_teacher_summaries(uuid,text[],text,integer,integer,boolean,text) to service_role;
