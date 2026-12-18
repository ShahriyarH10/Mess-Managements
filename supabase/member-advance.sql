-- ============================================================
--  House advance
--  members.advance = money the landlord still holds for this member.
--  It is used as the member's rent for their last month.
--  Run in the SQL editor after security-hardening.sql (and
--  session-revocation.sql), then re-run privilege-cleanup.sql and
--  redeploy mm-auth and scan-receipt. Safe to run again.
--  Run this again if either of those two files is re-run.
--  Only the manager can write members (mm_members_ins / mm_members_upd).
-- ============================================================

alter table members add column if not exists advance numeric not null default 0;
alter table members drop constraint if exists members_advance_not_negative;
alter table members add constraint members_advance_not_negative check (advance >= 0);

-- members is granted column by column, so a new column needs its own grants
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant select (advance), insert (advance), update (advance) on members to authenticated';
  end if;
end $$;

-- ── A planned (future) last day must not sign the member out ──
create or replace function mm_bump_session() returns trigger
language plpgsql as $$
begin
  if new.password  is distinct from old.password
  or new.role      is distinct from old.role
  or (new.left_at is distinct from old.left_at
      and (new.left_at is null or new.left_at <= (now() at time zone 'Asia/Dhaka')::date))
  or new.mess_id   is distinct from old.mess_id then
    new.session_valid_after := date_trunc('second', now());
  end if;
  return new;
end $$;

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
  ) into ok;
  -- session-revocation.sql, if it has been run
  if ok and to_regclass('public.revoked_sessions') is not null then
    ok := not exists (select 1 from revoked_sessions r where r.jti = j->>'jti');
  end if;
  perform set_config('mm.session_ok', case when ok then 't' else 'f' end, true);
  return ok;
exception when others then
  return false;
end $$;
