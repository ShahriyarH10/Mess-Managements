// New house and Return advance forms: only Return records advance handed back.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const src = readFileSync(new URL("../../js/manager/advance.js", import.meta.url), "utf8");

function setup(values, { a = 0, b = 0, failOn } = {}) {
  const els = {}, saved = {}, logs = [], toasts = [], rent = [];
  const el = (id) => (els[id] ??= { value: values[id] ?? "", textContent: "", style: {}, dataset: {} });
  const members = [{ id: "A", name: "A", advance: a }, { id: "B", name: "B", advance: b }];
  const chain = { select: () => chain, eq: () => chain, maybeSingle: () => null };
  const c = vm.createContext({
    members, console, window: {}, MONTHS: [], document: { getElementById: el },
    round2: (n) => Math.round(n * 100) / 100, fmtTk: (n) => "৳" + n, auditTk: (n) => "৳" + n,
    auditName: (x) => x, _decodeName: (x) => x, escapeHtml: (x) => x, cleanText: (x) => x, ic: () => "",
    monthKey: (y, m) => `${y}-${String(m + 1).padStart(2, "0")}`, monthLabelFromKey: (k) => k,
    requireManager: () => true, isMonthLocked: async () => false, toast: (m) => toasts.push(m),
    runOnce: (k, x, fn) => fn(), rentEntryFor: (es, m) => (es || []).find((e) => e.member_id === m.id) || null,
    mustRead: async () => ({ entries: rent }), messId: () => 1, getClient: () => ({ from: () => chain }),
    dbSetAdvance: async (id, amt) => { if (failOn === id) { failOn = null; throw new Error("network"); } saved[id] = amt; },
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
  assert.deepEqual(s.rent.map((e) => [e.member_id, e.rent]), [["A", 4000]]);
});

test("a retry after a failed save gives the same result and records no return", async () => {
  const s = setup({ "nh-rent-A": "4000", "nh-adv-A": "5000", "nh-rent-B": "4000", "nh-adv-B": "4000" }, { failOn: "B" });
  await s.c.saveNewHouse("2027-01");
  await s.c.saveNewHouse("2027-01");
  assert.deepEqual(s.saved, { A: 5000, B: 4000 });
  assert.equal(s.rent.length, 2);
  assert.equal(s.returns().length, 0);
});

test("the advance box starts with the saved amount, and a blank box changes nothing", async () => {
  const s = setup({ "nh-rent-A": "4000" }, { a: 1000 });
  s.c.openNewHouse("2026-12");
  assert.match(s.el("modal-content").innerHTML, /id="nh-adv-A"[^>]*value="1000"/);
  assert.match(s.el("modal-content").innerHTML, /id="nh-adv-B"[^>]*value=""/);
  await s.c.saveNewHouse("2027-01");
  assert.deepEqual(s.saved, {});
});

test("a negative amount is refused before anything is written", async () => {
  const s = setup({ "nh-adv-A": "4000", "nh-adv-B": "-5" });
  await s.c.saveNewHouse("2027-01");
  assert.deepEqual(s.saved, {});
  assert.equal(s.logs.length, 0);
  assert.equal(s.toasts.length, 1);
});

test("the note shows only when the advance is more than a typed rent", () => {
  const s = setup({ "nh-rent-A": "4000", "nh-adv-A": "5000", "nh-adv-B": "5000" });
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
