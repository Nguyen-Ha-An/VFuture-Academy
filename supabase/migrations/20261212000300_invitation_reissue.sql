-- Reuse the current create/revoke checks, including the delegation policy.
-- Holding the acceptance lock across both actions prevents a second replacement.
alter function public.admin_management_write(uuid,text,text,text,jsonb) rename to admin_management_write_before_reissue;
revoke all on function public.admin_management_write_before_reissue(uuid,text,text,text,jsonb) from public, anon, authenticated, service_role;

create function public.admin_management_write(p_actor_id uuid, p_scope_kind text, p_branch_id text, p_operation text, p_input jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  original public.admin_invitations%rowtype;
  replacement jsonb;
begin
  if p_operation is distinct from 'invitation.reissue' then
    return public.admin_management_write_before_reissue(p_actor_id, p_scope_kind, p_branch_id, p_operation, p_input);
  end if;

  perform pg_advisory_xact_lock(hashtextextended('vfuture.authorization.mutations', 0));
  perform public.authorization_assert_actor(p_actor_id, 'admin.access', p_scope_kind, p_branch_id);
  perform public.authorization_assert_actor(p_actor_id, 'membership.manage', p_scope_kind, p_branch_id);
  select * into original from public.admin_invitations
    where id = (p_input->>'invitationId')::uuid and (p_scope_kind = 'central' or branch_id = p_branch_id)
    for update;
  if not found then raise no_data_found; end if;
  if original.accepted_at is not null or original.revoked_at is not null then
    raise serialization_failure;
  end if;
  -- A changed role requires a new invitation with an explicit role choice.
  if original.role_definition_id is not null and not exists (
    select 1 from public.role_definitions where id = original.role_definition_id and version = original.role_version
  ) then raise serialization_failure; end if;

  perform public.admin_management_write_before_reissue(p_actor_id, p_scope_kind, p_branch_id, 'invitation.revoke',
    jsonb_build_object('invitationId', original.id));
  replacement := public.admin_management_write_before_reissue(p_actor_id, p_scope_kind, p_branch_id, 'invitation.create',
    jsonb_build_object('email', original.email, 'branchId', original.branch_id, 'roleId', original.role_definition_id,
                       'tokenHash', p_input->>'tokenHash'));
  insert into public.audit_log(actor_id, action, target_type, target_id, after, branch_id)
    values (p_actor_id, p_operation, 'invitation', original.id::text,
            jsonb_build_object('replacementId', replacement->>'id'), original.branch_id);
  return replacement;
end $$;

revoke all on function public.admin_management_write(uuid,text,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.admin_management_write(uuid,text,text,text,jsonb) to service_role;

-- Filter before limiting so older pending invitations cannot be hidden by history.
alter function public.admin_management_read(uuid,text,text,text,jsonb) rename to admin_management_read_before_reissue;
revoke all on function public.admin_management_read_before_reissue(uuid,text,text,text,jsonb) from public, anon, authenticated, service_role;

create function public.admin_management_read(p_actor_id uuid, p_scope_kind text, p_branch_id text, p_operation text, p_input jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_operation is distinct from 'pendingInvitations' and p_operation is distinct from 'invitationById' then
    return public.admin_management_read_before_reissue(p_actor_id, p_scope_kind, p_branch_id, p_operation, p_input);
  end if;

  perform public.authorization_assert_actor(p_actor_id, 'admin.access', p_scope_kind, p_branch_id);
  perform public.authorization_assert_actor(p_actor_id, 'member.read', p_scope_kind, p_branch_id);
  perform public.authorization_assert_actor(p_actor_id, 'membership.manage', p_scope_kind, p_branch_id);
  if p_operation = 'invitationById' then
    return coalesce((select jsonb_agg(public.admin_invitation_json(id)) from public.admin_invitations
      where id = (p_input->>'invitationId')::uuid and (p_scope_kind = 'central' or branch_id = p_branch_id)), '[]'::jsonb);
  end if;
  return coalesce((select jsonb_agg(public.admin_invitation_json(i.id) order by i.expires_at, i.id)
    from (select id, expires_at from public.admin_invitations
      where (p_scope_kind = 'central' or branch_id = p_branch_id)
        and accepted_at is null and revoked_at is null and expires_at > now()
      order by expires_at, id limit 5) i), '[]'::jsonb);
end $$;

revoke all on function public.admin_management_read(uuid,text,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.admin_management_read(uuid,text,text,text,jsonb) to service_role;
