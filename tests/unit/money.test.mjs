// Run: node --test tests/unit
import test from "node:test";
import assert from "node:assert/strict";
import { loadHelpers } from "./load-helpers.mjs";

const h = loadHelpers();
const fn = (n) => h.get(n);
const plain = (o) => JSON.parse(JSON.stringify(o));   // vm objects → this realm, for deepEqual

test("round2 rounds half-cents correctly (float edge cases)", () => {
  const round2 = fn("round2");
  assert.equal(round2(1.005), 1.01);
  assert.equal(round2(2.675), 2.68);
  assert.equal(round2(0.1 + 0.2), 0.3);
  assert.equal(round2(null), 0);
  assert.equal(round2(-3.333), -3.33);
});

test("month navigation wraps across years", () => {
  assert.deepEqual(plain(fn("previousMonthFromKey")("2026-01")), { month: 11, year: 2025, key: "2025-12" });
  assert.deepEqual(plain(fn("nextMonth")(11, 2026)), { month: 0, year: 2027, key: "2027-01" });
});

test("meal totals: split and legacy formats", () => {
  assert.equal(fn("mealRowTotal")({ A_day: 1, A_night: 1, B_day: 0.5 }), 2.5);
  assert.equal(fn("mealRowTotal")({ A: 2, B: 1 }), 3);
  assert.equal(fn("mealTotalFromObj")({ A_day: 1, A_night: 0.5 }, "A"), 1.5);
});

test("memberActiveInMonth respects joined / left dates", () => {
  const active = fn("memberActiveInMonth");
  assert.equal(active({ joined: "2026-03-15" }, "2026-02"), false);
  assert.equal(active({ joined: "2026-03-15" }, "2026-03"), true);
  assert.equal(active({ left_at: "2026-03-10" }, "2026-04"), false);
  assert.equal(active({ left_at: "2026-03-10" }, "2026-03"), true);
});

test("calcSettlementTotals computes meal rate and per-member shares", () => {
  h.setMembers([{ id: "1", name: "Rakib" }, { id: "2", name: "Sami" }]);
  const meals = [
    { date: "2026-05-01", meals: { Rakib_day: 1, Rakib_night: 1, Sami_day: 1, Sami_night: 1 } },
    { date: "2026-05-02", meals: { Rakib_day: 1, Rakib_night: 1 } },
    { date: "2026-06-01", meals: { Rakib_day: 9 } },               // other month: ignored
  ];
  const bazar = [{ date: "2026-05-01", bazar: { Rakib: 600 } }];
  const t = fn("calcSettlementTotals")(meals, bazar, "2026-05");
  assert.equal(t.totalMeals, 6);
  assert.equal(t.totalBazar, 600);
  assert.equal(t.mealRate, 100);
  assert.equal(t.memberMeals.Rakib, 4);
  assert.equal(t.memberMeals.Sami, 2);
});

test("calcMemberSettlement: net payable = costs − bazar − payments", () => {
  h.setMembers([{ id: "1", name: "Rakib" }, { id: "2", name: "Sami" }]);
  const meals = [{ date: "2026-05-01", meals: { Rakib: 2, Sami: 2 } }];
  const bazar = [{ date: "2026-05-01", bazar: { Rakib: 400 } }];   // rate = 100
  const rent  = { entries: [{ member_id: "2", name: "Sami", rent: 3000, paid: 1000 }] };
  const util  = { bills: { elec: 1000, gas: 0, wifi: 0 }, payments: { Sami: { paid: 200 } } };
  const prevU = { bills: { khala: 600, other: 0 } };
  const s = fn("calcMemberSettlement")({ id: "2", name: "Sami" }, meals, bazar, rent, util, prevU, "2026-06");
  assert.equal(s.mealCost, 200);
  assert.equal(s.prepaidUtility, 500);
  assert.equal(s.postpaidUtility, 300);
  assert.equal(s.totalPay, 200 + 3000 + 500 + 300);
  assert.equal(s.netPayable, 4000 - 0 - 200 - 1000);
  // Rakib bought all the bazar: owes 200 for meals but paid 400 → credit of 200 (+ util shares)
  const r = fn("calcMemberSettlement")({ id: "1", name: "Rakib" }, meals, bazar, { entries: [] }, util, prevU, "2026-06");
  assert.equal(r.mealBalance, -200);
  assert.equal(r.netPayable, 200 + 500 + 300 - 400);
});

test("utility is shared only among members present that month", () => {
  h.setMembers([{ id: "1", name: "A" }, { id: "2", name: "B", joined: "2026-06-10" }]);
  const util  = { bills: { elec: 900 } };
  const prevU = { bills: { khala: 600 } };
  const b = fn("calcMemberSettlement")({ id: "2", name: "B", joined: "2026-06-10" }, [], [], null, util, prevU, "2026-06");
  assert.equal(b.prepaidUtility, 450);   // June: A + B
  assert.equal(b.postpaidUtility, 0);    // May: B wasn't here
  const a = fn("calcMemberSettlement")({ id: "1", name: "A" }, [], [], null, util, prevU, "2026-06");
  assert.equal(a.postpaidUtility, 600);  // May: A alone
});

test("computeSplit3 fills prevDue → rent → util → meal, excess is change", () => {
  const split = (...a) => plain(fn("computeSplit3")(...a));
  assert.deepEqual(split(500, 100, 200, 300, 50), { allocMeal: 0, allocUtil: 150, allocRent: 300, allocPrevDue: 50, change: 0 });
  assert.deepEqual(split(1000, 100, 200, 300, 0), { allocMeal: 100, allocUtil: 200, allocRent: 300, allocPrevDue: 0, change: 400 });
  assert.deepEqual(split(100, -50, 0, 0), { allocMeal: 0, allocUtil: 0, allocRent: 0, allocPrevDue: 0, change: 100 });
  assert.deepEqual(split(0, 10, 10, 10), { allocMeal: 0, allocUtil: 0, allocRent: 0, allocPrevDue: 0, change: 0 });
});

test("calcPrevDueForMember carries unpaid debt across months", () => {
  h.setMembers([{ id: "1", name: "A" }]);
  const allRent = [
    { month_key: "2026-04", entries: [{ member_id: "1", name: "A", rent: 1000, paid: 0 }] },
    { month_key: "2026-05", entries: [{ member_id: "1", name: "A", rent: 1000, paid: 0 }] },
  ];
  const allUtil = [{ month_key: "2026-06", payments: { A: { prev_due_paid: 300 } } }];
  assert.equal(fn("calcPrevDueForMember")({ id: "1", name: "A" }, [], [], allRent, allUtil, "2026-06"), 1700);
});
