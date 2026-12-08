-- supabase/privilege-cleanup.sql
--
-- Takes away database privileges browsers never need. Run it AFTER every other migration
-- (it revokes functions they create), and again after adding a new function. Safe to re-run.
--
-- 1. FUNCTIONS. Postgres lets everyone (PUBLIC) execute a new function, and Supabase also
--    grants anon and authenticated. So anyone with the public anon key could call any of
--    them through /rest/v1/rpc, e.g. mm_month_locked (SECURITY DEFINER) answered for any
--    mess whether a month was closed. Now browsers may only execute the helpers the RLS
--    policies call, and only once signed in. Functions created later start with no
--    browser access: one a policy calls needs its own
--        grant execute on function <name>(<args>) to authenticated;
--    Trigger functions need no grant (Postgres doesn't check EXECUTE when a trigger fires).
--
-- 2. member_key_backup kept its default anon / authenticated table grants. RLS blocks it
--    anyway (no policy), but nothing should be granted at all.
--
-- verify (at the bottom) shows what's left.

begin;

-- mm_guard_closed_month (security-lockdown.sql) ran as the caller and called
-- mm_month_locked, so browsers needed EXECUTE on it. Run it as its owner instead, like the
-- other guard triggers: it only reads utility_payments and the caller's own token claims.
alter function mm_guard_closed_month() security definer set search_path = public;

-- Everything in public, except functions that belong to an extension (e.g. uuid-ossp, if
-- it was installed into public: column defaults call it as the inserting user).
do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and not exists (select 1 from pg_depend d
                      where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);   -- edge functions
  end loop;
end $$;

-- What the RLS policies call as the signed-in user (mm_mess_id etc. call mm_session_ok).
grant execute on function mm_session_ok(), mm_mess_id(), mm_member_id(), mm_role(),
  mm_is_mgr(), mm_is_staff() to authenticated;

-- Functions created later (by the role running this, i.e. postgres in the SQL editor).
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
alter default privileges in schema public grant execute on functions to service_role;

-- 2.
revoke all on member_key_backup from anon, authenticated;

commit;

-- ---- verify ----
-- Functions a browser can still execute (expect only the six helpers, for authenticated):
--   select p.proname, r.rolname
--   from pg_proc p cross join (values ('anon'), ('authenticated')) r(rolname)
--   where p.pronamespace = 'public'::regnamespace
--     and has_function_privilege(r.rolname, p.oid, 'execute')
--   order by 1, 2;
-- From a signed-out browser: POST /rest/v1/rpc/mm_month_locked → 401 / permission denied.
-- Signed in as a member: the app works as before; editing a closed month is still refused.
