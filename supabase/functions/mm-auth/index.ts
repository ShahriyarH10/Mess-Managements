// supabase/functions/mm-auth/index.ts
//
// Server-side sign-in for MessManager. Replaces checking passwords in the browser.
//
//   POST { action: "login",           username, password }
//   POST { action: "create_mess",     messName, location, name, username, password }
//   POST { action: "change_password", current, next }        (Authorization: Bearer <session token>)
//   POST { action: "refresh",         refresh }                → { token, refresh, user }
//   POST { action: "logout",          refresh? }               (Authorization: Bearer <session token>)
//
// → { token, refresh, user: { name, username, role, memberId }, mess }   or   { error }
//
// token is a 15-minute access token (JWT). refresh is a single-use random secret that
// "refresh" swaps for a new token AND a new refresh secret (rotation). Presenting a
// refresh secret that was already swapped means it was copied: the whole sign-in
// (family) is revoked. Needs supabase/refresh-tokens.sql.
//
// Passwords never leave this function: members.password is read with the service role
// (supabase/security-lockdown.sql hides that column from browsers). Failed sign-ins are
// rate-limited in the auth_attempts table: 5 per address + username, and 50 per username
// from addresses the user hasn't signed in from lately (see login()), per 15 minutes.
//
// The session token is a Supabase-compatible JWT: role "authenticated" (the Postgres
// role PostgREST switches to) plus the app's own claims — mess_id, member_id, app_role —
// which the RLS policies in security-lockdown.sql read with auth.jwt().
//
// DEPLOY:   supabase functions deploy mm-auth --no-verify-jwt
// SECRETS (Dashboard → Edge Functions → Secrets):
//   MM_JWT_SECRET             = the project's JWT secret (Settings → API → JWT Settings → "Legacy JWT secret")
//   MM_JWT_PRIVATE_JWK        = optional: sign with the project's own ES256 key instead (below)
//
// MOVING OFF THE LEGACY JWT SECRET. That secret can also mint service_role tokens, so it
// shouldn't sit in a function's environment. With an asymmetric key, this function holds
// a key that can only sign, and Supabase verifies with the public half:
//   1. node scripts/gen-jwt-key.mjs → prints a private JWK.
//   2. Dashboard → Settings → JWT Keys → create a standby key → import that private JWK.
//      Rotate, so it becomes the current key (the legacy secret still verifies old tokens).
//   3. Set MM_JWT_PRIVATE_JWK (same value) for mm-auth and scan-receipt. New sign-ins get
//      ES256 tokens; HS256 tokens from before keep working until they expire (7 days).
//   4. After 7 days, and once the app and functions use the new API keys (publishable /
//      secret) instead of the legacy anon / service_role keys: revoke the legacy secret
//      and delete MM_JWT_SECRET here.
//   MM_ALLOWED_ORIGINS        = optional: the site's origin(s), comma-separated (see withCors)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided to edge functions automatically.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

/* ── Session check ───────────────────────────────────────────────────────────
   Kept IDENTICAL in mm-auth/index.ts and scan-receipt/index.ts (each function must be one
   self-contained file: the Dashboard editor deploys index.ts alone, without ../_shared).
   Checks a token the same way the database does (mm_session_ok + revoked_sessions):
   signature (ES256 with MM_JWT_PRIVATE_JWK, or HS256 with MM_JWT_SECRET) and not expired; the member still exists in the same
   mess with the same role and isn't removed; issued after their last password / role /
   membership change; not signed out (jti not in revoked_sessions). */
type Claims = Record<string, any>;

// The parts of a supabase-js client this needs (so it can be tested without one).
interface SessionDb {
  from(table: string): any;
}

const sessEnc = new TextEncoder();
const b64urlDecode = (s: string) => atob(s.replace(/-/g, "+").replace(/_/g, "/"));

/* The project's own asymmetric signing key (secret MM_JWT_PRIVATE_JWK: an EC P-256 private
   key as JWK JSON, with a "kid"; scripts/gen-jwt-key.mjs makes one). Unset = HS256 only. */
type SigningJwk = JsonWebKey & { kid: string };
// left_at is the member's last day (Bangladesh time). A later date is a planned leave.
const hasLeft = (leftAt: string | null) =>
  !!leftAt && String(leftAt).slice(0, 10) <= new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);

function envSigningJwk(): SigningJwk | null {
  const raw = Deno.env.get("MM_JWT_PRIVATE_JWK") || "";
  if (!raw) return null;
  const jwk = JSON.parse(raw);
  if (jwk?.kty !== "EC" || jwk?.crv !== "P-256" || !jwk?.d || !jwk?.kid) {
    throw new Error("MM_JWT_PRIVATE_JWK must be an EC P-256 private key (JWK) with a kid");
  }
  return jwk;
}

/* Signature and expiry only. ES256 tokens need the configured key's kid. HS256 tokens are
   accepted while MM_JWT_SECRET is set: remove that secret once the legacy JWT secret is
   revoked, and only ES256 tokens are left. */
async function verifyTokenSignature(token: string, secret: string, jwk: SigningJwk | null = envSigningJwk()): Promise<Claims | null> {
  if (secret.length < 32 && !jwk) throw new Error("MM_JWT_SECRET is not set");
  const [h, p, s, extra] = String(token || "").split(".");
  if (!h || !p || !s || extra !== undefined) return null;
  try {
    const head = JSON.parse(b64urlDecode(h));
    const data = sessEnc.encode(`${h}.${p}`);
    const sig = Uint8Array.from(b64urlDecode(s), c => c.charCodeAt(0));
    let ok = false;
    if (head?.alg === "ES256" && jwk && head.kid === jwk.kid) {
      const { d: _d, key_ops: _ops, ...pub } = jwk;
      const key = await crypto.subtle.importKey("jwk", pub, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
      ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, sig, data);
    } else if (head?.alg === "HS256" && secret.length >= 32) {
      const key = await crypto.subtle.importKey("raw", sessEnc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
      ok = await crypto.subtle.verify("HMAC", key, sig, data);
    }
    if (!ok) return null;
    const claims = JSON.parse(b64urlDecode(p));
    return typeof claims?.exp === "number" && claims.exp > Date.now() / 1000 ? claims : null;
  } catch {
    return null;
  }
}

/* Signature, expiry AND the database checks. Returns the claims, or null. */
async function verifySession(token: string, secret: string, db: SessionDb): Promise<Claims | null> {
  const claims = await verifyTokenSignature(token, secret);
  if (!claims?.member_id || !claims?.mess_id) return null;

  const { data: m, error } = await db.from("members")
    .select("id, mess_id, role, left_at, session_valid_after")
    .eq("id", claims.member_id).maybeSingle();
  if (error || !m) return null;
  if (hasLeft(m.left_at) || m.mess_id !== claims.mess_id || m.role !== claims.app_role) return null;
  if (m.session_valid_after) {
    const cutoff = Math.floor(new Date(m.session_valid_after).getTime() / 1000);
    if (!(Number(claims.iat) >= cutoff)) return null;
  }

  if (claims.jti) {
    const { data: gone, error: rErr } = await db.from("revoked_sessions").select("jti").eq("jti", String(claims.jti)).maybeSingle();
    if (rErr) {
      // Before session-revocation.sql is run the table doesn't exist: nothing can have
      // been revoked yet, so carry on. Any other error: refuse.
      if (rErr.code !== "42P01" && rErr.code !== "PGRST205") return null;
    } else if (gone) {
      return null;
    }
  }
  return claims;
}
/* ── end session check ── */

const CORS = {
  "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
/* Which web origins may call this from a browser. Secret MM_ALLOWED_ORIGINS, comma-separated
   (e.g. "https://messmanager.example,http://localhost:8000"); unset = any origin ("*").
   Tokens travel in the Authorization header, not cookies, so this is defence in depth:
   it stops other websites' pages from using the function, not scripts outside a browser. */
const ALLOWED_ORIGINS = (Deno.env.get("MM_ALLOWED_ORIGINS") || "").split(",").map(s => s.trim()).filter(Boolean);
function withCors(req: Request, res: Response) {
  const origin = req.headers.get("origin") || "";
  if (!ALLOWED_ORIGINS.length) res.headers.set("Access-Control-Allow-Origin", "*");
  else {
    if (ALLOWED_ORIGINS.includes(origin)) res.headers.set("Access-Control-Allow-Origin", origin);
    res.headers.append("Vary", "Origin");
  }
  return res;
}
const TTL_SECONDS = 15 * 60;                // access token: 15 minutes (js/core/config.js refreshes it)
const REFRESH_IDLE_DAYS = 7;                // a sign-in unused this long ends
const REFRESH_MAX_DAYS = 30;                // and every sign-in ends after this, used or not
// Two tabs can race to swap the same refresh secret. A second swap this soon after the
// first is answered "retry" (no new token, family kept) instead of being treated as theft.
const REUSE_GRACE_MS = 10_000;
// Lockout is per (address, username) so a stranger can't lock someone else out;
// a much higher per-username ceiling still stops a spread-out guessing attack. That
// ceiling doesn't apply on an address the user signed in from in the last KNOWN_DAYS,
// so an attacker who hits it can't lock the real user out of their usual devices.
const MAX_FAILS = 5, MAX_FAILS_USER = 50, WINDOW_MIN = 15, KNOWN_DAYS = 30;
const MIN_PASSWORD = 8;
const PBKDF2_ITER = 600_000;               // OWASP 2023 for PBKDF2-SHA256

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

/* ── Password hashing — identical format to js/core/config.js ("pbkdf2:<salt>:<hash>") ── */
const enc = new TextEncoder();
const toHex = (b: Uint8Array) => Array.from(b).map(x => x.toString(16).padStart(2, "0")).join("");
const fromHex = (h: string) => new Uint8Array(h.match(/.{2}/g)!.map(x => parseInt(x, 16)));

// Formats: "pbkdf2:<iter>:<salt>:<hash>" (current) and "pbkdf2:<salt>:<hash>" (100k, written by
// older servers and by the browser when a manager adds or resets a member). Anything that
// isn't the current format is re-hashed on the next successful sign-in. Old unsalted SHA-256
// hashes are NOT accepted: those accounts need a new password from their manager
// (supabase/legacy-password-reset.sql).
async function derive(plain: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey("raw", enc.encode(plain), "PBKDF2", false, ["deriveBits"]);
  return toHex(new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, key, 256)));
}
async function hashPassword(plain: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2:${PBKDF2_ITER}:${toHex(salt)}:${await derive(plain, salt, PBKDF2_ITER)}`;
}
const isCurrentHash = (stored: string) => stored.startsWith(`pbkdf2:${PBKDF2_ITER}:`);
// Hashed when a username matches no account, so "no such user" takes as long as
// "wrong password" and the response time doesn't reveal which usernames exist.
const DUMMY_SALT = crypto.getRandomValues(new Uint8Array(16));
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const HASH_FORMAT = /^pbkdf2:(\d+:)?[0-9a-f]{32}:[0-9a-f]{64}$/;
async function verifyPassword(plain: string, stored: string | null): Promise<boolean> {
  // Any manager can write this column for their own mess's members, and sign-in checks every
  // mess with the username: a malformed hash must be "no match", never an exception.
  if (!stored || !HASH_FORMAT.test(stored)) return false;
  if (stored.startsWith("pbkdf2:")) {
    const parts = stored.split(":");
    if (parts.length === 4) {
      const iter = Number(parts[1]);
      if (!Number.isInteger(iter) || iter < 100_000 || iter > PBKDF2_ITER) return false;
      return safeEqual(await derive(plain, fromHex(parts[2]), iter), parts[3]);
    }
    if (parts.length === 3) return safeEqual(await derive(plain, fromHex(parts[1]), 100_000), parts[2]);
  }
  return false;
}

/* ── JWT (ES256 with MM_JWT_PRIVATE_JWK, else HS256 with MM_JWT_SECRET) ── */
const b64url = (data: Uint8Array | string) =>
  btoa(typeof data === "string" ? data : String.fromCharCode(...data)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function hmacKey() {
  const secret = Deno.env.get("MM_JWT_SECRET") || "";
  if (secret.length < 32) throw new Error("MM_JWT_SECRET is not set");
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
async function signToken(claims: Record<string, unknown>) {
  const jwk = envSigningJwk();
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify(jwk ? { alg: "ES256", typ: "JWT", kid: jwk.kid } : { alg: "HS256", typ: "JWT" }));
  // jti: this session's own id, so signing out can revoke just this token (revoked_sessions)
  const body = b64url(JSON.stringify({ aud: "authenticated", role: "authenticated", iat: now, exp: now + TTL_SECONDS, jti: crypto.randomUUID(), ...claims }));
  const data = enc.encode(`${head}.${body}`);
  const sig = jwk
    ? await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" },
        await crypto.subtle.importKey("jwk", { ...jwk, key_ops: ["sign"] }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]), data)
    : await crypto.subtle.sign("HMAC", await hmacKey(), data);
  return `${head}.${body}.${b64url(new Uint8Array(sig))}`;
}
/* ── Rate limiting (auth_attempts: key, ok, created_at) ── */
// Fails closed: if the attempts can't be counted, sign-in is refused (as "unavailable")
// rather than allowing unlimited guessing.
async function tooManyFailures(key: string, max = MAX_FAILS) {
  const since = new Date(Date.now() - WINDOW_MIN * 60000).toISOString();
  const { count, error } = await db.from("auth_attempts").select("id", { count: "exact", head: true })
    .eq("key", key).eq("ok", false).gte("created_at", since);
  if (error) throw new Error("rate limiting unavailable: " + error.message);
  return (count ?? 0) >= max;
}
// Has this username signed in successfully from this address lately?
async function knownAddress(key: string) {
  const since = new Date(Date.now() - KNOWN_DAYS * 86400000).toISOString();
  const { count, error } = await db.from("auth_attempts").select("id", { count: "exact", head: true })
    .eq("key", key).eq("ok", true).gte("created_at", since);
  if (error) throw new Error("rate limiting unavailable: " + error.message);
  return (count ?? 0) > 0;
}
async function recordAttempt(key: string, ok: boolean) {
  const { error } = await db.from("auth_attempts").insert({ key, ok });
  if (error) console.warn("[mm-auth] attempt not recorded:", error.message);
}
/* Count an attempt as failed BEFORE the password is checked, so parallel guesses can't all
   slip under the limit, and an error half-way still counts. Limits are then max + 1 (this
   attempt is included). Returns the row ids, to drop if it turns out not to be a failure. */
async function reserveAttempt(...keys: string[]): Promise<number[]> {
  const { data, error } = await db.from("auth_attempts").insert(keys.map(key => ({ key, ok: false }))).select("id");
  if (error || !data) throw new Error("rate limiting unavailable: " + error?.message);
  return data.map((r: any) => r.id);
}
async function dropAttempt(ids: number[]) {
  const { error } = await db.from("auth_attempts").delete().in("id", ids);
  if (error) console.warn("[mm-auth] attempt not removed:", error.message);
}

/* ── Refresh tokens (refresh_tokens: only the SHA-256 of each secret is stored) ── */
const sha256Hex = async (s: string) => toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))));
async function issueRefresh(memberId: string, family: string = crypto.randomUUID(), familyStarted?: string) {
  const secret = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const now = Date.now();
  const started = familyStarted ?? new Date(now).toISOString();
  const end = Math.min(now + REFRESH_IDLE_DAYS * 86400000, new Date(started).getTime() + REFRESH_MAX_DAYS * 86400000);
  const { error } = await db.from("refresh_tokens").insert({
    family, member_id: memberId, token_hash: await sha256Hex(secret),
    family_started: started, expires_at: new Date(end).toISOString(),
  });
  if (error) throw new Error("refresh token not stored: " + error.message);
  return secret;
}
async function revokeFamily(family: string) {
  await db.from("refresh_tokens").update({ revoked_at: new Date().toISOString() }).eq("family", family).is("revoked_at", null);
}
const accessToken = (m: any) => signToken({ sub: m.id, member_id: m.id, mess_id: m.mess_id, app_role: m.role });

const sessionFor = async (m: any, mess: any) => ({
  token: await accessToken(m),
  refresh: await issueRefresh(m.id),
  user: { name: m.name, username: m.username, role: m.role, memberId: m.id },
  mess,
});
const clean = (v: unknown, max = 80) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, max);

/* Usernames are looked up with ilike (case-insensitive), where % and _ are wildcards and
   PostgREST also reads * as %. Unescaped, the username "%" matched EVERY account, so one
   request could try a password against the whole user base. Escape the wildcards, refuse
   "*", and only ever check a password against rows whose username matches exactly. */
const likeExact = (s: string) => s.replace(/[\\%_]/g, c => "\\" + c);
const sameUsername = (a: unknown, b: string) => String(a ?? "").toLowerCase() === b.toLowerCase();
const MAX_USERNAME_ROWS = 20;   // one per mess at most; a real username never comes close

/* The caller's address, from headers the client can't choose: Supabase's edge sits behind
   Cloudflare, which overwrites cf-connecting-ip, and its proxy appends the real address to
   x-forwarded-for (so take the LAST hop; earlier ones can be supplied by the client).
   x-real-ip is NOT used: nothing guarantees it was set by a proxy rather than the client. */
function clientIp(req: Request) {
  const cf = (req.headers.get("cf-connecting-ip") || "").trim();
  if (cf) return cf;
  const hops = (req.headers.get("x-forwarded-for") || "").split(",").map(s => s.trim()).filter(Boolean);
  return hops[hops.length - 1] || "anon";
}
const bearer = (auth: string | null) => (auth || "").replace(/^Bearer\s+/i, "");
const jwtSecret = () => Deno.env.get("MM_JWT_SECRET") || "";

/* ── Actions ── */
async function login(body: any, ip: string) {
  const username = clean(body.username, 40), password = String(body.password ?? "");
  if (!username || !password || password.length > 256) return json({ error: "Enter username and password." }, 400);
  const userKey = "login:" + username.toLowerCase();
  const key = userKey + "@" + ip;
  const attempt = await reserveAttempt(key, userKey);
  if (await tooManyFailures(key, MAX_FAILS + 1) || (await tooManyFailures(userKey, MAX_FAILS_USER + 1) && !(await knownAddress(key)))) {
    await dropAttempt(attempt);   // refused without a check: don't extend the lockout
    return json({ error: `Too many failed attempts. Try again in ${WINDOW_MIN} minutes.` }, 429);
  }

  // Usernames are unique per mess; try every match so two messes can't lock each other out.
  // Never a wildcard: "*" can't be escaped for PostgREST, and no real username contains it.
  const { data: rows, error } = username.includes("*")
    ? { data: [], error: null }
    : await db.from("members").select("*, messes(*)").ilike("username", likeExact(username)).limit(MAX_USERNAME_ROWS);
  if (error) return json({ error: "Sign-in is unavailable right now." }, 500);
  let archived = false;
  const candidates = (rows || []).filter((r: any) => sameUsername(r.username, username));
  if (!candidates.length) await derive(password, DUMMY_SALT, PBKDF2_ITER);
  for (const m of candidates) {
    if (!(await verifyPassword(password, m.password))) continue;
    // Removed members are archived (left_at set), never deleted — they can't sign in
    if (hasLeft(m.left_at)) { archived = true; continue; }
    if (!isCurrentHash(String(m.password))) {
      await db.from("members").update({ password: await hashPassword(password) }).eq("id", m.id);
    }
    await dropAttempt(attempt);
    await recordAttempt(key, true);
    const { password: _drop, messes, ...member } = m;
    return json(await sessionFor(member, messes));
  }
  if (archived) {
    await dropAttempt(attempt);
    await recordAttempt(key, true);   // right password: don't count it towards the lockout
    return json({ error: "This account was removed from the mess. Ask the manager to restore it." }, 403);
  }
  return json({ error: "Invalid username or password." }, 401);
}

async function createMess(body: any, ip: string) {
  const messName = clean(body.messName), name = clean(body.name), username = clean(body.username, 40);
  const location = clean(body.location), password = String(body.password ?? "");
  if (!messName || !name) return json({ error: "Mess name and your name are required." }, 400);
  if (!/^[a-zA-Z0-9_.-]{3,40}$/.test(username)) return json({ error: "Username must be 3–40 letters, numbers, _ . or -." }, 400);
  if (password.length < MIN_PASSWORD || password.length > 256) return json({ error: `Password must be at least ${MIN_PASSWORD} characters.` }, 400);
  // at most 5 new messes per address per 15 minutes (each create counts as an attempt)
  const key = "create:" + ip;
  const attempt = await reserveAttempt(key);
  if (await tooManyFailures(key, MAX_FAILS + 1)) {
    await dropAttempt(attempt);
    return json({ error: "Too many attempts — try again later." }, 429);
  }
  const { count } = await db.from("members").select("id", { count: "exact", head: true }).ilike("username", likeExact(username));
  if ((count ?? 0) > 0) return json({ error: "That username is already taken — choose another." }, 409);

  const { data: mess, error: e1 } = await db.from("messes").insert({ name: messName, location }).select().single();
  if (e1) return json({ error: "Could not create the mess." }, 500);
  const { data: m, error: e2 } = await db.from("members")
    .insert({ mess_id: mess.id, name, username, password: await hashPassword(password), role: "manager", joined: new Date().toISOString().slice(0, 10) })
    .select("id, mess_id, name, username, role").single();
  if (e2) { await db.from("messes").delete().eq("id", mess.id); return json({ error: "Could not create your account." }, 500); }
  return json(await sessionFor(m, mess));
}

async function changePassword(body: any, auth: string | null) {
  const claims = auth ? await verifySession(bearer(auth), jwtSecret(), db) : null;
  if (!claims?.member_id) return json({ error: "Please sign in again." }, 401);
  const current = String(body.current ?? ""), next = String(body.next ?? "");
  if (next.length < MIN_PASSWORD || next.length > 256) return json({ error: `New password must be at least ${MIN_PASSWORD} characters.` }, 400);
  if (next === current) return json({ error: "New password must be different from the current one." }, 400);
  const key = "pw:" + claims.member_id;
  const attempt = await reserveAttempt(key);
  if (await tooManyFailures(key, MAX_FAILS + 1)) {
    await dropAttempt(attempt);
    return json({ error: `Too many attempts. Try again in ${WINDOW_MIN} minutes.` }, 429);
  }
  const { data: m } = await db.from("members").select("id, mess_id, name, username, role, left_at, password")
    .eq("id", claims.member_id).maybeSingle();
  if (!m || hasLeft(m.left_at) || m.mess_id !== claims.mess_id) return json({ error: "Please sign in again." }, 401);
  if (!(await verifyPassword(current, m.password))) return json({ error: "Current password is incorrect." }, 401);
  // Changing the password ends every other session (security-hardening.sql bumps
  // members.session_valid_after), so hand this device a fresh token.
  const { error } = await db.from("members").update({ password: await hashPassword(next) }).eq("id", m.id);
  if (error) return json({ error: "Could not save the new password." }, 500);
  await dropAttempt(attempt);
  await recordAttempt(key, true);
  // Every other sign-in of this member ends; this device starts a new one.
  await db.from("refresh_tokens").update({ revoked_at: new Date().toISOString() })
    .eq("member_id", m.id).is("revoked_at", null);
  const { password: _drop, left_at: _l, ...member } = m;
  const s = await sessionFor(member, null);
  return json({ ok: true, token: s.token, refresh: s.refresh });
}

/* Swap a refresh secret for a new access token + a new refresh secret. */
async function refresh(body: any) {
  const secret = String(body.refresh ?? "");
  const again = () => json({ error: "Please sign in again." }, 401);
  if (!secret || secret.length > 128) return again();
  const hash = await sha256Hex(secret);
  const nowIso = new Date().toISOString();
  // Claim it atomically: only one request can flip used_at from null.
  const { data: row, error } = await db.from("refresh_tokens").update({ used_at: nowIso })
    .eq("token_hash", hash).is("used_at", null).is("revoked_at", null).gt("expires_at", nowIso)
    .select("family, member_id, family_started").maybeSingle();
  if (error) return json({ error: "Sign-in is unavailable right now." }, 500);
  if (!row) {
    const { data: old } = await db.from("refresh_tokens").select("family, used_at, revoked_at")
      .eq("token_hash", hash).maybeSingle();
    if (old?.used_at && !old.revoked_at) {
      if (Date.now() - new Date(old.used_at).getTime() < REUSE_GRACE_MS) {
        return json({ error: "Already refreshed.", retry: true }, 409);
      }
      console.warn("[mm-auth] refresh token reused: sign-in revoked", old.family);
      await revokeFamily(old.family);
    }
    return again();
  }
  const { data: m } = await db.from("members").select("id, mess_id, name, username, role, left_at, session_valid_after")
    .eq("id", row.member_id).maybeSingle();
  // Same cut-off as access tokens: the sign-in must be newer than the last password /
  // role / membership change (compared in whole seconds, like iat).
  const started = Math.floor(new Date(row.family_started).getTime() / 1000);
  const cutoff = m?.session_valid_after ? Math.floor(new Date(m.session_valid_after).getTime() / 1000) : 0;
  if (!m || hasLeft(m.left_at) || started < cutoff) { await revokeFamily(row.family); return again(); }
  return json({
    token: await accessToken(m),
    refresh: await issueRefresh(m.id, row.family, row.family_started),
    user: { name: m.name, username: m.username, role: m.role, memberId: m.id },
  });
}

/* Sign out: revoke this token on the server, so a copy of it (stolen, or left on a shared
   device) stops working at once instead of at its expiry. Needs session-revocation.sql. */
async function logout(body: any, auth: string | null) {
  // The refresh secret ends the sign-in itself (works even when the access token expired).
  const secret = String(body?.refresh ?? "");
  if (secret && secret.length <= 128) {
    const { data: rt } = await db.from("refresh_tokens").select("family").eq("token_hash", await sha256Hex(secret)).maybeSingle();
    if (rt) await revokeFamily(rt.family);
  }
  await db.from("refresh_tokens").delete().lt("expires_at", new Date(Date.now() - 86400000).toISOString());
  const claims = auth ? await verifySession(bearer(auth), jwtSecret(), db) : null;
  if (!claims?.jti) return json({ ok: true });   // already invalid, or an old token without an id
  const { error } = await db.from("revoked_sessions").upsert({
    jti: String(claims.jti), member_id: claims.member_id, expires_at: new Date(Number(claims.exp) * 1000).toISOString(),
  }, { onConflict: "jti" });
  if (error) { console.error("[mm-auth] logout:", error.message); return json({ error: "Could not sign out on the server." }, 500); }
  // housekeeping: revocations of tokens that have expired anyway
  await db.from("revoked_sessions").delete().lt("expires_at", new Date().toISOString());
  return json({ ok: true });
}

Deno.serve(async (req) => withCors(req, await handle(req)));

async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid request" }, 400); }
  try {
    switch (body?.action) {
      case "login":           return await login(body, clientIp(req));
      case "create_mess":     return await createMess(body, clientIp(req));
      case "change_password": return await changePassword(body, req.headers.get("authorization"));
      case "refresh":         return await refresh(body);
      case "logout":          return await logout(body, req.headers.get("authorization"));
      default:                return json({ error: "Unknown action" }, 400);
    }
  } catch (e) {
    console.error("[mm-auth]", e);
    return json({ error: "Sign-in is unavailable right now." }, 500);
  }
}
