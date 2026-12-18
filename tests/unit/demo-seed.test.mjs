import test from "node:test";
import assert from "node:assert/strict";
import { loadHelpers } from "./load-helpers.mjs";

function seedAt(iso) {
  const h = loadHelpers(["js/demo/seed.js"], iso);
  h.get("MMDemo_seed = window.MMDemo.buildSeed()");
  return { h, db: h.get("MMDemo_seed") };
}
const byName = (db, map, sfx = "") => Object.fromEntries(Object.entries(map).map(([k, v]) => {
  const m = db.members.find(p => k.startsWith(p.id)); return [m.name + k.slice(m.id.length), v];
}));

for (const iso of ["2026-12-17T12:00:00", "2027-01-10T12:00:00", "2026-06-05T12:00:00", "2026-02-03T12:00:00"]) {
  test(`demo data on ${iso.slice(0, 10)}: whole recap year, older months settled`, () => {
    const { h, db } = seedAt(iso);
    const y = iso.slice(5, 7) === "01" ? +iso.slice(0, 4) - 1 : +iso.slice(0, 4);
    assert.ok(db.meals[0].date <= `${y}-01-01`);
    assert.equal(new Set(db.meals.map(r => r.date)).size, db.meals.length);

    h.setMembers(db.members);
    const meals = db.meals.map(r => ({ ...r, meals: byName(db, r.meals) }));
    const bazar = db.bazar.map(r => ({ ...r, bazar: byName(db, r.bazar) }));
    const util  = db.utility_payments.map(r => ({ ...r, payments: byName(db, r.payments) }));
    const calc = h.get("calcMemberSettlement"), prevKey = h.get("previousMonthFromKey");
    const rec = (t, k) => t.find(r => r.month_key === k) || null;
    for (const r of db.rent.slice(0, -2)) for (const m of db.members) {
      const p = prevKey(r.month_key).key;
      const net = calc(m, meals, bazar, r, rec(util, r.month_key), rec(util, p), r.month_key).netPayable;
      assert.equal(net + 0, 0, `${m.name} ${r.month_key}`);
    }
  });
}

test("demo members have a house advance equal to their rent", () => {
  const { db } = seedAt("2026-12-17T12:00:00");
  for (const m of db.members) assert.equal(m.advance, m.rent, m.name);
});
