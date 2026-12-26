// New house and Return advance forms: only Return records advance handed back.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const src = readFileSync(new URL("../../js/manager/advance.js", import.meta.url), "utf8");

function setup(values, { a = 0, b = 0, failOn, joinedA = "2026-01-01", rent = [], since = null } = {}) {
  const els = {}, saved = {}, logs = [], toasts = [];
  const el = (id) => (els[id] ??= { value: values[id] ?? "", textContent: "", style: {}, dataset: {} });
  const members = [{ id: "A", name: "A", advance: a, joined: joinedA }, { id: "B", name: "B", advance: b, joined: "2026-01-01" }];
  const chain = { select: () => chain, eq: () => chain, maybeSingle: () => null };
  const c = vm.createContext({
    members, console, window: {}, MONTHS: [], document: { getElementById: el },
    round2: (n) => Math.round(n * 100) / 100, fmtTk: (n) => "৳" + n, auditTk: (n) => "৳" + n,
    auditName: (x) => x, _decodeName: (x) => x, escapeHtml: (x) => x, safeText: (x) => x, cleanText: (x) => x, ic: () => "",
    monthKey: (y, m) => `${y}-${String(m + 1).padStart(2, "0")}`, monthLabelFromKey: (k) => k,
    requireManager: () => true, isMonthLocked: async () => false, toast: (m) => toasts.push(m),
    runOnce: (k, x, fn) => fn(), rentEntryFor: (es, m) => (es || []).find((e) => e.member_id === m.id) || null,
    mustRead: async () => ({ entries: rent }), messId: () => 1, getClient: () => ({ from: () => chain }),
    dbSetAdvance: async (id, amt) => { if (failOn === id) { failOn = null; throw new Error("network"); } saved[id] = amt; members.find((m) => m.id === id).advance = amt; },
    dbRentSince: async () => since || [{ month_key: "2027-01", entries: rent }], memberActiveInMonth: () => true,
    thisMonth: () => ({ month: 11, year: 2026 }), _rentStatusOf: (e) => (e.paid >= e.rent && e.rent > 0 ? "paid" : e.paid > 0 ? "partial" : "unpaid"),
    coverExceedsRent: (e) => Number(e.advance_used || 0) > Number(e.rent || 0),
    dbUpsertRent: async (m, y, k, entries) => { rent.splice(0, rent.length, ...entries); },
    logAudit: async (...x) => { logs.push(x); }, dbGetMembers: async () => members, buildInitialsMap() {},
    openModal() {}, closeModal() {}, loadRentMonth() {}, loadRentHistory() {},
  });
  vm.runInContext(src, c);
  return { c, el, saved, logs, toasts, rent, returns: () => logs.filter((x) => x[4]?.kind === "advance_return") };
}

test("an advance is saved in full even when that member's rent is blank", async () => {
  const s = setup({ "nh-rent-A": "4000", "nh-adv-A": "4000", "nh-adv-B": "4000" });
  await s.c.saveNewHouse("2027-01");
  assert.deepEqual(s.saved, { A: 4000, B: 4000 });
  assert.deepEqual(s.rent.map((e) => [e.member_id, e.rent]), [["A", 4000], ["B", undefined]]);
  assert.deepEqual(s.rent.map((e) => e.house_advance), [4000, 4000]);
});

test("a retry after a failed save gives the same result and records no return", async () => {
  const s = setup({ "nh-rent-A": "4000", "nh-adv-A": "5000", "nh-rent-B": "4000", "nh-adv-B": "4000" }, { failOn: "B" });
  await s.c.saveNewHouse("2027-01");
  await s.c.saveNewHouse("2027-01");
  assert.deepEqual(s.saved, { A: 5000, B: 4000 });
  assert.equal(s.rent.length, 2);
  assert.equal(s.returns().length, 0);
});

test("an advance already recorded for this house is filled in, and a blank box changes nothing", async () => {
  const s = setup({}, { a: 1000, rent: [{ member_id: "A", rent: 4500, paid: 0, house_advance: 1000 }] });
  await s.c.openNewHouse("2027-01");
  const html = s.el("modal-content").innerHTML;
  assert.match(html, /id="nh-adv-A"[^>]*value="1000"/);
  assert.match(html, /id="nh-rent-A"[^>]*value="4500"/);
  assert.match(html, /id="nh-adv-B"[^>]*value=""/);
  await s.c.saveNewHouse("2027-01");
  assert.deepEqual(s.saved, {});
});

test("an unused old advance is locked in the form and refused on save", async () => {
  const s = setup({ "nh-adv-A": "4500" }, { a: 4750 });
  await s.c.openNewHouse("2027-01");
  assert.match(s.el("modal-content").innerHTML, /<input[^>]*id="nh-adv-A"[^>]*disabled/);
  assert.match(s.el("modal-content").innerHTML, /৳4750 is left from the old house/);
  await s.c.saveNewHouse("2027-01");
  assert.deepEqual(s.saved, {});
  assert.equal(s.rent.length, 0);
  assert.match(s.toasts[0], /old/);
});

test("a newcomer's advance from Add member is not an old one", async () => {
  const s = setup({ "nh-adv-A": "4500" }, { a: 4000, joinedA: "2027-01-01" });
  await s.c.saveNewHouse("2027-01");
  assert.deepEqual(s.saved, { A: 4500 });
});

test("a mark from an earlier house does not unlock a later move", () => {
  const s = setup({});
  assert.equal(s.c.isOldAdvance({ id: "A", advance: 4500, joined: "2027-01-01" }, "2028-03", []), true);
  assert.equal(s.c.isOldAdvance({ id: "A", advance: 0 }, "2028-03", []), false);
});

test("totals add up the boxes and leave out an unused old advance", async () => {
  const s = setup({ "nh-rent-A": "4500", "nh-rent-B": "4500", "nh-adv-B": "4500" }, { a: 4750 });
  await s.c.openNewHouse("2027-01");
  assert.equal(s.el("nh-total").textContent, "Total rent ৳9000 · Total new advance ৳4500");
});

test("changing a paid month's rent updates its status", async () => {
  const s = setup({ "nh-rent-A": "5000" }, { rent: [{ member_id: "A", rent: 4500, paid: 4500, status: "paid" }] });
  await s.c.saveNewHouse("2027-01");
  assert.equal(s.rent[0].status, "partial");
});

test("the button opens the first month of the new house", async () => {
  const month = (since) => setup({}, { since }).c._newHouseMonth();
  assert.equal(await month([]), "2027-01");
  assert.equal(await month([{ month_key: "2026-11", entries: [{ advance_used: 1 }] }]), "2026-12");
  assert.equal(await month([{ month_key: "2026-12", entries: [{ advance_used: 1, replaced_by: "x" }, { house_advance: 5 }] }]), "2026-12");
});

test("a negative amount is refused before anything is written", async () => {
  const s = setup({ "nh-adv-A": "4000", "nh-adv-B": "-5" });
  await s.c.saveNewHouse("2027-01");
  assert.deepEqual(s.saved, {});
  assert.equal(s.logs.length, 0);
  assert.equal(s.toasts.length, 1);
});

test("the note shows only when the advance is more than a typed rent", async () => {
  const s = setup({ "nh-rent-A": "4000", "nh-adv-A": "5000", "nh-adv-B": "5000" });
  await s.c.openNewHouse("2027-01");
  s.c.updateNewHouseNotes();
  assert.equal(s.el("nh-note-A").textContent, "৳1000 more than rent");
  assert.equal(s.el("nh-note-B").textContent, "");
});

test("Return starts empty, shows what remains, and refuses an empty amount", async () => {
  const s = setup({}, { a: 5000 });
  s.c.openReturnAdvance("A");
  assert.doesNotMatch(s.el("modal-content").innerHTML.match(/<input[^>]*id="ra-amt"[^>]*>/)[0], /value=/);
  s.el("ra-amt").dataset.saved = "5000";
  s.el("ra-amt").value = "1000";
  s.c.updateReturnLeft();
  assert.equal(s.el("ra-left").textContent, "৳4000 will remain");
  s.el("ra-amt").value = "6000";
  s.c.updateReturnLeft();
  assert.match(s.el("ra-left").textContent, /more than the ৳5000 saved/);
  s.el("ra-amt").value = "";
  await s.c.saveReturnAdvance("A");
  assert.deepEqual(s.saved, {});
});

test("undoing the old house's cover forgets the later new-house mark", async () => {
  const later = [{ month_key: "2027-01", entries: [{ member_id: "A", house_advance: 4500, rent: 4500 }, { member_id: "B", house_advance: 4500 }] }];
  const s = setup({}, { since: later });
  await s.c._clearHouseAdvance({ id: "A" }, "2026-12");
  assert.deepEqual(s.rent.map((e) => [e.member_id, e.house_advance]), [["A", undefined], ["B", 4500]]);
});

test("Move house opens the step that is still to do", async () => {
  const title = async (opts) => {
    const s = setup({}, opts);
    await s.c.openMoveHouse();
    return s.el("modal-content").innerHTML.match(/modal-title">([^<]*)/)[1];
  };
  const LAST = "Move house: last month here", NEW = "Move house: new rent and advance";
  const dec = (...entries) => ({ month_key: "2026-12", entries }), jan = (...entries) => ({ month_key: "2027-01", entries });
  const used = (id, reduced = true) => ({ member_id: id, rent: 4750, advance_used: 4750, ...(reduced && { advance_reduced: true }) });

  assert.equal(await title({ a: 5000, b: 5000, since: [] }), LAST, "not moved");
  assert.equal(await title({ since: [] }), NEW, "nobody has an advance");
  assert.equal(await title({ a: 250, since: [dec(used("A"), used("B"))] }), NEW, "moved, some left over");
  assert.equal(await title({ b: 5000, since: [dec(used("A"), { member_id: "B", rent: 4750, paid: 4750 })] }), NEW, "moved, B had already paid");
  assert.equal(await title({ b: 5000, since: [dec(used("A", false), used("B", false))] }), LAST, "stopped half way");
  assert.equal(await title({ a: 4500, b: 4500, since: [dec(used("A"), used("B")), jan({ member_id: "A", house_advance: 4500 }, { member_id: "B", house_advance: 4500 })] }), NEW, "new advances saved");
  assert.equal(await title({ a: 4500, b: 5000, since: [jan({ member_id: "A", house_advance: 4500 })] }), LAST, "only the newcomer is saved");
});

test("the form links back to the old advance only while there is one", async () => {
  const s = setup({}, { a: 5000 });
  await s.c.openNewHouse("2027-01");
  assert.match(s.el("modal-content").innerHTML, /openMoveLastMonth\('2026-12'\)/);
  const none = setup({});
  await none.c.openNewHouse("2027-01");
  assert.doesNotMatch(none.el("modal-content").innerHTML, /openMoveLastMonth/);
});
