// Bazar Entry: saving must never lose or move amounts that are already saved.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { loadHelpers } from "./load-helpers.mjs";

const src = readFileSync(new URL("../../js/manager/meals.js", import.meta.url), "utf8");
const T = "2026-12-26", Y = "2026-12-25";

function setup(db, { fail = false } = {}) {
  const els = {}, toasts = [], state = { fail };
  const el = (id) => (els[id] ??= { value: "", textContent: "", innerHTML: "" });
  const people = ["A", "B"].map((n) => ({ id: n, name: n }));
  const h = loadHelpers(); h.setMembers(people);
  const query = () => { let date; const q = { select: () => q, eq: (c, v) => { if (c === "date") date = v; return q; },
    maybeSingle: async () => (state.fail ? { error: new Error("offline") } : { data: db[date] ? { bazar: { ...db[date] } } : null }) }; return q; };
  const c = vm.createContext({
    console, window: {}, members: people, document: { getElementById: el }, today: () => T,
    membersOn: h.get("membersOn"), otherMembersEntries: h.get("otherMembersEntries"),
    avatarCol: () => ({}), avFace: () => "", escapeHtml: (x) => x, safeText: (x) => x, ic: () => "", fmtTk: (n) => "৳" + n, auditTk: (n) => "৳" + n, auditName: (x) => x,
    bazarScanButton: () => "", bazarScanNotice: () => "", round2: (n) => n, toast: (m) => toasts.push(m),
    getClient: () => ({ from: query }), messId: () => 1, mustRead: async (q) => { const r = await q; if (r.error) throw r.error; return r.data; },
    requireManager: () => true, isMonthLocked: async () => false, monthLabelFromKey: (k) => k,
    auditDiffs: () => [], logAudit: async () => {}, auditLine: () => "", historyRows: async () => [], summarizeMonths: () => [], buildMonthHistory: () => "",
    dbUpsertBazar: async (d, b) => { db[d] = { ...b }; },
  });
  vm.runInContext(String(h.get("hasNegativeAmount")), c);
  vm.runInContext(src, c);
  vm.runInContext("refreshBazarLists = async () => {};", c);
  const open = async () => { el("bazar-date").value = T; await c.renderBazar(el("page")); };
  const pick = async (d) => { el("bazar-date").value = d; await c.loadBazarDate(); };
  return { c, el, db, toasts, state, open, pick };
}
const plain = (o) => JSON.parse(JSON.stringify(o));

test("opening the page fills in today's saved amounts, so adding one keeps the rest", async () => {
  const s = setup({ [T]: { A: 500, B: 0 } });
  await s.open();
  assert.equal(Number(s.el("bz-A").value), 500);
  s.el("bz-B").value = "200";
  await s.c.saveBazar();
  assert.deepEqual(plain(s.db[T]), { A: 500, B: 200 });
});

test("an amount added by someone else while the page is open is kept", async () => {
  const s = setup({});
  await s.open();
  s.db[T] = { A: 300 };
  s.el("bz-B").value = "200";
  await s.c.saveBazar();
  assert.deepEqual(plain(s.db[T]), { A: 300, B: 200 });
});

test("one day's saved amounts are not carried to an empty day, but new typing is", async () => {
  const s = setup({ [T]: { A: 500, B: 0 } });
  await s.open();
  await s.pick(Y);
  assert.equal(s.el("bz-A").value, "");
  s.el("bz-B").value = "70";
  await s.pick("2026-12-24");
  assert.equal(s.el("bz-B").value, "70");
});

test("a day that could not be loaded is not saved over", async () => {
  const s = setup({ [T]: { A: 500, B: 0 } }, { fail: true });
  await s.open();
  s.state.fail = false;
  s.el("bz-B").value = "200";
  await s.c.saveBazar();
  assert.deepEqual(plain(s.db[T]), { A: 500, B: 0 });
});

test("Clear then Save still sets saved amounts to 0", async () => {
  const s = setup({ [T]: { A: 500, B: 0 } });
  await s.open();
  s.c.clearBazar();
  await s.c.saveBazar();
  assert.deepEqual(plain(s.db[T]), { A: 0, B: 0 });
});

test("a negative amount is refused and the saved bazar is left alone", async () => {
  const s = setup({ [T]: { A: 500, B: 0 } });
  await s.open();
  Object.assign(s.el("bz-B"), { value: "-100", focus() {} });
  await s.c.saveBazar();
  assert.deepEqual(plain(s.db[T]), { A: 500, B: 0 });
  assert.match(s.toasts.at(-1), /negative/);
});
