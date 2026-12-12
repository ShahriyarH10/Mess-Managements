-- ============================================================
--  MessManager — short-lived access tokens + rotating refresh tokens
--  Run AFTER session-revocation.sql: Dashboard → SQL Editor → Run.
--  Safe to re-run. Creates one new, empty table; changes no existing data.
--  Deploy the matching mm-auth in the same sitting.
--
--  The session token the browser sends to the database used to last 7 days and sat in
--  localStorage, so a script that got into the page could copy it and use it for a week.
--  Now:
--    • access token (JWT) lasts 15 minutes;
--    • a refresh token (random, stored here only as a SHA-256 hash) gets a new access
--      token from mm-auth, and is replaced by a new refresh token every time it is used;
--    • using an already-used refresh token again means a copy is in someone else's hands:
--      mm-auth revokes the whole family (that sign-in), so both copies stop working;
--    • a family ends after 7 days unused, and after 30 days in any case; a password /
--      role / membership change (members.session_valid_after) also ends it.
--
--  Only mm-auth (service role) uses this table. Browsers get no access.
-- ============================================================

create table if not exists refresh_tokens (
  id             uuid primary key default gen_random_uuid(),
  family         uuid not null,                       -- one sign-in on one device
  member_id      uuid not null references members(id) on delete cascade,
  token_hash     text not null unique,                -- sha256 hex of the token
  family_started timestamptz not null,                -- when the sign-in happened
  issued_at      timestamptz not null default now(),
  expires_at     timestamptz not null,
  used_at        timestamptz,                         -- rotated: set when exchanged
  revoked_at     timestamptz                          -- sign-out / reuse / password change
);
create index if not exists idx_refresh_tokens_family on refresh_tokens (family);
create index if not exists idx_refresh_tokens_member on refresh_tokens (member_id);
create index if not exists idx_refresh_tokens_exp    on refresh_tokens (expires_at);
alter table refresh_tokens enable row level security;   -- no policies: service role only
revoke all on refresh_tokens from anon, authenticated;

-- ---- verify ----
-- select count(*) filter (where revoked_at is null and used_at is null and expires_at > now()) as live
-- from refresh_tokens;
-- Sign out everyone everywhere (e.g. after an incident):
--   update refresh_tokens set revoked_at = now() where revoked_at is null;
--   update members set session_valid_after = date_trunc('second', now());
