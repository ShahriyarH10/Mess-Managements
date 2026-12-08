-- ============================================================
--  MessManager — limits on members' own entries + database audit trail
--  Run AFTER security-hardening.sql: Dashboard → SQL Editor → Run.
--  Safe to re-run. Changes no existing data.
--
--  Why
--    security-hardening.sql stops a member from touching OTHER people's entries in
--    meals / bazar / rent / utility_payments, but anything in their own entry went.
--    With the session token from their browser a member could call the API directly
--    and, for example, set the rent they owe to 0 or their meal count to -50. The
--    audit-log line and the manager's notification are written by the app, so a
--    direct call left no trace at all.
--
--  What it does (members only; the manager, sub-managers, the SQL editor and the
--  service role are not limited)
--    • meals:   own day / night / total counts must be numbers from 0 to 20
--    • bazar:   own amount must be a number from 0 to 100000
--    • rent:    own entry — only paid / status / notes may change, and paid can
--               only go UP (rent owed can't be changed). A new own entry has rent 0.
--    • utility: own payment — only paid / status / notes may change, paid only up
--    • every change a member makes to their own entry is written to audit_log BY THE
--      DATABASE, so a direct API call shows up on the Audit Log page like any other.
--
--  ORDER: run this first, then deploy the web app (the app stops writing its own
--  audit line for these four member actions, since the database now does it).
-- ============================================================

-- ══════════════ helpers ══════════════

-- The caller's own keys in a meals / bazar / payments object (id, id_day, id_night,
-- and the same for their name, for rows written before member-id-keys.sql).
create or replace function mm_own_part(j jsonb, ids text[]) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
  from jsonb_each(coalesce(j, '{}'::jsonb))
  where key = any(ids) or regexp_replace(key, '_(day|night)$', '') = any(ids)
$$;

-- The caller's own rent entries, order kept.
create or replace function mm_own_entries(j jsonb, ids text[]) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_agg(e order by n), '[]'::jsonb)
  from jsonb_array_elements(coalesce(j, '[]'::jsonb)) with ordinality as t(e, n)
  where coalesce(e->>'member_id', '') = any(ids) or coalesce(e->>'name', '') = any(ids)
$$;

-- A stored amount as a number: missing / null → 0, a numeric string (old rows) → its value.
create or replace function mm_num(v jsonb) returns numeric
language plpgsql immutable as $$
begin
  if v is null or jsonb_typeof(v) = 'null' then return 0; end if;
  if jsonb_typeof(v) = 'number' then return (v #>> '{}')::numeric; end if;
  return (v #>> '{}')::numeric;
exception when others then
  return 0;
end $$;

-- A value a member is writing: must be a JSON number (or null) within [lo, hi].
create or replace function mm_num_ok(v jsonb, lo numeric, hi numeric) returns boolean
language sql immutable as $$
  select v is null or jsonb_typeof(v) = 'null'
      or (jsonb_typeof(v) = 'number' and (v #>> '{}')::numeric between lo and hi)
$$;

-- Own meal / bazar values: every value the member changed must be within [0, hi].
-- (Unchanged values are left alone, so an odd old value never blocks a save.)
create or replace function mm_check_own_numbers(old_j jsonb, new_j jsonb, ids text[], hi numeric, what text)
returns void language plpgsql as $$
declare k text; v jsonb;
begin
  for k, v in select key, value from jsonb_each(mm_own_part(new_j, ids)) loop
    if v is not distinct from (old_j -> k) then continue; end if;
    if not mm_num_ok(v, 0, hi) then
      raise exception '% must be a number from 0 to %', what, hi using errcode = '22023';
    end if;
  end loop;
end $$;

-- Own rent entries: only paid / status / notes (and the name / member_id the app
-- fills in) may change, and paid never goes down. A brand-new own entry starts at rent 0.
create or replace function mm_check_own_rent(old_e jsonb, new_e jsonb, ids text[], me uuid)
returns void language plpgsql as $$
declare
  free constant text[] := array['paid', 'status', 'notes', 'name', 'member_id'];
  o jsonb := mm_own_entries(old_e, ids);
  n jsonb := mm_own_entries(new_e, ids);
  i int;
begin
  if jsonb_array_length(o) = 0 then
    if jsonb_array_length(n) > 1 then
      raise exception 'You can add only one rent entry for yourself' using errcode = '42501';
    end if;
    if jsonb_array_length(n) = 1 then
      if mm_num((n->0)->'rent') <> 0 or not mm_num_ok((n->0)->'rent', 0, 0)
         or (((n->0) - free) - 'rent') <> '{}'::jsonb then
        raise exception 'Only the manager can set the rent you owe' using errcode = '42501';
      end if;
      if not mm_num_ok((n->0)->'paid', 0, 10000000) then
        raise exception 'Rent paid must be a number of 0 or more' using errcode = '22023';
      end if;
      if coalesce((n->0)->>'member_id', me::text) <> me::text then
        raise exception 'Not allowed' using errcode = '42501';
      end if;
    end if;
    return;
  end if;

  if jsonb_array_length(n) <> jsonb_array_length(o) then
    raise exception 'You can only update your own rent entry, not add or remove it' using errcode = '42501';
  end if;
  for i in 0 .. jsonb_array_length(o) - 1 loop
    if ((n->i) - free) <> ((o->i) - free) then
      raise exception 'Only the manager can change the rent you owe' using errcode = '42501';
    end if;
    if coalesce((n->i)->>'member_id', '') not in (coalesce((o->i)->>'member_id', ''), me::text) then
      raise exception 'Not allowed' using errcode = '42501';
    end if;
    if (n->i)->'paid' is distinct from (o->i)->'paid' then
      if not mm_num_ok((n->i)->'paid', 0, 10000000) then
        raise exception 'Rent paid must be a number of 0 or more' using errcode = '22023';
      end if;
      if mm_num((n->i)->'paid') < mm_num((o->i)->'paid') then
        raise exception 'Only the manager can lower a recorded payment' using errcode = '42501';
      end if;
    end if;
  end loop;
end $$;

-- Own utility payment (payments.<id> — or the legacy name key): only paid / status /
-- notes may change, and paid never goes down.
create or replace function mm_check_own_utility(old_p jsonb, new_p jsonb, ids text[])
returns void language plpgsql as $$
declare
  free constant text[] := array['paid', 'status', 'notes'];
  op jsonb := mm_own_part(old_p, ids);
  np jsonb := mm_own_part(new_p, ids);
  o jsonb;  n jsonb;  k text;  eff text;
begin
  -- the entry the app uses: the id key, else the legacy name key
  o := coalesce(op -> ids[1], op -> ids[2]);
  eff := case when np ? ids[1] then ids[1] when array_length(ids, 1) > 1 and np ? ids[2] then ids[2] end;
  n := case when eff is not null then np -> eff end;

  if n is null then
    if o is not null then
      raise exception 'Only the manager can remove a recorded payment' using errcode = '42501';
    end if;
  else
    if jsonb_typeof(n) <> 'object' then
      raise exception 'Not allowed' using errcode = '42501';
    end if;
    if (n - free) <> (coalesce(o, '{}'::jsonb) - free) then
      raise exception 'You can only record a payment, not change other amounts' using errcode = '42501';
    end if;
    if n->'paid' is distinct from o->'paid' then
      if not mm_num_ok(n->'paid', 0, 10000000) then
        raise exception 'Amount paid must be a number of 0 or more' using errcode = '22023';
      end if;
      if mm_num(n->'paid') < mm_num(o->'paid') then
        raise exception 'Only the manager can lower a recorded payment' using errcode = '42501';
      end if;
    end if;
  end if;

  -- any other own key (e.g. a leftover legacy spelling) must stay as it was, or go
  for k in select key from jsonb_each(np) loop
    if k is distinct from eff and (np -> k) is distinct from (op -> k) then
      raise exception 'You can only change your own current payment entry' using errcode = '42501';
    end if;
  end loop;
end $$;


-- ══════════════ the guard (replaces security-hardening.sql's version) ══════════════
create or replace function mm_guard_own_entries() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  me  uuid;
  ids text[];
begin
  -- SQL editor / migrations (no request token), the service role, and staff are not limited.
  if coalesce(current_setting('request.jwt.claims', true), '') = ''
     or auth.role() = 'service_role' or mm_is_staff() then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    raise exception 'Only the manager can delete this record' using errcode = '42501';
  end if;
  me := mm_member_id();
  if me is null then raise exception 'Please sign in again' using errcode = '42501'; end if;
  select array_remove(array[me::text, m.name], null) into ids from members m where m.id = me;

  -- The app saves with upsert (INSERT … ON CONFLICT DO UPDATE). The INSERT trigger sees
  -- the whole merged row first; if the row already exists, leave the check to the
  -- UPDATE trigger, which compares against what is really stored.
  if tg_op = 'INSERT' then
    if tg_table_name in ('meals', 'bazar') then
      if tg_table_name = 'meals' and exists (select 1 from meals where mess_id = new.mess_id and date = new.date) then return new; end if;
      if tg_table_name = 'bazar' and exists (select 1 from bazar where mess_id = new.mess_id and date = new.date) then return new; end if;
    else
      if tg_table_name = 'rent' and exists (select 1 from rent where mess_id = new.mess_id and month_key = new.month_key) then return new; end if;
      if tg_table_name = 'utility_payments' and exists (select 1 from utility_payments where mess_id = new.mess_id and month_key = new.month_key) then return new; end if;
    end if;
  end if;

  -- 1. Nobody else's entries (unchanged from security-hardening.sql)
  -- 2. Sensible values in their own (new)
  if tg_table_name = 'meals' then
    if mm_strip_own(case when tg_op = 'UPDATE' then old.meals end, ids) <> mm_strip_own(new.meals, ids) then
      raise exception 'You can only change your own meals' using errcode = '42501';
    end if;
    perform mm_check_own_numbers(case when tg_op = 'UPDATE' then old.meals end, new.meals, ids, 20, 'A meal count');
  elsif tg_table_name = 'bazar' then
    if mm_strip_own(case when tg_op = 'UPDATE' then old.bazar end, ids) <> mm_strip_own(new.bazar, ids)
       or coalesce(new.utility, '{}'::jsonb) <> coalesce(case when tg_op = 'UPDATE' then old.utility end, '{}'::jsonb) then
      raise exception 'You can only change your own bazar' using errcode = '42501';
    end if;
    perform mm_check_own_numbers(case when tg_op = 'UPDATE' then old.bazar end, new.bazar, ids, 100000, 'A bazar amount');
  elsif tg_table_name = 'rent' then
    if mm_strip_own_entries(case when tg_op = 'UPDATE' then old.entries end, ids) <> mm_strip_own_entries(new.entries, ids) then
      raise exception 'You can only change your own rent entry' using errcode = '42501';
    end if;
    perform mm_check_own_rent(case when tg_op = 'UPDATE' then old.entries end, new.entries, ids, me);
  elsif tg_table_name = 'utility_payments' then
    if mm_strip_own(case when tg_op = 'UPDATE' then old.payments end, ids) <> mm_strip_own(new.payments, ids)
       or coalesce(new.bills, '{}'::jsonb) <> coalesce(case when tg_op = 'UPDATE' then old.bills end, '{}'::jsonb) then
      raise exception 'You can only change your own utility payment' using errcode = '42501';
    end if;
    perform mm_check_own_utility(case when tg_op = 'UPDATE' then old.payments end, new.payments, ids);
  end if;

  if tg_op = 'UPDATE' and (new.mess_id is distinct from old.mess_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return new;
end $$;


-- ══════════════ audit trail, written by the database ══════════════
-- After a member's change to their own entry is saved, record what changed. The actor
-- is stamped from the token by mm_stamp_audit (security-hardening.sql).
create or replace function mm_audit_own_entries() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  me  uuid;
  nm  text;
  ids text[];
  o   jsonb;
  n   jsonb;
  ent text;
  eid text;
  summ text;
  amt text;
begin
  if coalesce(current_setting('request.jwt.claims', true), '') = ''
     or auth.role() = 'service_role' or mm_is_staff() then
    return null;
  end if;
  me := mm_member_id();
  if me is null then return null; end if;
  select name into nm from members where id = me;
  ids := array_remove(array[me::text, nm], null);

  if tg_table_name = 'meals' then
    o := mm_own_part(case when tg_op = 'UPDATE' then old.meals end, ids);
    n := mm_own_part(new.meals, ids);
    if o = n then return null; end if;
    ent := 'meal'; eid := new.date::text;
    summ := format('%s''s own meals %s (day+night): %s+%s → %s+%s', coalesce(nm, 'Member'), new.date,
      mm_num(coalesce(o -> (me::text || '_day'),   o -> (nm || '_day'),   o -> me::text, o -> nm)),
      mm_num(coalesce(o -> (me::text || '_night'), o -> (nm || '_night'))),
      mm_num(coalesce(n -> (me::text || '_day'),   n -> (nm || '_day'),   n -> me::text, n -> nm)),
      mm_num(coalesce(n -> (me::text || '_night'), n -> (nm || '_night'))));
  elsif tg_table_name = 'bazar' then
    o := mm_own_part(case when tg_op = 'UPDATE' then old.bazar end, ids);
    n := mm_own_part(new.bazar, ids);
    if o = n then return null; end if;
    ent := 'bazar'; eid := new.date::text;
    summ := format('%s''s own bazar %s: ৳%s → ৳%s', coalesce(nm, 'Member'), new.date,
      mm_num(coalesce(o -> me::text, o -> nm)), mm_num(coalesce(n -> me::text, n -> nm)));
  elsif tg_table_name = 'rent' then
    o := mm_own_entries(case when tg_op = 'UPDATE' then old.entries end, ids);
    n := mm_own_entries(new.entries, ids);
    if o = n then return null; end if;
    ent := 'rent'; eid := new.month_key;
    select coalesce(string_agg(nullif(e->>'notes', ''), '; '), '') into amt from jsonb_array_elements(n) e;
    summ := format('%s''s own rent paid for %s %s: ৳%s → ৳%s%s', coalesce(nm, 'Member'), new.month_name, new.year,
      (select coalesce(sum(mm_num(e->'paid')), 0) from jsonb_array_elements(o) e),
      (select coalesce(sum(mm_num(e->'paid')), 0) from jsonb_array_elements(n) e),
      case when amt <> '' then ' — ' || amt else '' end);
  elsif tg_table_name = 'utility_payments' then
    o := mm_own_part(case when tg_op = 'UPDATE' then old.payments end, ids);
    n := mm_own_part(new.payments, ids);
    if o = n then return null; end if;
    ent := 'utility'; eid := new.month_key;
    amt := coalesce(coalesce(n -> me::text, n -> nm) ->> 'notes', '');
    summ := format('%s''s own utility paid for %s %s: ৳%s → ৳%s%s', coalesce(nm, 'Member'), new.month_name, new.year,
      mm_num(coalesce(o -> me::text, o -> nm) -> 'paid'), mm_num(coalesce(n -> me::text, n -> nm) -> 'paid'),
      case when amt <> '' then ' — ' || amt else '' end);
  else
    return null;
  end if;

  insert into audit_log (mess_id, actor_id, actor_name, action, entity, entity_id, summary, details)
  values (new.mess_id, me, coalesce(nm, 'Member'), case when o in ('{}'::jsonb, '[]'::jsonb) then 'create' else 'update' end,
          ent, eid, left(summ, 500), jsonb_build_object('old', o, 'new', n, 'by', 'database'));
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['meals','bazar','rent','utility_payments'] loop
    if to_regclass('public.'||t) is null then continue; end if;
    execute format('drop trigger if exists mm_audit_own_entries on %I', t);
    execute format('create trigger mm_audit_own_entries after insert or update on %I
                    for each row execute function mm_audit_own_entries()', t);
  end loop;
end $$;

-- Browsers have no business calling these directly.
revoke execute on function mm_own_part(jsonb, text[]), mm_own_entries(jsonb, text[]), mm_num(jsonb),
  mm_num_ok(jsonb, numeric, numeric), mm_check_own_numbers(jsonb, jsonb, text[], numeric, text),
  mm_check_own_rent(jsonb, jsonb, text[], uuid), mm_check_own_utility(jsonb, jsonb, text[])
  from public, anon;

-- ---- verify ----
-- select tgname, tgrelid::regclass from pg_trigger where tgname in ('mm_own_entries', 'mm_audit_own_entries');
-- As a member: PATCH your own rent entry's "rent" → "Only the manager can change the rent you owe".
