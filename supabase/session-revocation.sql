-- ============================================================
--  MessManager — signing out ends the session on the server
--  Run AFTER security-hardening.sql: Dashboard → SQL Editor → Run.
--  Safe to re-run. Changes no existing data.
--
--  Until now "Sign out" only removed the token from the browser. A copy of it (stolen,
--  or left on a shared device) kept working until it expired, up to 7 days later.
--  Now mm-auth puts a signed-out token's id (its jti claim) in revoked_sessions, and
--  the database refuses it on every request, like the edge functions do.
--
--  Tokens issued before the new mm-auth have no jti; they keep working until they
--  expire (or until the member's password / role changes), as before.
-- ============================================================

create table if not exists revoked_sessions (
  jti        text primary key,
  member_id  uuid,
  expires_at timestamptz not null,          -- after this the token is dead anyway
  revoked_at timestamptz not null default now()
);
create index if not exists idx_revoked_sessions_exp on revoked_sessions (expires_at);
alter table revoked_sessions enable row level security;   -- no policies: only mm-auth (service role)
revoke all on revoked_sessions from anon, authenticated;

-- security-hardening.sql's check, plus: the token was not signed out.
create or replace function mm_session_ok() returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  c  text := current_setting('mm.session_ok', true);
  j  jsonb := auth.jwt();
  ok boolean;
begin
  if c in ('t', 'f') then return c = 't'; end if;
  select exists (
    select 1 from members m
    where m.id::text      = j->>'member_id'
      and m.mess_id::text = j->>'mess_id'
      and m.role          = j->>'app_role'
      and (m.left_at is null or m.left_at > (now() at time zone 'Asia/Dhaka')::date)
      and (m.session_valid_after is null
           or coalesce((j->>'iat')::bigint, 0) >= extract(epoch from m.session_valid_after)::bigint)
  ) and not exists (
    select 1 from revoked_sessions r where r.jti = j->>'jti'
  ) into ok;
  perform set_config('mm.session_ok', case when ok then 't' else 'f' end, true);
  return ok;
exception when others then
  return false;
end $$;

-- ---- verify ----
-- select count(*) from revoked_sessions;
-- Sign in, sign out, then reuse the old token: every table returns [] and edits fail.
