// Who send-push notifies. The function is one self-contained Deno file, so the pure
// part between its markers is cut out, type-stripped and run here.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const src = readFileSync(new URL("../../supabase/functions/send-push/index.ts", import.meta.url), "utf8");
const block = src.split("/* ── recipients ── */")[1]?.split("/* ── end recipients ── */")[0];

// Noon UTC on 18 Dec 2026 = 18 Dec in Bangladesh
const NOW = Date.parse("2026-12-18T12:00:00Z");
const member = (id, left_at = null, role = "member") => ({ id, name: id, role, left_at });

function pick(members, record, now = NOW) {
  assert.ok(block, "send-push has no recipients block");
  const fn = new Function(stripTypeScriptTypes(block) + "; return pickRecipients;")();
  return fn(members, record, now);
}

test("removed members get no push", () => {
  const list = [member("here"), member("gone", "2026-11-30"), member("lastDay", "2026-12-18")];
  assert.deepEqual(pick(list, {}), ["here"]);
  assert.deepEqual(pick(list, { data: { to_member_id: "gone" } }), []);
});

test("a planned later last day still gets pushes", () => {
  assert.deepEqual(pick([member("leaving", "2026-12-31")], {}), ["leaving"]);
});

test("the last day is counted in Bangladesh time", () => {
  // 19:00 UTC on the 18th is already the 19th in Dhaka
  const late = Date.parse("2026-12-18T19:00:00Z");
  assert.deepEqual(pick([member("m", "2026-12-19")], {}, late), []);
});

test("author, targeted and managers-only rules are unchanged", () => {
  const list = [member("boss", null, "manager"), member("sub", null, "sub_manager"), member("a"), member("b")];
  assert.deepEqual(pick(list, { from_id: "a" }), ["boss", "sub", "b"]);
  assert.deepEqual(pick(list, { author: "boss" }), ["sub", "a", "b"]);
  assert.deepEqual(pick(list, { type: "payment_request", from_id: "a" }), ["boss", "sub"]);
  assert.deepEqual(pick(list, { data: { to_member_id: "b" } }), ["b"]);
});
