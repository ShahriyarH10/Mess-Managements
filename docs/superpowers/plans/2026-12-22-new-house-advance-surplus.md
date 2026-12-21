# New house: return the extra advance — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In Move house → New house, split "paid by member" from "landlord keeps", store only the kept amount as advance, and record any surplus as a returned advance with a receipt.

**Architecture:** Extend `openNewHouse` / `saveNewHouse` in `js/manager/advance.js`. Reuse the existing `advance_return` audit entry (`logAudit` details), `showAdvanceReceipt` and `loadAdvanceReturns`. No SQL, no new handlers except one live-update handler.

**Tech Stack:** Vanilla JS classic globals, `data-on-*` handlers (`js/core/events.js`), Supabase via `dbSetAdvance` / `logAudit`.

**Spec:** `docs/superpowers/specs/2026-12-22-new-house-advance-surplus-design.md`

## Global Constraints

- Strict CSP: no inline scripts or `onclick=`; use `data-on-click` / `data-on-input`; register new handler names in `HANDLERS` in `js/core/events.js`; `node scripts/check-handlers.mjs` must report 0 missing.
- No emoji; icons via `ic(name)`; theme via CSS variables.
- Escape user strings with `escapeHtml` before `innerHTML`.
- No SQL migration. Manager-only code stays in `js/manager/`.

## Review Focus

- Paid box blank, keeps filled (or the reverse): nothing is saved for that member and no error is thrown.
- Keeps greater than paid: Save is refused with a toast; nothing is written for anyone.
- Paid equals keeps (surplus 0): behaves exactly as today, no audit entry, no receipt.
- Decimals (e.g. paid 10000.5, keeps 9000.25): surplus is `round2`'d, never 1000.2500000001.
- Save clicked twice or retried after a partial failure: the audit entry is written only when the stored advance actually changes, so a surplus is never logged twice.

---

### Task 1: New house form and surplus recording

**Files:**
- Modify: `js/manager/advance.js` (`openNewHouse`, `saveNewHouse`, new `updateNewHouseSurplus`)
- Modify: `js/core/events.js` (register `updateNewHouseSurplus`)

**Interfaces:**
- Consumes: `dbSetAdvance(id, amount)`, `logAudit(action, entity, entityId, summary, details)`, `showAdvanceReceipt(d)`, `loadAdvanceReturns()`, `round2`, `fmtTk`, `_val(id)`, `_decodeName`.
- Produces: `updateNewHouseSurplus(memberId: string): void` (handler); `saveNewHouse(key)` unchanged signature.

- [ ] **Step 1: Form.** In `openNewHouse`, replace the single "Advance" input (`nh-adv-<id>`) with `nh-paid-<id>` ("Paid by member") and `nh-keep-<id>` ("Landlord keeps"), plus an empty `<div id="nh-sur-<id>">` under the row. Both new inputs get `data-on-input="updateNewHouseSurplus('<id>')"`; the rent input too, so Landlord keeps follows the rent until it has been edited by hand (track with `data-touched="1"` on the keeps input set by its own handler call).
- [ ] **Step 2: Live line.** Implement `updateNewHouseSurplus(memberId)`: read rent/paid/keeps; if keeps untouched, set it to rent when rent is a number; write into `nh-sur-<id>` either `Extra ${fmtTk(surplus)} to hand back` (paid > keeps), `Landlord keeps more than the member paid` (keeps > paid, class for error colour), or empty. Register the name in `HANDLERS` in `js/core/events.js`.
- [ ] **Step 3: Validate before writing.** At the top of `saveNewHouse`, after the lock check, loop members: if both boxes are numbers and `keep > paid`, `toast("<name>: landlord keeps more than the member paid", "error")` and return before any write.
- [ ] **Step 4: Save.** In the member loop, when paid and keeps are both numbers ≥ 0: `const before = round2(paid), keeps = round2(keep), surplus = round2(before - keeps)`; `await dbSetAdvance(m.id, keeps)`; if `surplus > 0` and `round2(Number(m.advance || 0)) !== keeps` (retry guard), `await logAudit("update", "member", m.name, <summary like saveReturnAdvance>, { kind: "advance_return", name: _decodeName(m.name), amt: surplus, before, after: keeps, note: "New house surplus", at: new Date().toISOString() })` and push the same object (with `at` as a `Date`) onto a local `returned` list. If only one of the two boxes is filled, skip that member's advance.
- [ ] **Step 5: Receipt hand-off.** After `_saveEntries` and `_reloadMembers`: `closeModal()`; if `returned.length === 1` call `showAdvanceReceipt(returned[0])`; if more, call `loadAdvanceReturns()` and `toast(\`${returned.length} advance surplus returns recorded. Open each under Members → Advance returns\`, "success")`; else keep the existing `toast("Saved", "success")`.
- [ ] **Step 6: Verify.** Run `node --check js/manager/advance.js && node scripts/check-handlers.mjs` → no syntax error, `0 missing`. Then in the sandbox (`#/demo`, `demo_manager` / `Demo@1234`): Room Rent → Move house → New house, check each Review Focus line (blank, keeps > paid, equal, decimals, double save) and that a surplus of 1000 shows the live line, stores only the kept advance on the member, opens a receipt, and appears under Members → Advance returns. Open `/tests/smoke.html` in a normal browser and confirm no new FAIL.

---

## Self-review

- Spec coverage: three boxes and the live line (steps 1–2), keeps-only storage and audit entry (4), receipt/list hand-off (5), blank-paid and zero-surplus unchanged (4), no SQL (constraints).
- Types: `advance_return` details shape matches `saveReturnAdvance`, so `loadAdvanceReturns` / `openAdvanceReceipt` need no change.
- Proportion: one task, since all edits sit in one file and share one verification pass.
