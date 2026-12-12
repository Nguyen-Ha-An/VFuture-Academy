-- Use the original transactional writers and the existing audited ownership policy.
-- Neither the course nor its draft is visible until ownership assignment succeeds.
create function public.studio_create_course(
  p_course_id text,
  p_actor_id uuid,
  p_manifest jsonb,
  p_owner_branch_id text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  created jsonb;
  owned_course jsonb;
begin
  if p_owner_branch_id is not null and p_manifest->'access' is distinct from
    jsonb_build_object('scope','branches','branchIds',jsonb_build_array(p_owner_branch_id)) then
    raise exception using errcode='22023', message='CMS_AUDIENCE_SCOPE_INVALID';
  end if;
  created := public.studio_create_course(p_course_id, p_actor_id, p_manifest);
  perform public.cms_assign_ownership(p_actor_id, 'course', p_course_id,
    case when p_owner_branch_id is null then 'central' else 'branch' end, p_owner_branch_id);
  select to_jsonb(course) into strict owned_course from public.courses course where course.id = p_course_id;
  return jsonb_set(created, '{course}', owned_course);
end;
$$;

create function public.studio_import_course(
  course_id text,
  actor_id uuid,
  manifest jsonb,
  items jsonb,
  owner_branch_id text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare imported jsonb;
begin
  if owner_branch_id is not null and manifest->'access' is distinct from
    jsonb_build_object('scope','branches','branchIds',jsonb_build_array(owner_branch_id)) then
    raise exception using errcode='22023', message='CMS_AUDIENCE_SCOPE_INVALID';
  end if;
  imported := public.studio_import_course(course_id, actor_id, manifest, items);
  if not (imported->>'conflict')::boolean then
    perform public.cms_assign_ownership(actor_id, 'course', course_id,
      case when owner_branch_id is null then 'central' else 'branch' end, owner_branch_id);
  end if;
  return imported;
end;
$$;

revoke all on function public.studio_create_course(text, uuid, jsonb, text),
  public.studio_import_course(text, uuid, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.studio_create_course(text, uuid, jsonb, text),
  public.studio_import_course(text, uuid, jsonb, jsonb, text) to service_role;
