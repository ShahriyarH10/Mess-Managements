import test from "node:test";
import assert from "node:assert/strict";
import { loadHelpers } from "./load-helpers.mjs";

const h = loadHelpers(["js/member/recap-data.js", "js/manager/mess-recap.js"]);
const build = h.get("buildMessRecap");
const A = { id: "1", name: "Rakib", joined: "2025-01-01" }, B = { id: "2", name: "Sami", joined: "2026-02-01" };
const GONE = { id: "3", name: "Nay", joined: "2025-01-01", left_at: "2026-01-20" }, OLD = { id: "4", name: "Old", left_at: "2025-06-01" };
const meal = (date, a, b = 0, c = 0) => ({ date, meals: { Rakib_day: a, Rakib_night: 0, Sami_day: b, Sami_night: 0, Nay_day: c, Nay_night: 0 } });
const NOW = new Date(2026, 11, 18, 12);
const run = (o = {}) => { h.setMembers([A, B], [GONE, OLD]); return build({ allMeals: [], allBazar: [], allRent: [], allUtil: [], year: 2026, now: NOW, ...o }); };
const data = {
  allMeals: [meal("2025-12-31", 5), meal("2026-01-01", 2, 0, 2), meal("2026-02-01", 1, 3), meal("2026-12-18", 1, 1), meal("2026-12-19", 9)],
  allBazar: [{ date: "2026-01-01", bazar: { Rakib: 400 } }, { date: "2026-02-01", bazar: { Rakib: 100, Sami: 100 } }, { date: "2026-12-18", bazar: { Rakib: 2 } }],
  allRent: [{ month_key: "2026-01", entries: [{ rent: 1000 }, { rent: 500 }] }],
  allUtil: [{ month_key: "2026-01", bills: { elec: 100, khala: 50, locked: true } }, { month_key: "2026-02", bills: {} }, { month_key: "2026-11", bills: {} }],
};

test("empty year gives no mess recap", () => assert.equal(run(), null));

test("mess totals: meals served, busiest day, people; other years and future days ignored", () => {
  const r = run(data);
  assert.equal(r.meals.total, 10);
  assert.equal(r.meals.days, 3);
  assert.equal(r.meals.busiest.date, "2026-01-01");
  assert.deepEqual({ ...r.people }, { count: 3, joined: 1, left: 1 });
});

test("mess costs and meal rate; the unfinished month is never lowest or highest", () => {
  const r = run(data);
  assert.deepEqual([r.cost.meals, r.cost.rent, r.cost.util, r.cost.total], [602, 1500, 150, 2252]);
  assert.equal(r.bazar.rate, 60.2); assert.equal(r.bazar.trips, 3);
  assert.deepEqual([r.bazar.low.key, r.bazar.high.key], ["2026-02", "2026-01"]);
});

test("steps: requests, dues, then open months for the full manager only", () => {
  const o = { ...data, dues: { count: 2, total: 1500.5 }, pending: 3 };
  assert.equal(run(o).steps.map(s => s.page).join(), "notifications,collect,month-lock");
  assert.match(run(o).steps[2].text, /^1 older month is/);
  const sub = run({ ...o, fullManager: false }).steps;
  assert.equal(sub.map(s => s.page).join(), "notifications,collect,rate-chart");
});

test("biggest bill and its highest month", () => {
  const r = run({ ...data, allUtil: [{ month_key: "2026-01", bills: { elec: 100, gas: 90 } }, { month_key: "2026-02", bills: { elec: 300, gas: 90 } }] });
  assert.equal(r.topBill.kind, "elec"); assert.equal(r.topBill.total, 400); assert.equal(r.topBill.peak.key, "2026-02");
});

test("next year's budget compares per member, so a growing mess isn't called pricier", () => {
  const N = { id: "5", name: "New", joined: "2026-07-01" };
  h.setMembers([A, N], []);
  const allRent = ["01", "02", "03", "07", "08", "09"].map((m, i) => ({ month_key: "2026-" + m, entries: i < 3 ? [{ rent: 1000 }] : [{ rent: 1000 }, { rent: 1000 }] }));
  const r = build({ allMeals: [], allBazar: [], allRent, allUtil: [], year: 2026, now: NOW });
  assert.equal(r.ahead.monthly, 2000); assert.equal(r.ahead.perMember, 1000); assert.equal(r.ahead.change, 0);
});
