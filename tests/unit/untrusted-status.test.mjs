// Members write the status of their own rent / utility entry and the month_key of a new
// row. Both reach the manager's pages, so neither may ever become markup.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { loadHelpers } from "./load-helpers.mjs";

const read = (p) => readFileSync(new URL("../../" + p, import.meta.url), "utf8");
const EVIL = `"><i onmouseover="doManagerResetPassword('x')"></i>`;
const h = loadHelpers();

test("only the three known statuses come through", () => {
  const f = h.get("payStatus");
  assert.deepEqual(["paid", "partial", "unpaid", EVIL, undefined, null].map(f), ["paid", "partial", "unpaid", "unpaid", "unpaid", "unpaid"]);
});

test("a month label never carries text from the key", () => {
  const f = h.get("monthLabelFromKey");
  assert.equal(f("2026-12"), "December 2026");
  assert.equal(f(""), "January");
  assert.doesNotMatch(f(`<i onmouseover="x()">-12`), /[<>"]/);
});

const stubs = (els) => ({
  console, window: {}, document: { getElementById: (id) => (els[id] ??= { style: {}, innerHTML: "", value: "" }) },
  members: [{ id: "a", name: "A" }], ic: () => "", fmtTk: String, round2: Number, avatarCol: () => ({}), avFace: () => "",
  UTIL_PREPAID_KEYS: [], UTIL_POSTPAID_KEYS: [], membersSettling: () => [{ id: "a", name: "A" }],
  escapeHtml: h.get("escapeHtml"), safeText: h.get("safeText"), payStatus: h.get("payStatus"),
});

test("a planted status stays out of the Utility table", () => {
  const els = {}, c = vm.createContext(stubs(els));
  vm.runInContext(read("js/manager/bazar.js"), c);
  vm.runInContext("updateSummaryBar = () => {}; getPaymentKey = () => ({ key: '2026-12' });", c);
  c.buildUtilPaymentTable(0, { A: { paid: 0, status: EVIL } });
  assert.match(els["ut-payment-table"].innerHTML, /data-status="unpaid"/);
  assert.doesNotMatch(els["ut-payment-table"].innerHTML, /onmouseover/);
});

test("a planted status stays out of the Room Rent table", async () => {
  const els = {}, entry = { name: "A", rent: 0, paid: 0, status: EVIL };
  const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { entries: [entry] } }) };
  const c = vm.createContext({ ...stubs(els), getClient: () => ({ from: () => q }), messId: () => "m", monthKey: () => "2026-12",
    dbRentBefore: async () => [], memberActiveInMonth: () => true, rentEntryFor: () => entry, rentShown: () => 0, rentDueOf: () => 0,
    advanceCoverList: () => "", dbGetMembers: async () => [{ id: "a", name: "A" }], buildInitialsMap: () => {} });
  vm.runInContext(read("js/manager/utility.js"), c);
  vm.runInContext("updRentSum = () => {};", c);
  await c.loadRentMonth();
  assert.match(els["rent-rows"].innerHTML, /data-status="unpaid"/);
  assert.doesNotMatch(els["rent-rows"].innerHTML, /onmouseover/);
});

test("a manager can't reset their own password without the current one", async () => {
  const els = {}, writes = [], toasts = [];
  const c = vm.createContext({ ...stubs(els), currentUser: { memberId: "a", role: "manager" }, requireManager: () => true,
    toast: (m) => toasts.push(m), getClient: () => ({ from: (t) => writes.push(t) }) });
  vm.runInContext(read("js/manager/members.js"), c);
  els["mrp-new"] = els["mrp-confirm"] = { value: "Attacker#1" };
  await c.doManagerResetPassword("a");
  assert.equal(writes.length, 0);
  assert.equal(toasts.length, 1);
});
