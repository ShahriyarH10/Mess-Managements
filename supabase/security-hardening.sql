-- ============================================================
--  MessManager — security hardening (run AFTER security-lockdown.sql)
--  Dashboard → SQL Editor → Run. Safe to re-run. Changes no existing data.
--
--  Needs, already run: security-lockdown.sql, receipts.sql, migration-v7-features.sql,
--  push-notifications.sql. Deploy the updated mm-auth and send-push functions in the
--  same sitting (see "DEPLOY" at the bottom).
--
--  What it fixes
--    1. Revocable sessions. A token stops working as soon as the member's password,
--       role or membership changes (or they are removed). Until now a demoted or removed
--       member kept full access for the rest of the token's 30 days.
--    2. Members may change only THEIR OWN entries in meals / bazar / rent / utility
--       (the rows are shared, one per day or month, so this is checked key by key).
--       Bills, the bazar utility column and deleting rows are staff-only.
--    3. Receipts: a member can't create a manager-issued or "confirmed by" receipt,
--       and sees only their own receipts.
--    4. Push tokens and day-offs: members touch only their own rows.
--    5. Audit log: who wrote an entry is stamped by the database, and category/action
--       are plain words (a crafted category was able to inject a click handler).
--    6. Push trigger sends a shared secret; send-push now refuses anything else.
-- ============================================================

-- ══════════════ 1. REVOCABLE SESSIONS ══════════════
alter table members add column if not exists session_valid_after timestamptz;

-- Tokens issued before this moment are refused. Bumped whenever something the
-- token vouches for changes.
create or replace function mm_bump_session() returns trigger
language plpgsql as $$
begin
  if new.password  is distinct from old.password
  or new.role      is distinct from old.role
  or (new.left_at is distinct from old.left_at
      -- a planned (future) last day must not sign the member out yet
      and (new.left_at is null or new.left_at <= (now() at time zone 'Asia/Dhaka')::date))
  or new.mess_id   is distinct from old.mess_id then
    new.session_valid_after := date_trunc('second', now());
  end if;
  return new;
end $$;
drop trigger if exists mm_bump_session on members;
create trigger mm_bump_session before update on members
  for each row execute function mm_bump_session();

-- Browsers may not move the cut-off themselves.
revoke update on members from authenticated;
do $$
declare cols text;
begin
  select string_agg(quote_ident(column_name), ', ') into cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'members'
    and column_name <> 'session_valid_after';
  -- (a column added to members later needs its own `grant update (...)`)
  execute format('grant update (%s) on members to authenticated', cols);
end $$;

-- Is the caller's token still good? Checked once per request and cached for the
-- rest of the transaction (policies call this for every row).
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
  -- session-revocation.sql, if it has been run (so re-running this file keeps sign-out working)
  if ok and to_regclass('public.revoked_sessions') is not null then
    ok := not exists (select 1 from revoked_sessions r where r.jti = j->>'jti');
  end if;
  perform set_config('mm.session_ok', case when ok then 't' else 'f' end, true);
  return ok;
exception when others then
  return false;
end $$;

-- Every policy goes through these, so a revoked token now sees and changes nothing.
create or replace function mm_mess_id() returns uuid language sql stable as $$
  select case when mm_session_ok() then nullif(auth.jwt()->>'mess_id','')::uuid end $$;
create or replace function mm_member_id() returns uuid language sql stable as $$
  select case when mm_session_ok() then nullif(auth.jwt()->>'member_id','')::uuid end $$;
create or replace function mm_role() returns text language sql stable as $$
  select case when mm_session_ok() then coalesce(auth.jwt()->>'app_role','') else '' end $$;

-- To sign EVERYONE out once (e.g. after deploying this), uncomment:
-- update members set session_valid_after = date_trunc('second', now());


-- ══════════════ 2. OWN ENTRIES ONLY IN SHARED ROWS ══════════════
-- A JSON object without the caller's own keys (id, id_day, id_night, and the same
-- for their name, for rows written before member-id-keys.sql).
create or replace function mm_strip_own(j jsonb, ids text[]) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
  from jsonb_each(coalesce(j, '{}'::jsonb))
  where not (key = any(ids) or regexp_replace(key, '_(day|night)$', '') = any(ids))
$$;
-- rent.entries without the caller's own entry, order kept.
create or replace function mm_strip_own_entries(j jsonb, ids text[]) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_agg(e order by n), '[]'::jsonb)
  from jsonb_array_elements(coalesce(j, '[]'::jsonb)) with ordinality as t(e, n)
  where not (coalesce(e->>'member_id', '') = any(ids) or coalesce(e->>'name', '') = any(ids))
$$;

-- Only created if missing: member-entry-limits.sql replaces it with a stricter version,
-- and re-running this file must not bring the old one back.
do $do$ begin
if to_regprocedure('public.mm_guard_own_entries()') is null then
execute $sql$
create function mm_guard_own_entries() returns trigger
language plpgsql security definer set search_path = public as $fn$
declare
  me  uuid;
  ids text[];
  o   record;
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

  if tg_table_name = 'meals' then
    if mm_strip_own(case when tg_op = 'UPDATE' then old.meals end, ids) <> mm_strip_own(new.meals, ids) then
      raise exception 'You can only change your own meals' using errcode = '42501';
    end if;
  elsif tg_table_name = 'bazar' then
    if mm_strip_own(case when tg_op = 'UPDATE' then old.bazar end, ids) <> mm_strip_own(new.bazar, ids)
       or coalesce(new.utility, '{}'::jsonb) <> coalesce(case when tg_op = 'UPDATE' then old.utility end, '{}'::jsonb) then
      raise exception 'You can only change your own bazar' using errcode = '42501';
    end if;
  elsif tg_table_name = 'rent' then
    if mm_strip_own_entries(case when tg_op = 'UPDATE' then old.entries end, ids) <> mm_strip_own_entries(new.entries, ids) then
      raise exception 'You can only change your own rent entry' using errcode = '42501';
    end if;
  elsif tg_table_name = 'utility_payments' then
    if mm_strip_own(case when tg_op = 'UPDATE' then old.payments end, ids) <> mm_strip_own(new.payments, ids)
       or coalesce(new.bills, '{}'::jsonb) <> coalesce(case when tg_op = 'UPDATE' then old.bills end, '{}'::jsonb) then
      raise exception 'You can only change your own utility payment' using errcode = '42501';
    end if;
  end if;

  if tg_op = 'UPDATE' and (new.mess_id is distinct from old.mess_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return new;
end $fn$;
$sql$;
end if;
end $do$;

do $$
declare t text;
begin
  foreach t in array array['meals','bazar','rent','utility_payments'] loop
    if to_regclass('public.'||t) is null then continue; end if;
    execute format('drop trigger if exists mm_own_entries on %I', t);
    execute format('create trigger mm_own_entries before insert or update or delete on %I
                    for each row execute function mm_guard_own_entries()', t);
  end loop;
end $$;


-- ══════════════ 3. RECEIPTS (member_payments) ══════════════
drop policy if exists mm_mp_read on member_payments;
drop policy if exists mm_mp_ins  on member_payments;
create policy mm_mp_read on member_payments for select using (
  mess_id = mm_mess_id() and (mm_is_staff() or member_id = mm_member_id()));
-- A member files a request (pending) or records their own Rent/Utility payment
-- (confirmed, source 'member', nobody's confirmation stamped on it).
create policy mm_mp_ins on member_payments for insert with check (
  mess_id = mm_mess_id() and (
    mm_is_staff()
    or (member_id = mm_member_id()
        and source = 'member'
        and confirmed_by is null
        and status in ('pending', 'confirmed'))));


-- ══════════════ 4. PUSH TOKENS + DAY-OFFS: own rows ══════════════
do $$
begin
  if to_regclass('public.push_tokens') is not null then
    execute 'drop policy if exists mm_push_tokens_all on push_tokens';
    execute 'drop policy if exists mm_push_tokens_own on push_tokens';
    -- only send-push (service role) needs to see other people's tokens
    execute 'create policy mm_push_tokens_own on push_tokens for all
             using (mess_id = mm_mess_id() and member_id = mm_member_id())
             with check (mess_id = mm_mess_id() and member_id = mm_member_id())';
  end if;
  if to_regclass('public.meal_attendance') is not null then
    execute 'drop policy if exists mm_meal_attendance_all on meal_attendance';
    execute 'drop policy if exists mm_attend_read on meal_attendance';
    execute 'drop policy if exists mm_attend_write on meal_attendance';
    execute 'create policy mm_attend_read on meal_attendance for select using (mess_id = mm_mess_id())';
    execute 'create policy mm_attend_write on meal_attendance for all
             using (mess_id = mm_mess_id() and (mm_is_staff() or member_id = mm_member_id()))
             with check (mess_id = mm_mess_id() and (mm_is_staff() or member_id = mm_member_id()))';
  end if;
end $$;


-- ══════════════ 5. AUDIT LOG ══════════════
-- Category and action are plain words (NOT VALID: old rows are left as they are).
alter table audit_log drop constraint if exists audit_log_entity_word;
alter table audit_log add constraint audit_log_entity_word check (entity ~ '^[a-z_]{1,32}$') not valid;
alter table audit_log drop constraint if exists audit_log_action_word;
alter table audit_log add constraint audit_log_action_word check (action ~ '^[a-z_]{1,16}$') not valid;

-- Who did it comes from the token, not from the browser.
create or replace function mm_stamp_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare me uuid := mm_member_id();
begin
  if me is not null then
    new.actor_id := me;
    new.actor_name := coalesce((select name from members where id = me), new.actor_name);
  end if;
  return new;
end $$;
drop trigger if exists mm_stamp_audit on audit_log;
create trigger mm_stamp_audit before insert on audit_log
  for each row execute function mm_stamp_audit();


-- ══════════════ 6. PUSH TRIGGER sends the shared secret ══════════════
-- One-time setup — pick a long random value (e.g. `openssl rand -hex 32`) and:
--   select vault.create_secret('<the value>', 'push_hook_secret');
--   supabase secrets set PUSH_HOOK_SECRET=<the same value>
create or replace function public.tg_send_push() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare secret text;
begin
  begin
    select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_hook_secret' limit 1;
    perform net.http_post(
      url     := 'https://lrzotklutnyzcadutgwf.supabase.co/functions/v1/send-push',
      headers := jsonb_build_object(
        'Content-Type',  'application/json',
        'x-push-secret', coalesce(secret, '')
      ),
      body    := jsonb_build_object('type', 'INSERT', 'table', tg_table_name, 'record', to_jsonb(new))
    );
  exception when others then
    -- never let a push problem block saving the notification itself
    raise warning 'tg_send_push: %', sqlerrm;
  end;
  return new;
end $$;


-- ══════════════ DEPLOY ══════════════
--   supabase functions deploy mm-auth     --no-verify-jwt
--   supabase functions deploy send-push   --no-verify-jwt
--   supabase functions deploy scan-receipt --no-verify-jwt
--   supabase functions delete sign-session-jwt        (if it still exists)
--
-- ---- verify ----
-- select tgname, tgrelid::regclass from pg_trigger where tgname in ('mm_own_entries','mm_bump_session','mm_stamp_audit');
-- select tablename, policyname, cmd from pg_policies where schemaname = 'public' order by 1, 2;
-- Members still on old unsalted passwords (they are upgraded at their next sign-in):
-- select name, username from members where password not like 'pbkdf2:%';
