// Sign-in lockout, run against the real mm-auth handler with an in-memory database.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const src = readFileSync(new URL("../../supabase/functions/mm-auth/index.ts", import.meta.url), "utf8")
  .replace(/^import .*supabase-js.*$/m, "");

function load() {
  const T = { members: [], auth_attempts: [], refresh_tokens: [] };
  let seq = 0, handler;
  const from = (t) => {
    const f = []; let op = "select", pay, head = false, lim = Infinity;
    const q = {
      select(_c, o) { head = !!o?.head; return q; },
      insert(p) { op = "insert"; pay = [p].flat(); return q; },
      update(p) { op = "update"; pay = p; return q; },
      delete() { op = "delete"; return q; },
      eq(k, v) { f.push(r => r[k] === v); return q; },
      in(k, v) { f.push(r => v.includes(r[k])); return q; },
      gte(k, v) { f.push(r => r[k] >= v); return q; },
      ilike(k, v) { f.push(r => r[k].toLowerCase() === v.replace(/\\/g, "").toLowerCase()); return q; },
      limit(n) { lim = n; return q; },
      then(ok, no) {
        let rows;
        if (op === "insert") { rows = pay.map(p => ({ id: ++seq, created_at: new Date().toISOString(), ...p })); T[t].push(...rows); }
        else {
          rows = T[t].filter(r => f.every(x => x(r))).slice(0, lim);
          if (op === "update") rows.forEach(r => Object.assign(r, pay));
          if (op === "delete") T[t] = T[t].filter(r => !rows.includes(r));
        }
        return Promise.resolve({ data: head ? null : structuredClone(rows), count: rows.length, error: null }).then(ok, no);
      },
    };
    return q;
  };
  const env = { MM_JWT_SECRET: "s".repeat(40) };
  const Deno = { env: { get: (k) => env[k] }, serve: (fn) => { handler = fn; } };
  const hash = new Function("Deno", "createClient", "console", stripTypeScriptTypes(src) + "; return hashPassword;")(
    Deno, () => ({ from }), { ...console, error() {}, warn() {} });
  const login = async (password, ip = "6.6.6.6") => (await handler(new Request("http://x", {
    method: "POST", headers: { "cf-connecting-ip": ip }, body: JSON.stringify({ action: "login", username: "victim", password }),
  }))).status;
  return { T, hash, login };
}
const row = (id, password) => ({ id, mess_id: "mess-" + id, name: id, username: "victim", role: "member", left_at: null, password, messes: {} });
const guesses = async (login, n) => { const out = []; for (let i = 0; i < n; i++) out.push(await login("guess" + i)); return out; };
const LOCKED = [401, 401, 401, 401, 401, 429, 429];

test("five wrong passwords lock the address, and being refused doesn't extend it", async () => {
  const { T, hash, login } = load();
  T.members = [row("v", await hash("RealPass#1"))];
  assert.deepEqual(await guesses(login, 7), LOCKED);
  assert.equal(await login("RealPass#1"), 429);
  assert.equal(T.auth_attempts.length, 10);                   // 5 for the address, 5 for the username
  assert.equal(await login("RealPass#1", "7.7.7.7"), 200);    // someone else's address isn't locked
});

test("a malformed hash in another mess neither lifts the lockout nor blocks sign-in", async () => {
  for (const bad of ["pbkdf2:100000::x", "pbkdf2::", "pbkdf2:5000000:" + "a".repeat(32) + ":" + "b".repeat(64)]) {
    for (const evilFirst of [true, false]) {
      const { T, hash, login } = load();
      const v = row("v", await hash("RealPass#1")), e = row("e", bad);
      T.members = evilFirst ? [e, v] : [v, e];
      assert.equal(await login("RealPass#1"), 200);
      assert.deepEqual(await guesses(login, 7), LOCKED);
    }
  }
});

test("parallel guesses can't slip under the limit", async () => {
  const { T, hash, login } = load();
  T.members = [row("v", await hash("RealPass#1"))];
  const res = await Promise.all(Array.from({ length: 30 }, (_, i) => login("p" + i)));
  assert.ok(res.filter(s => s === 401).length <= 5);
});

test("signing in leaves no failed attempt behind", async () => {
  const { T, hash, login } = load();
  T.members = [row("v", await hash("RealPass#1"))];
  for (let i = 0; i < 8; i++) assert.equal(await login("RealPass#1"), 200);
  assert.equal(T.auth_attempts.filter(a => !a.ok).length, 0);
});
