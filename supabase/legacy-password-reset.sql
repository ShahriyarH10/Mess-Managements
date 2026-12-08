-- supabase/legacy-password-reset.sql
--
-- Clears passwords still stored as old unsalted SHA-256 hashes. Those hashes are fast to
-- crack if the table ever leaks, so mm-auth no longer accepts them; the people affected
-- need a new password from their manager (Members → reset password).
--
-- ORDER:
--   1. Run the SELECT below. Anyone listed who still uses the app (above all, a
--      MANAGER: nobody can reset a manager's password in the app) should sign in once
--      BEFORE you deploy the new mm-auth. The current mm-auth upgrades the hash to PBKDF2
--      on a successful sign-in, and they drop off the list.
--   2. Deploy the new mm-auth (legacy hashes stop working from then on).
--   3. Run the UPDATE. It only touches rows that can no longer sign in anyway.
--      Changing the password also ends their sessions (mm_bump_session).

-- 1. Who still has an unsalted hash?
select s.name as mess, m.name, m.username, m.role, m.left_at
from members m join messes s on s.id = m.mess_id
where m.password not like 'pbkdf2:%'
order by m.role = 'manager' desc, s.name, m.name;

-- 3. Replace them with a value that never matches a password. Commented out so running
--    the whole file can't do it before step 2: uncomment and run it after deploying mm-auth.
-- update members set password = 'reset-required'
-- where password not like 'pbkdf2:%' and password <> 'reset-required';
