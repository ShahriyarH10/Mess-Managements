// House advance: the advance a member paid covers their rent for their last month.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadHelpers } from "./load-helpers.mjs";

const h = loadHelpers();
const run = (e, a) => h.get("applyAdvance")(e, a);
const due = (e) => h.get("rentDueOf")(e);
const pick = (r) => [r.used, r.left, r.entry.status];

test("advance equal to rent covers the whole month", () => {
  const r = run({ rent: 4000, paid: 0 }, 4000);
  assert.deepEqual(Array.from(pick(r)), [4000, 0, "paid"]);
  assert.equal(due(r.entry), 0);
});

test("smaller advance leaves the difference to pay", () => {
  assert.equal(due(run({ rent: 4000, paid: 0 }, 3000).entry), 1000);
});

test("larger advance keeps the remainder", () => {
  const r = run({ rent: 4000, paid: 0 }, 5000);
  assert.deepEqual([r.used, r.left], [4000, 1000]);
});

test("part-paid rent: advance covers only what is unpaid", () => {
  const r = run({ rent: 4000, paid: 1500 }, 4000);
  assert.deepEqual([r.used, r.left], [2500, 1500]);
});

test("applying twice uses the advance once, and the input is not changed", () => {
  const e = { rent: 4000, paid: 0 };
  const once = run(e, 4000);
  const twice = run(once.entry, 4000);
  assert.deepEqual([twice.used, twice.left], [0, 4000]);
  assert.equal(e.advance_used, undefined);
});

test("undo gives the advance back and reopens the rent", () => {
  const u = h.get("undoAdvance")(run({ rent: 4000, paid: 0 }, 4000).entry);
  assert.equal(u.restored, 4000);
  assert.equal(u.entry.status, "unpaid");
  assert.equal(due(u.entry), 4000);
});

test("settlement charges rent net of the advance, and carries none forward", () => {
  const m = { id: "a", name: "A", joined: "2026-01-01" };
  h.setMembers([m]);
  const rec = { month_key: "2026-12", entries: [{ member_id: "a", name: "A", rent: 4000, paid: 0, advance_used: 4000 }] };
  const p = h.get("calcMemberSettlement")(m, [], [], rec, null, null, "2026-12");
  assert.deepEqual([p.roomRent, p.advanceUsed, p.netPayable], [0, 4000, 0]);
  assert.equal(h.get("calcPrevDueForMember")(m, [], [], [rec], [], "2027-01"), 0);
});

test("a planned last day keeps the member until that day", () => {
  const left = h.get("hasLeft"), t = "2026-12-18";
  assert.equal(left({ left_at: null }, t), false);
  assert.equal(left({ left_at: "2026-12-17" }, t), true);
  assert.equal(left({ left_at: "2026-12-18" }, t), true);
  assert.equal(left({ left_at: "2026-12-19" }, t), false);
  const m = { joined: "2026-01-01", left_at: "2026-12-31" };
  assert.equal(h.get("memberActiveInMonth")(m, "2026-12"), true);
  assert.equal(h.get("memberActiveInMonth")(m, "2027-01"), false);
});

test("saving the rent sheet keeps what the advance covered", () => {
  const merged = h.get("mergeRentRow")(
    { member_id: "a", rent: 4000, advance_used: 4000, replaced_by: "d", replacement_advance: 4000 },
    { member_id: "a", rent: 4200, paid: 0, status: "unpaid", notes: "" });
  assert.deepEqual([merged.rent, merged.advance_used, merged.replaced_by, merged.replacement_advance], [4200, 4000, "d", 4000]);
  assert.equal(h.get("mergeRentRow")(undefined, { rent: 1 }).advance_used, undefined);
});

const flows = loadHelpers(["js/manager/advance.js"]);
const J = (o) => JSON.parse(JSON.stringify(o));

test("replacement: dates, amounts, and an equal advance", () => {
  const plan = flows.get("planReplacement");
  const leaver = { id: "c", advance: 4000 };
  assert.deepEqual(J(plan({ leaver, lastMonth: "2026-12", rent: 4000, paid: 0, advance: 4000 })),
    { joined: "2027-01-01", leftAt: "2026-12-31", used: 4000, leaverPays: 0, houseReceives: 4000 });
  assert.equal(plan({ leaver, lastMonth: "2027-02", rent: 4000, paid: 0, advance: 4000 }).leftAt, "2027-02-28");
  assert.throws(() => plan({ leaver, lastMonth: "2026-12", rent: 4000, paid: 0, advance: 3000 }), /same as/);
});

test("replacement retried after the rent sheet was saved gives the same numbers", () => {
  const entry = flows.get("applyAdvance")({ rent: 4000, paid: 0 }, 4000).entry;
  const c = flows.get("coverRow")({ id: "c", advance: 0 }, entry);
  assert.deepEqual([c.used, c.left, c.before], [4000, 0, 4000]);
});

test("moving house: each advance covers that member's rent", () => {
  const members = [{ id: "a", advance: 4000 }, { id: "b", advance: 3000 }, { id: "c", advance: 0 }];
  const entries = members.map(m => ({ member_id: m.id, rent: 4000, paid: 0 }));
  assert.deepEqual(Array.from(flows.get("planMove")(members, entries), r => r.pays), [0, 1000, 4000]);
});

test("typing a paid amount on Room Rent does not throw", () => {
  const page = loadHelpers(["js/core/icons.js", "js/manager/utility.js"]);
  assert.doesNotThrow(() => page.get("updRentAutoStatus")("a"));
});

test("undo restores the advance only if nothing changed it since", () => {
  const can = flows.get("canUndoCover");
  const e = { advance_used: 4000, advance_before: 4000 };
  assert.equal(can({ advance: 0 }, e), true);
  assert.equal(can({ advance: 4000 }, e), false);   // a new house's advance, same amount
  assert.equal(can({ advance: 6000 }, e), false);
  assert.equal(can({ advance: 4000 }, { ...e, advance_restoring: true }), true); // retry of a half-done undo
});

test("rent cannot be saved below what the advance already covered", () => {
  const over = h.get("coverExceedsRent");
  assert.equal(over({ rent: 3500, advance_used: 4000 }), true);
  assert.equal(over({ rent: 4000, advance_used: 4000 }), false);
  assert.equal(over({ rent: 0 }), false);
});

test("the migration carries the planned-last-day sign-in rules", () => {
  const sql = readFileSync(new URL("../../supabase/member-advance.sql", import.meta.url), "utf8");
  for (const part of ["function mm_bump_session", "function mm_session_ok", "Asia/Dhaka", "revoked_sessions"]) assert.ok(sql.includes(part), part);
});

test("Room Rent shows a saved 0, not the member's old default rent", () => {
  const shown = h.get("rentShown");
  assert.equal(shown({ rent: 0 }, { rent: 4500 }), 0);
  assert.equal(shown({ rent: 3000 }, { rent: 4500 }), 3000);
  assert.equal(shown(undefined, { rent: 4500 }), 4500);   // nothing saved for the month yet
  assert.equal(shown(undefined, {}), 0);
});

test("a month with nothing saved starts from the last saved rent", () => {
  const shown = h.get("rentShown"), m = { id: "a", name: "A", rent: 4500 };
  const month = (rent) => ({ entries: [{ member_id: "a", ...(rent === undefined ? {} : { rent }) }] });
  assert.equal(shown(undefined, m, [month(3000), month(2000)]), 3000);   // newest first
  assert.equal(shown(undefined, m, [month(0), month(2000)]), 0);         // a saved 0 carries too
  assert.equal(shown(undefined, m, [month(undefined), month(2000)]), 2000);
  assert.equal(shown({ paid: 500 }, m, [month(3000)]), 3000);            // payment before rent was saved
  assert.equal(shown({ rent: 0 }, m, [month(3000)]), 0);
});

test("placeholder rent entries do not count as a saved rent", () => {
  const [e] = h.get("withRentEntries")([], [{ id: "a", name: "A" }]);
  assert.equal("rent" in e, false);
});

test("moving house again never takes the new house's advance, even when it is the same amount", () => {
  const m = { id: "a", advance: 4500 }, plan = flows.get("planMove");
  const done = { member_id: "a", rent: 4500, paid: 0, advance_used: 4500, advance_before: 4500 };
  const lowers = (r) => r.used > 0 && r.member.advance === r.before;   // what _reduceAdvance checks
  assert.equal(lowers(plan([m], [done], [])[0]), true);                // half-done move still finishes
  assert.equal(lowers(plan([m], [{ ...done, advance_reduced: true }], [])[0]), false);
  const later = [{ month_key: "2027-01", entries: [{ member_id: "a", house_advance: 4500 }] }];
  assert.equal(lowers(plan([m], [done], later)[0]), false);
  assert.equal(plan([m], [{ member_id: "a", rent: 4500, paid: 0 }], later)[0].used, 0);
});

test("saving Room Rent keeps the move marks, and undo clears the reduced mark", () => {
  const r = h.get("mergeRentRow")({ house_advance: 4500, advance_reduced: true }, { rent: 4500 });
  assert.deepEqual([r.house_advance, r.advance_reduced], [4500, true]);
  assert.equal(h.get("undoAdvance")({ rent: 1, advance_used: 1, advance_reduced: true }).entry.advance_reduced, undefined);
});
