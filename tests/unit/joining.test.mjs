// A member with a future joining date stays out of the days and months before it.
import test from "node:test";
import assert from "node:assert/strict";
import { loadHelpers } from "./load-helpers.mjs";

const h = loadHelpers();
const old = { id: "a", name: "A", joined: "2026-01-01" }, noDate = { id: "b", name: "B" };
const next = { id: "n", name: "New", joined: "2027-01-01" }, leaving = { id: "l", name: "L", joined: "2026-01-01", left_at: "2026-12-31" };
h.setMembers([old, noDate, next, leaving]);
const ids = (list) => Array.from(list, (m) => m.id).join("");

test("a day lists only who lives there that day", () => {
  assert.equal(ids(h.get("membersOn")("2026-12-31")), "abl");
  assert.equal(ids(h.get("membersOn")("2027-01-01")), "abn");
});

test("meals already saved before joining stay visible so they can be cleared", () => {
  const on = h.get("membersOn");
  assert.equal(ids(on("2026-12-26", { New_day: 1, New_night: 0, New: 1 })), "abnl");
  assert.equal(ids(on("2026-12-26", { New_day: 0, New_night: 0, New: 0 })), "abl");
});

test("a month lists who lived there, plus anyone with an amount in it", () => {
  const f = h.get("membersFor");
  assert.equal(ids(f("2026-12")), "abl");
  assert.equal(ids(f("2027-01")), "abn");
  assert.equal(ids(f("2026-12", { New: 200 })), "abnl");
});

test("a settlement also lists who lived there the month before", () => {
  const f = h.get("membersSettling");
  assert.equal(ids(f("2026-12")), "abl");
  assert.equal(ids(f("2027-01")), "abnl");
  assert.equal(ids(f("2026-12", { New: { paid: 50 } })), "abnl");
});
