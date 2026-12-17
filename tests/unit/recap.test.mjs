import test from "node:test";
import assert from "node:assert/strict";
import { loadHelpers } from "./load-helpers.mjs";

const h = loadHelpers(["js/member/recap-data.js"]);
const build = h.get("buildYearRecap"), yearFor = h.get("recapYearFor");
const plain = (o) => JSON.parse(JSON.stringify(o));
const A = { id: "1", name: "Rakib", joined: "2025-01-01" }, B = { id: "2", name: "Sami", joined: "2025-01-01" };
const meal = (date, a, b = [1, 1]) => ({ date, meals: { Rakib_day: a[0], Rakib_night: a[1], Sami_day: b[0], Sami_night: b[1] } });
const bz = (date, a, b = 0) => ({ date, bazar: { Rakib: a, Sami: b } });
const NOW = new Date(2026, 11, 17, 12);
const run = (o = {}) => { h.setMembers(o.members || [A, B], o.former || []); return build({ member: A, allMeals: [], allBazar: [], allRent: [], allUtil: [], year: 2026, now: NOW, net: 0, ...o }); };

test("recap window: December so far, January final, otherwise closed", () => {
  assert.deepEqual(plain(yearFor(new Date(2026, 11, 1))), { year: 2026, final: false });
  assert.deepEqual(plain(yearFor(new Date(2026, 11, 31, 23, 59))), { year: 2026, final: false });
  assert.deepEqual(plain(yearFor(new Date(2027, 0, 1))), { year: 2026, final: true });
  assert.equal(yearFor(new Date(2027, 1, 1)), null);
  assert.equal(yearFor(new Date(2026, 10, 30)), null);
});

test("no data for the year gives no recap", () => {
  assert.equal(run(), null);
  assert.equal(run({ allMeals: [meal("2025-12-31", [1, 1])] }), null);
});

test("meals: total, split, streak across a month end, future rows ignored", () => {
  const r = run({ allMeals: [meal("2026-01-30", [1, 1]), meal("2026-01-31", [0, 1]), meal("2026-02-01", [1, 0]),
    meal("2026-02-02", [0, 0]), meal("2026-02-03", [1, 1]), meal("2026-12-18", [1, 1])] });
  assert.equal(r.meals.total, 6);
  assert.equal(r.meals.day, 3); assert.equal(r.meals.night, 3);
  assert.equal(r.meals.days, 4);
  assert.deepEqual(plain(r.meals.streak), { days: 3, from: "2026-01-30", to: "2026-02-01" });
  assert.equal(r.meals.byDate["2026-12-18"], undefined);
});

test("legacy meal rows without a day/night split still count", () => {
  const r = run({ allMeals: [{ date: "2026-03-01", meals: { Rakib: 2, Sami: 1 } }] });
  assert.equal(r.meals.total, 2); assert.equal(r.meals.hasSplit, false);
});

test("bazar: total, trips, biggest day and share of the mess", () => {
  const r = run({ allBazar: [bz("2026-01-05", 300, 100), bz("2026-01-09", 500), bz("2026-02-02", 0, 700)] });
  assert.equal(r.bazar.total, 800); assert.equal(r.bazar.trips, 2);
  assert.deepEqual(plain(r.bazar.biggest), { date: "2026-01-09", amount: 500 });
  assert.equal(r.bazar.share, 50);
});

test("costs: each month's own meals, rent and utilities; unfinished month is not compared", () => {
  const month = (k) => ({ month_key: k, entries: [{ member_id: "1", rent: 1000, paid: 0 }] });
  const util = (k, elec) => ({ month_key: k, bills: { elec, khala: 200 }, payments: {} });
  const r = run({
    allMeals: [meal("2026-01-01", [1, 1]), meal("2026-02-01", [1, 1]), meal("2026-12-01", [1, 1])],
    allBazar: [bz("2026-01-01", 400), bz("2026-02-01", 800), bz("2026-12-01", 8)],
    allRent: ["2026-01", "2026-02", "2026-12"].map(month),
    allUtil: [util("2026-01", 100), util("2026-02", 100), util("2026-12", 0)],
  });
  assert.equal(r.cost.meals, 604);
  assert.equal(r.cost.rent, 3000);
  assert.equal(r.cost.util, 400);
  assert.equal(r.cost.total, 4004);
  assert.deepEqual([r.cost.cheapest.key, r.cost.priciest.key], ["2026-01", "2026-02"]);
});

test("mid-year joiner: earlier months and the partial first month are left out", () => {
  const C = { ...A, joined: "2026-02-10" };
  const rent = ["2026-01", "2026-02", "2026-03", "2026-04"].map((k, i) => ({ month_key: k, entries: [{ member_id: "1", rent: 1000 + i }] }));
  const r = run({ member: C, members: [C, B], allRent: rent });
  assert.equal(r.cost.rent, 3006);
  assert.equal(r.cost.cheapest.key, "2026-03"); assert.equal(r.cost.priciest.key, "2026-04");
});

test("title follows the data, and thin data gets none", () => {
  const days = Array.from({ length: 10 }, (_, i) => `2026-05-${String(i + 1).padStart(2, "0")}`);
  assert.equal(run({ allMeals: days.map(d => meal(d, [0, 1])) }).title.name, "Night Owl");
  assert.equal(run({ allMeals: days.map(d => meal(d, [1, 0])) }).title.name, "Daylight Diner");
  assert.equal(run({ allMeals: days.map(d => meal(d, [1, 1])), allBazar: days.map(d => bz(d, 300)) }).title.name, "Bazar Boss");
  assert.equal(run({ allMeals: days.slice(0, 3).map(d => meal(d, [0, 1])) }).title, null);
});

test("next steps: due first, old bazar second, never more than three, each with a page", () => {
  const base = { allMeals: [meal("2026-10-01", [1, 1])], allBazar: [bz("2026-11-01", 100, 100), bz("2026-12-10", 0, 100)] };
  const s = run({ ...base, net: 1200 }).steps;
  assert.deepEqual(plain(s.slice(0, 2).map(x => x.page)), ["give-payment", "my-bazar"]);
  assert.ok(s.length <= 3 && s.every(x => x.page && x.cta && x.text));
  assert.ok(!run({ ...base, net: -50 }).steps.some(x => x.page === "give-payment"));
});

const dayList = (from, n) => Array.from({ length: n }, (_, i) => new Date(Date.parse(from) + i * 864e5).toISOString().slice(0, 10));
test("rhythm: weekdays are named correctly, time away and pace against the mess", () => {
  // Fridays 3 meals, other days 1; away for the last 4 recorded days
  const days = dayList("2026-03-01", 42);
  const r = run({ allMeals: days.map((d, i) => meal(d, i >= 38 ? [0, 0] : new Date(d + "T00:00Z").getUTCDay() === 5 ? [1, 2] : [1, 0], [1, 1])) });
  assert.equal(r.rhythm.week.most, 5);
  assert.equal(r.rhythm.away, 4);
  assert.ok(r.rhythm.vsMess < 0);
  assert.equal(run({ allMeals: days.slice(0, 20).map(d => meal(d, [1, 1])) }).rhythm.week, null);
});

test("next year's budget: last three full months only, unfinished month left out", () => {
  const rent = (a) => a.map(([k, v]) => ({ month_key: k, entries: [{ member_id: "1", rent: v }] }));
  const r = run({ allRent: rent([["2026-08", 9000], ["2026-09", 1000], ["2026-10", 2000], ["2026-11", 3000], ["2026-12", 50]]) });
  assert.deepEqual(plain(r.ahead), { monthly: 2000, yearly: 24000, from: "2026-09", to: "2026-11", change: null });
  assert.equal(run({ allRent: rent([["2026-11", 3000], ["2026-12", 50]]) }).ahead, null);
});
