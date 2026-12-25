-- ============================================================
--  Bazar receipt scanning: daily limits for the scan-receipt Edge Function
--  Run in Supabase: Dashboard → SQL Editor → Run. Safe to re-run.
--  Creates one new, empty table and doesn't touch any existing data.
--
--  Every scan uses Google's free daily quota, which all messes share, so
--  scan-receipt records every scan here and refuses more than 30 per member,
--  150 per mess or 400 in total (GEMINI_DAILY_LIMIT) in 24 hours.
--  Photos are NOT stored: only who scanned, and when.
--  Only the function (service role) uses this table. Browsers get no access
--  (RLS on, no policies).
-- ============================================================

create table if not exists receipt_scans (
  id         bigserial primary key,
  mess_id    text not null,
  member_id  text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_receipt_scans_member on receipt_scans (member_id, created_at);
create index if not exists idx_receipt_scans_mess   on receipt_scans (mess_id, created_at);
create index if not exists idx_receipt_scans_created on receipt_scans (created_at);
alter table receipt_scans enable row level security;
revoke all on receipt_scans from anon, authenticated;

-- Housekeeping (optional): rows older than a day are never read again.
-- delete from receipt_scans where created_at < now() - interval '2 days';

-- ---- verify ----
-- select count(*) from receipt_scans;
