-- Azure-only, after identity/schema.sql. One connection per authorization.
create table academy_identity.mcp_requests (
  id text primary key, viewer uuid, browser text not null, params jsonb not null,
  expires timestamptz not null default now() + interval '10 minutes'
);
create table academy_identity.mcp_grants (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references academy_identity.users(id) on delete cascade,
  resource text not null, challenge text not null, code_hash text unique,
  created timestamptz not null default now(), expires timestamptz not null default now()+interval '30 days',
  revoked boolean not null default false
);
create index mcp_owner on academy_identity.mcp_grants(owner_id);
create table academy_identity.mcp_credentials (
  hash text primary key, grant_id uuid not null references academy_identity.mcp_grants on delete cascade,
  kind text not null check(kind in ('access','refresh')), expires timestamptz not null,
  spent boolean not null default false
);
create index mcp_grant_credentials on academy_identity.mcp_credentials(grant_id);
create table academy_identity.mcp_assertions (jti text primary key, expires timestamptz not null);
revoke all on academy_identity.mcp_requests, academy_identity.mcp_grants,
  academy_identity.mcp_credentials, academy_identity.mcp_assertions from public, anon, authenticated;

-- All credentials, browser bindings and assertion identifiers arrive as SHA-256 digests.
create function public.academy_mcp_oauth(op text, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, academy_identity as $$
declare
  params jsonb;
  g mcp_grants;
  uid uuid := (p->>'user')::uuid;
  deadline timestamptz;
begin
  if op='start' then
    delete from mcp_requests where expires<=now();
    delete from mcp_grants where expires<=now() or (code_hash is not null and created<now()-interval '2 minutes');
    delete from mcp_assertions where expires<=now();
    insert into mcp_requests(id,browser,params) values(p->>'id',p->>'browser',p->'params');
    return 'true';
  elsif op='inspect' then
    update mcp_requests r set viewer=uid where id=p->>'id' and browser=p->>'browser'
      and (viewer is null or viewer=uid) and expires>now() returning r.params into params;
    return params;
  elsif op in ('approve','deny') then
    delete from mcp_requests r where id=p->>'id' and browser=p->>'browser' and expires>now()
      and viewer=uid and r.params->>'resource'=p->>'resource' returning r.params into params;
    if params is null then return null; end if;
    if op='approve' then
      insert into mcp_grants(owner_id,resource,challenge,code_hash)
        values(uid,params->>'resource',params->>'challenge',p->>'code');
    end if;
    return params;
  elsif op='list' then
    return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'created',created,'expires',expires) order by created desc),'[]')
      from mcp_grants where owner_id=uid and not revoked and expires>now() and code_hash is null);
  elsif op='disconnect' then
    update mcp_grants set revoked=true where owner_id=uid and id=(p->>'id')::uuid;
    return to_jsonb(found);
  elsif op='access' then
    return (select jsonb_build_object('userId',g1.owner_id,'expiresAt',floor(extract(epoch from c.expires)))
      from mcp_credentials c join mcp_grants g1 on g1.id=c.grant_id join users u on u.id=g1.owner_id
      where c.hash=p->>'hash' and c.kind='access' and c.expires>now() and not g1.revoked
        and g1.resource=p->>'resource' and g1.expires>now() and u.disabled_at is null and u.deleted_at is null);
  end if;
  insert into mcp_assertions values(p->>'jti',now()+interval '10 minutes') on conflict do nothing;
  if not found then return null; end if;
  if op='revoke' then
    update mcp_grants set revoked=true where resource=p->>'resource' and id in
      (select grant_id from mcp_credentials where hash=p->>'hash');
    return 'true';
  elsif op='authorization_code' then
    update mcp_grants set code_hash=null where code_hash=p->>'hash' and challenge=p->>'challenge'
      and created>now()-interval '2 minutes' and resource=p->>'resource' and not revoked returning * into g;
  elsif op='refresh_token' then
    select * into g from mcp_grants where id=(select grant_id from mcp_credentials where hash=p->>'hash' and kind='refresh')
      and not revoked and expires>now() and resource=p->>'resource' for update;
    if g.id is null then return null; end if;
    update mcp_credentials set spent=true where hash=p->>'hash' and not spent;
    if not found then
      update mcp_grants set revoked=true where id=g.id;
      return null;
    end if;
  else raise invalid_parameter_value;
  end if;
  if g.id is null or not exists(select from users where id=g.owner_id and disabled_at is null and deleted_at is null) then return null; end if;
  deadline := least(g.expires,now()+interval '15 minutes');
  insert into mcp_credentials(hash,grant_id,kind,expires) values
    (p->>'access',g.id,'access',deadline),(p->>'refresh',g.id,'refresh',g.expires);
  return jsonb_build_object('userId',g.owner_id,'ttl',floor(extract(epoch from deadline-now())));
end $$;
revoke all on function public.academy_mcp_oauth(text,jsonb) from public,anon,authenticated;
grant execute on function public.academy_mcp_oauth(text,jsonb) to service_role;
