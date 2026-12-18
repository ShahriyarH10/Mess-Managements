-- ============================================================
--  House advance
--  members.advance = money the landlord still holds for this member.
--  It is used as the member's rent for their last month.
--  Run once in the SQL editor, after security-hardening.sql,
--  then re-run privilege-cleanup.sql. Safe to run again.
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
