# Simpler Advance Return Implementation Plan

**Goal:** Members → Return is the only way to record advance handed back.
**Architecture:** Delete the house total, split and automatic returns from the New house form. Preview what remains in the Return form.
**Tech Stack:** Vanilla JS, `node --test`.
**Spec:** docs/superpowers/specs/2026-12-25-simpler-advance-return-design.md

## Global Constraints
- No SQL change. Receipt, past returns, Replace member and rent cover stay as they are.
- New `data-on-*` functions go in `HANDLERS` in `js/core/events.js`.

## Review Focus
- One member's rent is blank: their typed advance is saved in full.
- Saving fails partway and is retried: same result, no return records.
- Leftover advance from the old house: shown in the box, kept if untouched or blank.
- Negative amount: refused before anything is written.
- Return opened and submitted without an amount: refused.

### Task 1: Both forms
**Files:** `js/manager/advance.js`, `js/core/events.js`, test `tests/unit/new-house.test.mjs`
**Interfaces:** `updateNewHouseNotes()`, `updateReturnLeft()` (both read the open form)
- [x] Write failing tests for each Review Focus line, the "more than rent" note and the remaining line
- [x] Rewrite `openNewHouse` / `saveNewHouse`; remove `touchNewHouseKeep`, `_newHouseFigures`, `updateNewHouseSurplus`
- [x] Empty amount and remaining line in `openReturnAdvance`
- [x] Run `node --test tests/unit/*.test.mjs` and `node scripts/check-handlers.mjs`; try it in the demo
