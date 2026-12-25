# New House Safeguards Implementation Plan

**Goal:** Moving house can't lose either house's advance.
**Architecture:** Two marks on rent entries (JSON): `house_advance`, `advance_reduced`.
**Tech Stack:** Vanilla JS, `node --test`.
**Spec:** docs/superpowers/specs/2026-12-26-new-house-safeguards-design.md

## Review Focus
- A save fails partway: pressing Save again works and isn't blocked.
- New advance equals the old one, then Move house runs again: new advance kept.
- Old advance only partly used: the rest still blocks until returned.
- Newcomer whose advance was typed in Add member: not blocked.
- Saving Room Rent keeps both marks; Undo clears `advance_reduced`.

### Task 1: Marks and form
**Files:** `js/core/db.js` (`dbRentSince(key)`), `js/core/helpers.js`, `js/core/events.js`, `js/manager/advance.js`,
`js/manager/utility.js`, tests `tests/unit/new-house.test.mjs`, `tests/unit/advance.test.mjs`
- [x] Failing tests for each line above, plus totals
- [x] Implement; run unit tests, `node scripts/check-handlers.mjs`; try the 4 + 2 move in the demo
