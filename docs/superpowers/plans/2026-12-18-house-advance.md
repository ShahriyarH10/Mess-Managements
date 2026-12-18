# House Advance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The manager can replace a member or move house, and the app applies each advance to the last month's rent.

**Architecture:** `members.advance` holds what the landlord still holds for a member. Applying it moves an amount into that month's rent entry as `advance_used`. `calcMemberSettlement` reports `roomRent` net of it, so settlement screens follow automatically.

**Tech Stack:** Vanilla JS classic scripts, Supabase (SQL + edge functions), in-memory demo mock, `node --test`.

**Spec:** docs/superpowers/specs/2026-12-18-house-advance-design.md

## Global Constraints
- Advance is never returned in cash. It only covers rent, never meals or bills.
- Replacement's advance equals the leaver's advance; replacement joins on the 1st of the following month.
- Manager only (`requireManager`). Locked months (`isMonthLocked`) cannot be changed.
- Every apply shows a preview and needs confirmation. Undo works while the month is unlocked.
- Strict CSP: `data-on-*` handlers, added to `HANDLERS` in `js/core/events.js`. Escape user strings. Icons via `ic()`. No emoji.
- Never touch the real world from the demo, or the reverse.
- Work on branch `feature/house-advance`.

## Review Focus
- Rent already part-paid before applying: advance covers only `rent - paid` (Task 1).
- Apply pressed twice, or retried after a failed save: the advance is used once (Task 1).
- Saving Room Rent afterwards keeps `advance_used` (Task 4).
- Leaver with a future last day can still sign in and is not billed afterwards (Task 3).
- Advance larger than rent: rent due is 0, the remainder stays on the member (Task 1).

---

### Task 1: Calculation

**Files:** Modify `js/core/helpers.js`. Create `tests/unit/advance.test.mjs` (use `loadHelpers` from `load-helpers.mjs`).

**Produces:**
- `rentDueOf(entry) -> number` = `max(0, rent - advance_used)`
- `applyAdvance(entry, advance) -> { entry, used, left }`; does not mutate input
- `undoAdvance(entry) -> { entry, restored }`
- `calcMemberSettlement(...)`: `roomRent` = `rentDueOf(entry)`, new field `advanceUsed`

- [ ] Write the failing tests:
```js
const run = (e, a) => h.get("applyAdvance")(e, a);
// full cover
let r = run({ rent: 4000, paid: 0 }, 4000);
assert.deepEqual([r.used, r.left, r.entry.status], [4000, 0, "paid"]);
assert.equal(h.get("rentDueOf")(r.entry), 0);
// smaller advance
assert.equal(h.get("rentDueOf")(run({ rent: 4000, paid: 0 }, 3000).entry), 1000);
// larger advance
assert.deepEqual([run({ rent: 4000, paid: 0 }, 5000).used, run({ rent: 4000, paid: 0 }, 5000).left], [4000, 1000]);
// part-paid
r = run({ rent: 4000, paid: 1500 }, 4000);
assert.deepEqual([r.used, r.left], [2500, 1500]);
// twice
r = run(run({ rent: 4000, paid: 0 }, 4000).entry, 4000);
assert.deepEqual([r.used, r.left], [0, 4000]);
// undo
assert.equal(h.get("undoAdvance")(run({ rent: 4000, paid: 0 }, 4000).entry).restored, 4000);
```
Plus one `calcMemberSettlement` test (rent 4000, `advance_used` 4000: `roomRent` 0, `advanceUsed` 4000) and one `calcPrevDueForMember` test (the next month carries 0 rent due).
- [ ] Run `node --test 'tests/unit/*.test.mjs'`. Expected: the new tests fail.
- [ ] Implement. An entry that already has `advance_used > 0` returns `used: 0`. Status is `paid` when `paid >= rentDueOf`, `partial` when `paid > 0`, else `unpaid`.
- [ ] Run tests. Expected: all pass.
- [ ] Commit: `feat: apply house advance to rent in settlement math`

### Task 2: Database, data access, demo

**Files:** Create `supabase/member-advance.sql`. Modify `database.sql`, `js/core/db.js`, `js/demo/seed.js`, `js/demo/mock-client.js` (only if a new query shape appears), `tests/unit/demo-seed.test.mjs`.

**Produces:** `members.advance numeric not null default 0 check (advance >= 0)`; `"advance"` in `_memberOptCols`; `dbSetAdvance(memberId, amount)`; `dbSaveMember` sends `advance` only when set.

- [ ] Failing test in `demo-seed.test.mjs`: every current demo member has a numeric `advance` equal to their `rent`.
- [ ] Write the SQL with `grant select (advance), insert (advance), update (advance) on members to authenticated`, following `supabase/member-id-keys.sql`. The existing manager-only policies cover writes.
- [ ] Implement. A missing column must raise "run supabase/member-advance.sql", not save silently.
- [ ] Run tests, then re-run `supabase/privilege-cleanup.sql` on a test project and confirm a member token cannot update `advance`.
- [ ] Commit: `feat: store each member's house advance`

### Task 3: A future last day

Today any `left_at` removes and signs out a member at once. A planned leaver must stay until that day.

**Files:** Modify `js/core/db.js` (`dbGetMembers`), `supabase/functions/mm-auth/index.ts` (lines 115, 330, 379, 424), `supabase/functions/scan-receipt/index.ts:103`, `supabase/session-revocation.sql`, `supabase/security-hardening.sql` (the `left_at is null` check), `js/core/helpers.js`; test in `tests/unit/advance.test.mjs`.

**Produces:** `hasLeft(member, todayStr) -> boolean` = `!!left_at && left_at <= todayStr`. SQL equivalent: `left_at is null or left_at > (now() at time zone 'Asia/Dhaka')::date`.

- [ ] Failing test: `left_at` null is false; yesterday and today are true; tomorrow is false. A member with `left_at` `2026-12-31` is active in `2026-12` and not in `2027-01`.
- [ ] Implement `hasLeft` and use it in every listed place.
- [ ] Run tests. In the demo, give a member a future last day and confirm they still appear and can sign in.
- [ ] Commit: `feat: allow a planned last day`

### Task 4: Every screen that reads rent directly

**Files:** `js/manager/utility.js`, `js/manager/dashboard.js:45,284`, `js/manager/collect.js:503`, `js/manager/payment-requests.js:109`, `js/manager/collect-reverse.js:223,404`, `js/member/pages.js:509,521,670`, `js/manager/profiles.js:121`, `js/member/dashboard.js:763`. `recap-data.js` stays on gross rent (the advance was the member's own money).

**Consumes:** `rentDueOf`.

- [ ] Failing test: `mergeRentRow(oldEntry, formValues)` (new, in `helpers.js`) keeps `advance_used`, `replaced_by` and `replacement_advance`.
- [ ] Implement it and use it in `_saveRent`.
- [ ] Replace every `e.rent` / `target.rent` used as an amount due with `rentDueOf`. Keep the Rent input showing gross rent.
- [ ] Show "Covered by advance ৳X" on the manager's rent row and the member's payments page, and "Replacement advance ৳X" in the month's rent totals.
- [ ] Run `grep -rnE "\.rent\b" js` and account for every hit. Run tests.
- [ ] Commit: `feat: show and respect advance cover on rent screens`

### Task 5: Set up existing advances

**Files:** `js/manager/members.js` (`memberModalHTML`, `getMemberFormData`, members table).

- [ ] Add the field "Advance paid to landlord" (`mm-advance`, number, min 0) to add and edit, and a column in the table. Audit changes.
- [ ] Verify in the demo: edit, reload, value stays.
- [ ] Commit: `feat: enter members' house advance`

### Task 6: Replace a member

**Files:** Create `js/manager/advance.js`; register in `js/core/loader.js` (manager group); modify `js/manager/members.js`, `js/core/events.js`, `js/core/helpers.js`; test `tests/unit/advance.test.mjs`.

**Consumes:** Tasks 1 to 3.

**Produces:** `planReplacement({ leaver, lastMonth, rent, paid, advance }) -> { joined, leftAt, used, leaverPays, houseReceives }`.

- [ ] Failing test: rent 4000, advance 4000, last month `2026-12` gives `joined "2027-01-01"`, `leftAt "2026-12-31"`, `used 4000`, `leaverPays 0`. An advance different from the leaver's is rejected.
- [ ] Implement, then the form: leaver, last month, rent (prefilled from that month's sheet, asked if missing), new member fields, advance (locked to the leaver's).
- [ ] Preview, confirm, then save in this order: add the new member; write the leaver's rent entry (`advance_used`, `replaced_by`, `replacement_advance`); set the leaver's `advance` to `left` and `left_at`. Running it again after a failure must finish the job without repeating a step.
- [ ] Add "Undo" on that rent row: restore the advance and clear `left_at`. The new member is removed by the existing Remove flow.
- [ ] Removing a member who has an advance warns that it will not be used.
- [ ] Run `node scripts/check-handlers.mjs`, tests, and walk through it in the demo.
- [ ] Commit: `feat: replace a member`

### Task 7: Move house

**Files:** `js/manager/advance.js`, `js/core/events.js`, `js/manager/utility.js` (button), `README.md`, `STRUCTURE.md`.

**Produces:** `planMove(members, entries) -> [{ member, rent, paid, used, pays, left }]`.

- [ ] Failing test: three members with advances 4000, 3000, 0 and rent 4000 pay 0, 1000, 4000.
- [ ] Implement: choose the last month (its rent sheet must be saved), preview, confirm, write `advance_used`, reduce each `advance`. Undo restores both.
- [ ] After confirming, offer a list to enter each member's new rent and new advance.
- [ ] Run all checks, then `/tests/smoke.html` in a normal browser. Expected: PASS.
- [ ] Commit: `feat: move house`

## Before release
Run `supabase/member-advance.sql` and the changed SQL files, then `supabase/privilege-cleanup.sql`; deploy `mm-auth` and `scan-receipt`.
