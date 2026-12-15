-- Non-unique to preserve legacy accounts and the explicit collision check.
create index academy_invitation_email_lookup on auth.users (lower(email));

-- The clock-dependent expiry comparison belongs in the query.
create index admin_invitations_pending_expiry on public.admin_invitations (expires_at, id)
  where accepted_at is null and revoked_at is null;
create index admin_invitations_school_pending_expiry on public.admin_invitations (branch_id, expires_at, id)
  where accepted_at is null and revoked_at is null;
