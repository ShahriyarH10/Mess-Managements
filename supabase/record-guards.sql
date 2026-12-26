-- ============================================================
--  MessManager — records can't be moved, statuses are plain words
--  Run AFTER member-entry-limits.sql, then re-run privilege-cleanup.sql.
--  Dashboard → SQL Editor → Run. Safe to re-run. Changes no existing records.
--
--  What it fixes
--    1. The guards on meals / bazar / rent / utility_payments compared what is inside a
--       row, not which day or month it belongs to. A member could change a row's date or
--       month_key through the API and make everyone's records for that day or month
--       vanish, even in a closed month, with nothing in the audit log.
--    2. status in a rent / utility entry, and month_key on a new row, could be any text.
--       The manager's pages show them, so a member could plant markup there.
--    3. Removes any leftover "allow_anon_all" policy (older versions of
--       push-notifications.sql and member-payments.sql put it back when re-run).
-- ============================================================

-- Without the per-mess rules, step 3 would leave the tables with no access at all.
do $$ begin
  if to_regprocedure('public.mm_is_mgr()') is null or to_regprocedure('public.mm_guard_own_entries()') is null then
    raise exception 'Run security-lockdown.sql, security-hardening.sql and member-entry-limits.sql first';
  end if;
end $$;

-- ══════════════ 1. A row stays on its day / month ══════════════
-- Everything except the contents is fixed once saved (the app never changes it).
create or replace function mm_guard_row_identity() returns trigger
language plpgsql security definer set search_path = public as $$
declare content constant text[] := array['meals','bazar','utility','entries','bills','payments'];
begin
  -- SQL editor / migrations, the service role and the manager are not limited
  if coalesce(current_setting('request.jwt.claims', true), '') = ''
     or auth.role() = 'service_role' or mm_is_mgr() then
    return new;
  end if;
  if (to_jsonb(new) - content) is distinct from (to_jsonb(old) - content) then
    raise exception 'A record can''t be moved to another date or month' using errcode = '42501';
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['meals','bazar','rent','utility_payments'] loop
    execute format('drop trigger if exists mm_row_identity on %I', t);
    execute format('create trigger mm_row_identity before update on %I
                    for each row execute function mm_guard_row_identity()', t);
  end loop;
end $$;

-- ══════════════ 2. Plain words only ══════════════
create or replace function mm_entry_statuses(j jsonb) returns setof text
language sql immutable as $$
  select e->>'status' from jsonb_array_elements(case when jsonb_typeof(j) = 'array' then j else '[]' end) e
  union all
  select value->>'status' from jsonb_each(case when jsonb_typeof(j) = 'object' then j else '{}' end)
$$;

-- An odd status that is already stored doesn't block a save; a new one is refused.
create or replace function mm_guard_status() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb; n jsonb;
begin
  if tg_table_name = 'rent' then
    n := new.entries;  if tg_op = 'UPDATE' then o := old.entries; end if;
  else
    n := new.payments; if tg_op = 'UPDATE' then o := old.payments; end if;
  end if;
  if exists (select 1 from mm_entry_statuses(n) s
             where s is not null and s not in ('', 'paid', 'partial', 'unpaid')
               and s not in (select x from mm_entry_statuses(o) x where x is not null)) then
    raise exception 'Unknown payment status' using errcode = '22023';
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['rent','utility_payments'] loop
    execute format('drop trigger if exists mm_status_word on %I', t);
    execute format('create trigger mm_status_word before insert or update on %I
                    for each row execute function mm_guard_status()', t);
    -- NOT VALID: existing rows aren't checked, every save from now on is
    execute format('alter table %I drop constraint if exists %I', t, t || '_month_key_format');
    execute format('alter table %I add constraint %I check (month_key ~ ''^\d{4}-(0[1-9]|1[0-2])$'') not valid',
                   t, t || '_month_key_format');
  end loop;
end $$;

revoke execute on function mm_guard_row_identity(), mm_guard_status(), mm_entry_statuses(jsonb)
  from public, anon, authenticated;

-- ══════════════ 3. No open policies ══════════════
do $$
declare r record;
begin
  for r in select tablename from pg_policies where schemaname = 'public' and policyname = 'allow_anon_all' loop
    execute format('drop policy "allow_anon_all" on public.%I', r.tablename);
  end loop;
end $$;

-- ---- verify ----
-- Both true? If the first is false, re-run session-revocation.sql; if the second is,
-- re-run member-entry-limits.sql. Then privilege-cleanup.sql.
--   select (select prosrc like '%revoked_sessions%'  from pg_proc where proname = 'mm_session_ok'),
--          (select prosrc like '%mm_check_own_rent%' from pg_proc where proname = 'mm_guard_own_entries');
-- Records already moved or planted (expect no rows):
--   select 'rent' t, mess_id, month_key from rent where month_key !~ '^\d{4}-(0[1-9]|1[0-2])$'
--   union all select 'utility', mess_id, month_key from utility_payments where month_key !~ '^\d{4}-(0[1-9]|1[0-2])$'
--   union all select 'status', r.mess_id, r.month_key from rent r, mm_entry_statuses(r.entries) s where s not in ('', 'paid', 'partial', 'unpaid')
--   union all select 'status', u.mess_id, u.month_key from utility_payments u, mm_entry_statuses(u.payments) s where s not in ('', 'paid', 'partial', 'unpaid');
