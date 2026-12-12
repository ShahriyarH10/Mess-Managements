-- ============================================================
--  MessManager — mess name and address are plain text
--  Run in Supabase: Dashboard → SQL Editor → Run. Safe to re-run. Changes no data.
--
--  The mess name is shown on every member's receipts and print-outs. Sign-up (mm-auth)
--  already strips < and >, but renaming the mess later (Settings → Mess details) wrote
--  whatever the manager typed, so a name like <meta http-equiv="refresh" …> could put
--  markup on members' receipts. The app escapes it now; this refuses it at the source.
--
--  Same rules as mm-auth's clean(): no < >, no control characters, at most 80 characters;
--  the name can't be blank.
--  NOT VALID: existing rows aren't checked (find them with the query below), but any
--  insert or update from now on must pass.
-- ============================================================

alter table messes drop constraint if exists messes_name_plain;
alter table messes add constraint messes_name_plain check (
  length(btrim(name)) between 1 and 80 and name !~ '[<>[:cntrl:]]'
) not valid;

alter table messes drop constraint if exists messes_location_plain;
alter table messes add constraint messes_location_plain check (
  location is null or (length(location) <= 80 and location !~ '[<>[:cntrl:]]')
) not valid;

-- ---- verify ----
-- Rows from before this rule that break it (fix them, then the constraints can be validated):
--   select id, name, location from messes
--   where not (length(btrim(name)) between 1 and 80 and name !~ '[<>[:cntrl:]]')
--      or not (location is null or (length(location) <= 80 and location !~ '[<>[:cntrl:]]'));
--   alter table messes validate constraint messes_name_plain;
--   alter table messes validate constraint messes_location_plain;
-- Signed in as a manager: renaming the mess to "<b>x</b>" now fails with a check violation (23514).
