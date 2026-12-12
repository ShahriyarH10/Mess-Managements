-- supabase/member-unique-names.sql
--
-- Member names and usernames must be unique within a mess, ignoring case and
-- extra spaces. Names key every meal/bazar/rent/utility record, so two members
-- called "Rafi" and "rafi " would share one history. js/manager/members.js
-- already checks this, but only in the browser: two managers adding at the same
-- moment could both pass. These indexes make the database refuse the second one.
--
-- Former (archived) members are included on purpose: they keep their name and
-- username, and rejoining means restoring them, not adding a copy.
--
-- Safe to re-run. If the mess already has duplicates, this stops and lists
-- them; rename one of each pair (Members → Edit), then run it again.

do $$
declare dup text;
begin
  select string_agg(format('mess %s: name "%s" x%s', mess_id, k, n), E'\n') into dup
  from (select mess_id, lower(btrim(regexp_replace(name, '\s+', ' ', 'g'))) k, count(*) n
        from members group by 1, 2 having count(*) > 1) d;
  if dup is not null then raise exception E'Duplicate member names — rename before running:\n%', dup; end if;

  select string_agg(format('mess %s: username "%s" x%s', mess_id, k, n), E'\n') into dup
  from (select mess_id, lower(btrim(username)) k, count(*) n
        from members group by 1, 2 having count(*) > 1) d;
  if dup is not null then raise exception E'Duplicate usernames — rename before running:\n%', dup; end if;
end $$;

create unique index if not exists members_mess_name_ci
  on members (mess_id, lower(btrim(regexp_replace(name, '\s+', ' ', 'g'))));

create unique index if not exists members_mess_username_ci
  on members (mess_id, lower(btrim(username)));
