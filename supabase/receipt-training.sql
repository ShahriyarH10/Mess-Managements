-- ============================================================
--  Receipt training data: opt-in photos + corrected labels
--  Run in Supabase: Dashboard → SQL Editor → Run. Safe to re-run.
--  Creates one new, empty table and one private storage bucket.
--  Doesn't touch any existing data.
--
--  When a user ticks "Share this photo to help improve scanning" in the
--  Scan receipt window, the scan-receipt Edge Function stores:
--    • the photo (JPEG, ≤ 1600 px) in the private bucket "receipt-training"
--    • the details as the user corrected them (label) and what the AI first
--      read (model_output) in this table
--  scripts/export-receipt-dataset.mjs turns it into a training dataset.
--
--  Only the function and the export script (service role) can read or write
--  either one. Browsers get no access: RLS on and no policies, and the bucket
--  is private with no storage policies.
-- ============================================================

create table if not exists receipt_training (
  id            bigserial primary key,
  mess_id       text not null,
  member_id     text not null,
  image_path    text not null,           -- path inside the receipt-training bucket
  label         jsonb not null,          -- corrected { is_receipt, date, shop, items[], printed_total }
  model_output  jsonb,                   -- the AI's first reading, null if the scan failed
  meta          jsonb not null default '{}'::jsonb,  -- saved amount, mode, app version…
  created_at    timestamptz not null default now()
);
create index if not exists idx_receipt_training_member on receipt_training (member_id, created_at);
create index if not exists idx_receipt_training_mess   on receipt_training (mess_id, created_at);
alter table receipt_training enable row level security;
revoke all on receipt_training from anon, authenticated;

-- Private bucket (no public URLs). 2 MB per photo, JPEG only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipt-training', 'receipt-training', false, 2097152, array['image/jpeg'])
on conflict (id) do nothing;

-- ---- verify ----
-- select count(*) from receipt_training;
-- select id, public from storage.buckets where id = 'receipt-training';

-- ---- remove one member's shared photos (e.g. when they ask) ----
-- 1) list their files:   select image_path from receipt_training where member_id = '<member id>';
-- 2) delete those files in Dashboard → Storage → receipt-training (or the Storage API)
-- 3) delete the rows:    delete from receipt_training where member_id = '<member id>';
