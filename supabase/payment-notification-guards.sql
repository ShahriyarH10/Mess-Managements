-- ============================================================
--  MessManager — receipts and notifications members can't forge
--  Run AFTER member-entry-limits.sql: Dashboard → SQL Editor → Run.
--  Safe to re-run. Changes no existing data.
--
--  1. RECEIPTS (member_payments)
--     A member records their own Rent / Utility payment in the app: the amount is
--     credited to their rent / utility entry, then a "confirmed" receipt is stored.
--     Until now the receipt was accepted on its own, so a member could call the API
--     and create a confirmed receipt for money that was never recorded anywhere.
--     Now:
--       • when a member's own rent / utility "paid" goes up, the database notes the
--         credit (member_payment_credits);
--       • a member's confirmed receipt is accepted only if it matches an unused credit
--         (same member, month, rent-or-utility, amount, within 15 minutes), which it
--         then uses up — one credit, one receipt;
--       • who it is from (member_name, created_by) is set by the database, and a
--         member's pending request can't carry a split / still-due of its own.
--
--  2. NOTIFICATIONS
--     A member could post a notification in someone else's name, of any type
--     (e.g. "payment_confirmed"), aimed at any member — and send-push turned it into
--     a real push. Now:
--       • from_id / from_name always come from the session token;
--       • members may post only the types the app sends (meal / bazar / rent /
--         utility updates and payment requests), as "new", with a short note;
--       • only staff can aim a notification at one member (data.to_member_id).
--
--  Staff, the SQL editor and the service role are not limited, except that
--  notifications are always stamped with the real sender.
-- ============================================================

-- ══════════════ 1. RECEIPTS ══════════════

create table if not exists member_payment_credits (
  id         bigserial primary key,
  mess_id    uuid not null,
  member_id  uuid not null,
  month_key  text not null,
  kind       text not null check (kind in ('rent', 'utility')),
  amount     numeric(12,2) not null check (amount > 0),
  created_at timestamptz not null default now(),
  used_at    timestamptz
);
create index if not exists idx_mp_credits_member on member_payment_credits (member_id, month_key, kind, created_at);
alter table member_payment_credits enable row level security;   -- no policies: browsers get nothing
revoke all on member_payment_credits from anon, authenticated;

-- A member's own rent / utility "paid" went up → note the credit.
create or replace function mm_record_own_credit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  me  uuid;
  nm  text;
  ids text[];
  o   numeric;
  n   numeric;
  op  jsonb;
  np  jsonb;
begin
  if coalesce(current_setting('request.jwt.claims', true), '') = ''
     or auth.role() = 'service_role' or mm_is_staff() then
    return null;
  end if;
  me := mm_member_id();
  if me is null then return null; end if;
  select name into nm from members where id = me;
  ids := array_remove(array[me::text, nm], null);

  if tg_table_name = 'rent' then
    select coalesce(sum(mm_num(e->'paid')), 0) into o
      from jsonb_array_elements(mm_own_entries(case when tg_op = 'UPDATE' then old.entries end, ids)) e;
    select coalesce(sum(mm_num(e->'paid')), 0) into n
      from jsonb_array_elements(mm_own_entries(new.entries, ids)) e;
  else
    op := mm_own_part(case when tg_op = 'UPDATE' then old.payments end, ids);
    np := mm_own_part(new.payments, ids);
    o := mm_num(coalesce(op -> me::text, op -> nm) -> 'paid');
    n := mm_num(coalesce(np -> me::text, np -> nm) -> 'paid');
  end if;

  if round(n - o, 2) > 0 then
    insert into member_payment_credits (mess_id, member_id, month_key, kind, amount)
    values (new.mess_id, me, new.month_key,
            case when tg_table_name = 'rent' then 'rent' else 'utility' end, round(n - o, 2));
  end if;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['rent', 'utility_payments'] loop
    if to_regclass('public.'||t) is null then continue; end if;
    execute format('drop trigger if exists mm_record_own_credit on %I', t);
    execute format('create trigger mm_record_own_credit after insert or update on %I
                    for each row execute function mm_record_own_credit()', t);
  end loop;
end $$;

-- What a member may store in member_payments.
create or replace function mm_guard_member_receipt() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  me     uuid;
  nm     text;
  want   text;
  credit bigint;
  k      text;
  v      jsonb;
begin
  if coalesce(current_setting('request.jwt.claims', true), '') = ''
     or auth.role() = 'service_role' or mm_is_staff() then
    return new;
  end if;
  me := mm_member_id();
  if me is null or new.member_id is distinct from me then
    raise exception 'Please sign in again' using errcode = '42501';
  end if;
  select name into nm from members where id = me;

  -- who it is from comes from the token, never from the browser
  new.member_name  := coalesce(nm, new.member_name);
  new.created_by   := coalesce(nm, new.created_by);
  new.source       := 'member';
  new.confirmed_by := null;

  if new.month is null or new.year is null
     or new.month_key is distinct from format('%s-%s', new.year, lpad((new.month + 1)::text, 2, '0')) then
    raise exception 'Receipt month doesn''t match' using errcode = '22023';
  end if;

  if new.status = 'pending' then
    -- a request: the manager fills in how it is split when confirming it
    new.split := null;
    new.still_due := null;
    new.confirmed_at := null;
    return new;
  end if;

  if new.status <> 'confirmed' then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  -- A confirmed receipt from a member = their own Rent or Utility payment, all of it
  -- to one of the two. It must match a payment that was really recorded.
  if jsonb_typeof(new.split) <> 'object' then
    raise exception 'A receipt needs a recorded payment' using errcode = '42501';
  end if;
  if abs(mm_num(new.split->'allocRent') - new.amount) < 0.005 then want := 'rent';
  elsif abs(mm_num(new.split->'allocUtil') - new.amount) < 0.005 then want := 'utility';
  else
    raise exception 'A receipt needs a recorded payment' using errcode = '42501';
  end if;
  for k, v in select key, value from jsonb_each(new.split) loop
    if k <> (array['allocRent', 'allocUtil'])[(want = 'utility')::int + 1] and mm_num(v) <> 0 then
      raise exception 'A receipt needs a recorded payment' using errcode = '42501';
    end if;
  end loop;

  select id into credit from member_payment_credits
   where member_id = me and mess_id = new.mess_id and month_key = new.month_key and kind = want
     and used_at is null and abs(amount - new.amount) < 0.005
     and created_at > now() - interval '15 minutes'
   order by created_at
   limit 1
   for update skip locked;
  if credit is null then
    raise exception 'A receipt needs a recorded payment' using errcode = '42501';
  end if;
  update member_payment_credits set used_at = now() where id = credit;

  new.confirmed_at := now();
  return new;
end $$;

drop trigger if exists mm_guard_member_receipt on member_payments;
create trigger mm_guard_member_receipt before insert on member_payments
  for each row execute function mm_guard_member_receipt();


-- ══════════════ 2. NOTIFICATIONS ══════════════
create or replace function mm_guard_notification() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  me uuid;
  nm text;
begin
  if coalesce(current_setting('request.jwt.claims', true), '') = '' or auth.role() = 'service_role' then
    return new;
  end if;
  me := mm_member_id();
  if me is null then raise exception 'Please sign in again' using errcode = '42501'; end if;
  select name into nm from members where id = me;

  -- the sender is whoever is signed in — for everyone, staff included
  new.from_id   := me;
  new.from_name := coalesce(nm, new.from_name);

  if mm_is_staff() then return new; end if;

  if new.type not in ('meal_update', 'bazar_update', 'rent_update', 'utility_update', 'payment_request') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  new.status := 'new';
  new.note   := left(coalesce(new.note, ''), 300);
  if jsonb_typeof(new.data) is distinct from 'object' then new.data := '{}'::jsonb; end if;
  new.data := new.data - 'to_member_id';   -- only staff can aim a push at one member
  if pg_column_size(new.data) > 4000 then
    raise exception 'Notification is too large' using errcode = '22023';
  end if;
  return new;
end $$;

drop trigger if exists mm_guard_notification on notifications;
create trigger mm_guard_notification before insert on notifications
  for each row execute function mm_guard_notification();

-- Browsers have no business calling these directly.
revoke execute on function mm_record_own_credit(), mm_guard_member_receipt(), mm_guard_notification()
  from public, anon, authenticated;

-- ---- verify ----
-- select tgname, tgrelid::regclass from pg_trigger
--  where tgname in ('mm_record_own_credit', 'mm_guard_member_receipt', 'mm_guard_notification');
-- Housekeeping (optional): select count(*) from member_payment_credits where used_at is null;
