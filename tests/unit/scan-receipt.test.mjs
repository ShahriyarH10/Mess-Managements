// How scan-receipt talks to Gemini, and its limits. Like send-push.test.mjs: the pure
// part between the markers is cut out, type-stripped and run here with a fake fetch.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const src = readFileSync(new URL("../../supabase/functions/scan-receipt/index.ts", import.meta.url), "utf8");
const block = src.split("/* ── gemini ── */")[1]?.split("/* ── end gemini ── */")[0];
const load = () => {
  assert.ok(block, "scan-receipt has no gemini block");
  return new Function(stripTypeScriptTypes(block) + "; return { askGemini, limitError, dailyCap };")();
};

const opts = { key: "k-secret", model: "gemini-3.5-flash-lite", system: "SYS", schema: { type: "object" }, image: "QUJD", mediaType: "image/jpeg", today: "2026-12-23" };
const reply = (status, body) => async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
const done = (text, status = "completed") => ({ status, steps: [{ type: "thought" }, { type: "model_output", content: [{ type: "text", text }] }] });

test("sends the photo, prompt and schema, key in a header, nothing stored", async () => {
  let url, init;
  await load().askGemini(opts, async (u, i) => { url = u; init = i; return new Response(JSON.stringify(done("{}"))); });
  assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/interactions");
  assert.equal(init.headers["x-goog-api-key"], "k-secret");
  const b = JSON.parse(init.body);
  assert.equal(b.model, "gemini-3.5-flash-lite");
  assert.equal(b.store, false);
  assert.equal(b.system_instruction, "SYS");
  assert.deepEqual(b.input[0], { type: "image", data: "QUJD", mime_type: "image/jpeg" });
  assert.match(b.input[1].text, /2026-12-23/);
  assert.deepEqual(b.response_format, { type: "text", mime_type: "application/json", schema: { type: "object" } });
});

test("returns the parsed reading, joining split text", async () => {
  const body = done('{"shop":');
  body.steps[1].content.push({ type: "text", text: '"Karwan"}' });
  assert.deepEqual(await load().askGemini(opts, reply(200, body)), { raw: { shop: "Karwan" } });
});

test("cut-off, empty and malformed answers become clear errors", async () => {
  const { askGemini } = load();
  assert.equal((await askGemini(opts, reply(200, done('{"a', "incomplete")))).status, 422);
  assert.equal((await askGemini(opts, reply(200, { status: "failed", steps: [] }))).status, 422);
  assert.equal((await askGemini(opts, reply(200, done("not json")))).status, 502);
  assert.equal((await askGemini(opts, reply(200, "<html>"))).status, 502);
});

test("daily quota says enter by hand; a short burst says try again", async () => {
  const { askGemini } = load();
  const day = await askGemini(opts, reply(429, { error: { code: "quota_exceeded", message: "x" } }));
  assert.equal(day.status, 429);
  assert.match(day.error, /by hand/);
  const burst = await askGemini(opts, reply(429, { error: { code: "rate_limit_exceeded", message: "x" } }));
  assert.equal(burst.status, 503);
  assert.match(burst.error, /minute/);
});

test("key, outage and network problems never leak details to the browser", async () => {
  const { askGemini } = load();
  for (const s of [401, 403, 404]) assert.match((await askGemini(opts, reply(s, { error: { message: "secret detail" } }))).error, /not set up/);
  assert.match((await askGemini(opts, reply(400, { error: { message: "API key not valid" } }))).error, /not set up/);
  assert.equal((await askGemini(opts, reply(503, "down"))).status, 502);
  assert.equal((await askGemini(opts, async () => { throw new Error("timeout"); })).status, 502);
});

test("limits: member, mess, then the whole app; at the limit is still allowed", () => {
  const { limitError } = load();
  const max = { member: 30, mess: 150, app: 400 };
  assert.equal(limitError({ member: 30, mess: 150, app: 400 }, max), "");
  assert.match(limitError({ member: 31, mess: 31, app: 31 }, max), /30 receipts/);
  assert.match(limitError({ member: 1, mess: 151, app: 151 }, max), /Your mess/);
  assert.match(limitError({ member: 1, mess: 1, app: 401 }, max), /by hand/);
});

test("the daily cap falls back to 400 when unset or nonsense", () => {
  const { dailyCap } = load();
  assert.equal(dailyCap("250"), 250);
  for (const v of [undefined, "", "abc", "-5", "0"]) assert.equal(dailyCap(v), 400);
});
