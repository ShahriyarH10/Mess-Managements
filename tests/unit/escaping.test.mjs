// Names and notes with quotes, & or < must show as typed, survive an edit, and never
// become markup. members[] is already HTML-escaped; raw database rows are not.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import vm from "node:vm";
import { loadHelpers } from "./load-helpers.mjs";

const read = (p) => readFileSync(new URL("../../" + p, import.meta.url), "utf8");
const NAME = `O'Brien & "Sons" <b>`;

test("safeText escapes exactly once, whether or not the text was escaped before", () => {
  const h = loadHelpers(), safeText = h.get("safeText"), escapeHtml = h.get("escapeHtml");
  assert.equal(safeText(NAME), escapeHtml(NAME));
  assert.equal(safeText(escapeHtml(NAME)), escapeHtml(NAME));
  assert.equal(safeText(null), "");
});

test("member fields are never escaped a second time", () => {
  const bad = [];
  for (const dir of ["core", "manager", "member"]) for (const f of readdirSync(new URL(`../../js/${dir}/`, import.meta.url))) {
    read(`js/${dir}/${f}`).split("\n").forEach((line, i) => {
      if (/escapeHtml\((m|x|p|r\.m|x\.m|member)\??\.(name|username|room|phone)\b/.test(line)) bad.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
});

test("a utility payment note with quotes stays inside its box", () => {
  const h = loadHelpers(), els = {};
  const el = (id) => (els[id] ??= { style: {}, innerHTML: "" });
  const c = vm.createContext({ console, window: {}, document: { getElementById: el }, members: [], ic: () => "", fmtTk: String,
    round2: Number, avatarCol: () => ({}), avFace: () => "", UTIL_PREPAID_KEYS: [], UTIL_POSTPAID_KEYS: [],
    membersSettling: () => [{ id: "a", name: "A" }], escapeHtml: h.get("escapeHtml"), safeText: h.get("safeText"), payStatus: h.get("payStatus") });
  vm.runInContext(read("js/manager/bazar.js"), c);
  vm.runInContext("updateSummaryBar = () => {}; getPaymentKey = () => ({ key: '2026-12' });", c);
  c.buildUtilPaymentTable(0, { A: { paid: 0, notes: NAME } });
  assert.match(els["ut-payment-table"].innerHTML, /value="O&#39;Brien &amp; &quot;Sons&quot; &lt;b&gt;"\/>/);
});

test("negative amounts are refused, zero and blank are fine", () => {
  const h = loadHelpers(), els = { a: { value: "5" }, b: { value: "" }, c: { value: "0" }, d: { value: "-1", focus() { this.focused = true; } } }, toasts = [];
  const c = vm.createContext({ document: { getElementById: (id) => els[id] }, toast: (m) => toasts.push(m) });
  vm.runInContext(String(h.get("hasNegativeAmount")), c);
  assert.equal(c.hasNegativeAmount(["a", "b", "c", "missing"]), false);
  assert.equal(c.hasNegativeAmount(["a", "d"]), true);
  assert.ok(els.d.focused); assert.equal(toasts.length, 1);
});
