-- What a member can and can't do through the API. Any failed check stops with an error.
begin;
insert into messes (id, name) values ('00000000-0000-0000-0000-0000000000a1', 'A');
insert into members (id, mess_id, name, username, password, role) values
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'Boss', 'boss', 'x', 'manager'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a1', 'Mal',  'mal',  'x', 'member'),
  ('00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000a1', 'Sub',  'sub',  'x', 'sub_manager');

create function pg_temp.be(p_id text, p_role text) returns void language sql as $$
  select set_config('mm.session_ok', '', true), set_config('request.jwt.claims', json_build_object('role', 'authenticated',
    'member_id', p_id, 'mess_id', '00000000-0000-0000-0000-0000000000a1', 'app_role', p_role, 'iat', 4000000000)::text, true);
$$;
create function pg_temp.refused(q text, why text) returns void language plpgsql as $$
begin
  begin execute q;
  exception when others then
    if sqlerrm like why then raise notice 'ok  refused: %', q; return; end if;
    raise exception 'wrong error for %: %', q, sqlerrm;
  end;
  raise exception 'NOT REFUSED: %', q;
end $$;

grant execute on function pg_temp.be(text, text), pg_temp.refused(text, text) to authenticated;

-- the manager's data: November is closed
select pg_temp.be('00000000-0000-0000-0000-0000000000b1', 'manager');
insert into meals (mess_id, date, meals) values
  ('00000000-0000-0000-0000-0000000000a1', '2026-11-05', '{"00000000-0000-0000-0000-0000000000b1_day":3}'),
  ('00000000-0000-0000-0000-0000000000a1', '2026-12-05', '{"00000000-0000-0000-0000-0000000000b1_day":3}');
insert into bazar (mess_id, date, bazar) values ('00000000-0000-0000-0000-0000000000a1', '2026-12-05', '{"00000000-0000-0000-0000-0000000000b1":500}');
insert into rent (mess_id, month_key, month, year, month_name, entries) values ('00000000-0000-0000-0000-0000000000a1', '2026-12', 11, 2026, 'December',
  '[{"member_id":"00000000-0000-0000-0000-0000000000b1","name":"Boss","rent":5000,"paid":0,"status":"unpaid"},{"member_id":"00000000-0000-0000-0000-0000000000b2","name":"Mal","rent":5000,"paid":0,"status":"unpaid"}]');
insert into utility_payments (mess_id, month_key, month, year, month_name, bills) values
  ('00000000-0000-0000-0000-0000000000a1', '2026-11', 10, 2026, 'November', '{"locked":true}'),
  ('00000000-0000-0000-0000-0000000000a1', '2026-12', 11, 2026, 'December', '{"elec":900}');

set local role authenticated;
select pg_temp.be('00000000-0000-0000-0000-0000000000b2', 'member');
select pg_temp.refused($$update meals set date = '1999-01-01' where date = '2026-11-05'$$, '%can''t be moved%');
select pg_temp.refused($$update meals set date = '1999-01-01' where date = '2026-12-05'$$, '%can''t be moved%');
select pg_temp.refused($$update bazar set date = '1999-01-01'$$, '%can''t be moved%');
select pg_temp.refused($$update rent set month_key = '1999-01'$$, '%can''t be moved%');
select pg_temp.refused($$update utility_payments set month_key = '1999-01' where month_key = '2026-11'$$, '%can''t be moved%');
select pg_temp.refused($$update rent set entries = jsonb_set(entries, '{1,status}', '"<i>"')$$, 'Unknown payment status');
select pg_temp.refused($$update utility_payments set payments = '{"00000000-0000-0000-0000-0000000000b2":{"paid":0,"status":"<i>"}}' where month_key = '2026-12'$$, 'Unknown payment status');
select pg_temp.refused($$insert into rent (mess_id, month_key, month, year, month_name) values (mm_mess_id(), '<i>-12', 11, 2026, 'x')$$, '%month_key_format%');
select pg_temp.refused($$insert into utility_payments (mess_id, month_key, month, year, month_name) values (mm_mess_id(), '<i>-12', 11, 2026, 'x')$$, '%month_key_format%');
select pg_temp.refused($$update rent set entries = jsonb_set(entries, '{1,rent}', '0')$$, '%change the rent you owe%');

-- the saves the app really makes (upsert of the whole row) still work
insert into meals (mess_id, date, meals) select mess_id, date, meals || '{"00000000-0000-0000-0000-0000000000b2_day":1}' from meals where date = '2026-12-05'
  on conflict (mess_id, date) do update set meals = excluded.meals;
insert into bazar (mess_id, date, bazar, utility) select mess_id, date, bazar || '{"00000000-0000-0000-0000-0000000000b2":200}', utility from bazar
  on conflict (mess_id, date) do update set bazar = excluded.bazar, utility = excluded.utility;
insert into rent (mess_id, month_key, month, year, month_name, entries)
  select mess_id, month_key, month, year, month_name, jsonb_set(jsonb_set(entries, '{1,status}', '"partial"'), '{1,paid}', '100') from rent
  on conflict (mess_id, month_key) do update set month = excluded.month, year = excluded.year, month_name = excluded.month_name, entries = excluded.entries;
insert into utility_payments (mess_id, month_key, month, year, month_name, bills, payments)
  select mess_id, month_key, month, year, month_name, bills, '{"00000000-0000-0000-0000-0000000000b2":{"paid":50,"status":"partial"}}' from utility_payments where month_key = '2026-12'
  on conflict (mess_id, month_key) do update set month = excluded.month, year = excluded.year, month_name = excluded.month_name, bills = excluded.bills, payments = excluded.payments;

select pg_temp.be('00000000-0000-0000-0000-0000000000b3', 'sub_manager');
select pg_temp.refused($$update meals set date = '1999-01-01' where date = '2026-11-05'$$, '%can''t be moved%');
update utility_payments set bills = bills || '{"gas":300}' where month_key = '2026-12';

reset role;
do $$ begin
  if (select count(*) from audit_log) <> 4 then raise exception 'expected 4 audit lines for the member''s 4 saves'; end if;
  if (select (bills->>'gas')::int from utility_payments where month_key = '2026-12') <> 300 then raise exception 'sub-manager save lost'; end if;
end $$;
rollback;

-- state that re-running files must not undo
do $$ begin
  if exists (select 1 from pg_policies where policyname = 'allow_anon_all') then raise exception 'an open policy exists'; end if;
  if not (select prosrc like '%revoked_sessions%' from pg_proc where proname = 'mm_session_ok') then raise exception 'sign-out check lost'; end if;
  if not (select prosrc like '%mm_check_own_rent%' from pg_proc where proname = 'mm_guard_own_entries') then raise exception 'entry limits lost'; end if;
  if not (select prosrc like '%x-push-secret%' from pg_proc where proname = 'tg_send_push') then raise exception 'push secret lost'; end if;
end $$;
