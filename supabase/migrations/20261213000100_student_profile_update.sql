-- The old WITH CHECK subquery reads profiles while checking an UPDATE with
-- RETURNING, causing recursive policy expansion. The existing BEFORE trigger
-- compares OLD and NEW directly. Require it before removing the recursive read.
do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_trigger
    where tgrelid = 'public.profiles'::regclass
      and tgname = 'profiles_prevent_self_branch_change'
      and tgfoid = 'public.prevent_self_branch_change()'::regprocedure
      and tgenabled in ('O', 'A') and not tgisinternal
  ) then
    raise exception 'Profile school change guard is required';
  end if;
end;
$$;

-- Preserve the existing USING owner check, restrictive account policies and grants.
alter policy "own profile update" on public.profiles
  with check ((select auth.uid()) = id);
