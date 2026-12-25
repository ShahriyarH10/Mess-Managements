// supabase/functions/scan-receipt/index.ts
//
// Reads a bazar receipt photo (printed shop receipt or a handwritten bazar list,
// Bangla or English) and returns its items and total as JSON, for the user to
// check and edit before anything is saved. This function never writes bazar data.
//
//   Read a photo:
//   POST { image: "<base64 JPEG/PNG/WebP, no data: prefix>", mediaType: "image/jpeg", today: "YYYY-MM-DD" }
//        Authorization: Bearer <session token from mm-auth>
//   → { receipt: { is_receipt, date, shop, items: [{ name, quantity, price }], printed_total, confidence, notes } }
//     or { error }
//
//   Share a photo for training (only when the user ticked the opt-in box):
//   POST { action: "contribute", image: "<base64 JPEG>", label: {…corrected…}, model_output: {…}|null, meta: {…} }
//   → { ok: true }  or { error }
//   Stored in the private "receipt-training" bucket + receipt_training table
//   (supabase/receipt-training.sql). Export with scripts/export-receipt-dataset.mjs.
//
// Only signed-in mess members can call it (the mm-auth session token is verified
// here), and calls are limited per member and per mess (supabase/receipt-scans.sql).
// The photo is sent to Google's Gemini API and is not stored anywhere by the app. On
// Google's free tier, Google may use it to improve its products and reviewers may see it:
// the app says so next to the scan button (bazarScanNotice in js/core/bazar-scan.js).
//
// DEPLOY:   supabase functions deploy scan-receipt --no-verify-jwt
//           (the token is a custom mm-auth JWT, checked below)
// SECRETS (Dashboard → Edge Functions → Secrets):
//   GEMINI_API_KEY     = key from aistudio.google.com, in a Google project WITHOUT billing
//   GEMINI_DAILY_LIMIT = optional, scans per 24 hours across ALL messes (default 400). Keep it
//                        a little below the requests/day AI Studio shows for the model
//   GEMINI_MODEL       = optional, default gemini-3.5-flash-lite
//   MM_JWT_SECRET      = already set for mm-auth (the same value)
//   MM_JWT_PRIVATE_JWK = the same value as for mm-auth, if it signs with ES256
//   MM_ALLOWED_ORIGINS = optional, the same value as for mm-auth (see withCors)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided to edge functions automatically.
// Run supabase/receipt-scans.sql (and receipt-training.sql for sharing) once before deploying.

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
/* Same as mm-auth: secret MM_ALLOWED_ORIGINS (comma-separated) limits which web origins
   may call this from a browser; unset = any origin ("*"). */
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
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const MAX_B64_LEN = 7_000_000;            // ≈ 5 MB image. The app sends ≈ 300 KB.
const PER_MEMBER_PER_DAY = 30;
const PER_MESS_PER_DAY = 150;
const SHARES_PER_MEMBER_PER_DAY = 60;
const MAX_JPEG_BYTES = 2_000_000;         // matches the bucket's file_size_limit
const MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
type MediaType = typeof MEDIA_TYPES[number];

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY") || "";
const GEMINI_MODEL = Deno.env.get("GEMINI_MODEL") || "gemini-3.5-flash-lite";

/* ── Session token check: verifySession() above (same code as mm-auth). Besides the
   signature it checks the database, so a removed member, a changed password or role,
   or a signed-out session can't keep using receipt scans. ── */

/* ── What Gemini must return (structured output; checked again by cleanReceipt) ── */
const RECEIPT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["is_receipt", "date", "shop", "items", "printed_total", "confidence", "notes"],
  properties: {
    is_receipt: { type: "boolean", description: "false if the photo is not a receipt, bill or bazar list" },
    date: { type: "string", description: "Purchase date as YYYY-MM-DD, or empty string if not visible" },
    shop: { type: "string", description: "Shop or market name, or empty string" },
    items: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "quantity", "price"],
        properties: {
          name: { type: "string" },
          quantity: { type: "string", description: "As written, e.g. '2 kg', '12 pcs', or empty string" },
          price: { type: "number", description: "Line total in Taka. Negative for a discount or return line" },
        },
      },
    },
    printed_total: { type: "number", description: "Grand total written on the receipt in Taka, or 0 if none" },
    confidence: { type: "string", enum: ["high", "medium", "low"] },
    notes: { type: "string", description: "One short sentence about anything unclear, or empty string" },
  },
} as const;

const SYSTEM = `You read grocery ("bazar") receipts for a shared-housing mess in Bangladesh and return the purchase as JSON.

The photo can be a printed supermarket receipt, a handwritten shop memo, or a member's handwritten bazar list on paper, in Bangla, English or both. Amounts are in Taka (৳, Tk). Convert Bangla digits (০১২৩৪৫৬৭৮৯) to normal numbers.

- One entry per purchased line. Keep the item name as written; if it is in Bangla, keep the Bangla and add a short English name in brackets, e.g. "আলু (Potato)".
- price is the amount paid for that line, not the unit price. Discount or return lines get a negative price. Leave out subtotal, VAT-included, cash-given and change lines; they are not items.
- printed_total is the final payable total written on the receipt. Use 0 when the receipt has none. Never compute it yourself.
- date: if the year is missing, pick the year that puts the date closest to, and not after, today's date given in the request. Use an empty string when no date is visible.
- Do not guess unreadable numbers. Leave an unreadable line out and say so in notes, and lower confidence.
- If the photo is not a receipt or list of purchases, set is_receipt to false and return no items.`;

/* ── gemini ── */
// Pure: nothing outside this block is used, so tests/unit/scan-receipt.test.mjs can run it.
type Ask = { key: string; model: string; system: string; schema: unknown; image: string; mediaType: string; today: string };
type Answer = { raw: unknown } | { error: string; status: number; log: string };

async function askGemini(o: Ask, fetchFn: typeof fetch = fetch): Promise<Answer> {
  const fail = (error: string, status: number, log: string): Answer => ({ error, status, log });
  let res: Response, text: string;
  try {
    res = await fetchFn("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": o.key },
      body: JSON.stringify({
        model: o.model,
        store: false,
        system_instruction: o.system,
        input: [
          { type: "image", data: o.image, mime_type: o.mediaType },
          { type: "text", text: `Today's date is ${o.today}. Read this receipt.` },
        ],
        response_format: { type: "text", mime_type: "application/json", schema: o.schema },
        generation_config: { thinking_level: "low", max_output_tokens: 16000 },
      }),
      signal: AbortSignal.timeout(60_000),
    });
    text = await res.text();
  } catch (e) {
    return fail("The reader is unavailable right now. Try again shortly.", 502, `request failed: ${(e as Error).message}`);
  }

  if (!res.ok) {
    const log = `Gemini ${res.status}: ${text.slice(0, 500)}`;
    if (res.status === 429) {
      return /quota_exceeded|per ?day/i.test(text)
        ? fail("Today's free scans are used up. Enter this one by hand.", 429, log)
        : fail("The reader is busy. Try again in a minute, or enter it by hand.", 503, log);
    }
    if ([401, 402, 403, 404].includes(res.status) || /api[ _]key/i.test(text)) {
      return fail("Receipt scanning is not set up on the server yet", 500, log);
    }
    if (res.status === 400) return fail("This photo couldn't be read. Try a JPG or PNG.", 400, log);
    return fail("The reader is unavailable right now. Try again shortly.", 502, log);
  }

  try {
    const body = JSON.parse(text);
    if (body.status === "incomplete") return fail("This receipt is too long to read in one go. Enter it by hand.", 422, "output cut off");
    const out = (body.steps ?? [])
      .filter((s: any) => s?.type === "model_output")
      .flatMap((s: any) => s.content ?? [])
      .map((c: any) => (c?.type === "text" ? c.text : ""))
      .join("");
    if (body.status !== "completed" || !out) {
      return fail("This photo couldn't be read. Enter the amount by hand.", 422, `no output, status ${body.status}`);
    }
    return { raw: JSON.parse(out) };
  } catch (e) {
    return fail("No result. Try a clearer photo.", 502, `unreadable answer: ${(e as Error).message}`);
  }
}

type Counts = { member: number; mess: number; app: number };
/* Counts include the scan being asked for. "" = allowed. */
function limitError(n: Counts, max: Counts): string {
  if (n.member > max.member) return `You've scanned ${max.member} receipts today. Enter this one by hand or try tomorrow.`;
  if (n.mess > max.mess) return "Your mess has reached today's receipt-scan limit. Enter this one by hand.";
  if (n.app > max.app) return "Today's free scans are used up. Enter this one by hand.";
  return "";
}

function dailyCap(v: string | undefined): number {
  const n = Math.floor(Number(v));
  return n > 0 ? n : 400;
}
/* ── end gemini ── */

/* ── Training contributions ── */
const str = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001F\u007F]/g, " ").trim().slice(0, max);
const money = (v: unknown, min: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(1_000_000, Math.max(min, Math.round(n * 100) / 100)) : 0;
};

/* Untrusted receipt JSON from the browser → the training-label shape, or null. */
function cleanReceipt(raw: unknown, withExtras = false): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const items = (Array.isArray(r.items) ? r.items : []).slice(0, 80).map((it) => {
    const x = (it ?? {}) as Record<string, unknown>;
    return { name: str(x.name, 80), quantity: str(x.quantity, 24), price: money(x.price, -1_000_000) };
  }).filter((it) => it.name || it.price);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(r.date ?? "")) ? String(r.date) : "";
  const out: Record<string, unknown> = {
    is_receipt: r.is_receipt !== false,
    date,
    shop: str(r.shop, 60),
    items,
    printed_total: money(r.printed_total, 0),
  };
  if (withExtras) {
    out.confidence = ["high", "medium", "low"].includes(String(r.confidence)) ? r.confidence : "";
    out.notes = str(r.notes, 240);
  }
  return out;
}

function decodeJpeg(b64: string): Uint8Array | null {
  if (!b64 || b64.length > Math.ceil(MAX_JPEG_BYTES / 3) * 4 + 8 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null;
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); } catch { return null; }
  // JPEG files start with FF D8 FF
  return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? bytes : null;
}

async function contribute(messId: string, memberId: string, body: Record<string, unknown>): Promise<Response> {
  const bytes = decodeJpeg(typeof body.image === "string" ? body.image : "");
  if (!bytes) return json({ error: "Photo must be a JPEG under 2 MB" }, 400);
  const label = cleanReceipt(body.label);
  if (!label || (!(label.items as unknown[]).length && !(label.printed_total as number))) {
    return json({ error: "Nothing to share: add the items or the total" }, 400);
  }
  const modelOutput = cleanReceipt(body.model_output, true);
  const m = (body.meta ?? {}) as Record<string, unknown>;
  const meta = {
    amount: money(m.amount, 0),
    mode: m.mode === "replace" ? "replace" : "add",
    scan_failed: m.scan_failed === true,
    source: "web",
  };

  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count, error: cErr } = await db.from("receipt_training").select("id", { count: "exact", head: true })
    .eq("member_id", memberId).gte("created_at", since);
  if (cErr) {
    console.error("scan-receipt contribute: table missing?", cErr.message);
    return json({ error: "Sharing isn't set up on the server yet" }, 500);
  }
  if ((count ?? 0) >= SHARES_PER_MEMBER_PER_DAY) return json({ error: "Daily sharing limit reached" }, 429);

  const safe = (v: string) => v.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64);
  const path = `${safe(messId)}/${crypto.randomUUID()}.jpg`;
  const up = await db.storage.from("receipt-training").upload(path, bytes, { contentType: "image/jpeg", upsert: false });
  if (up.error) {
    console.error("scan-receipt contribute: upload failed", up.error.message);
    return json({ error: "Couldn't store the photo" }, 500);
  }
  const ins = await db.from("receipt_training").insert({
    mess_id: messId, member_id: memberId, image_path: path, label, model_output: modelOutput, meta,
  });
  if (ins.error) {
    console.error("scan-receipt contribute: insert failed", ins.error.message);
    await db.storage.from("receipt-training").remove([path]);
    return json({ error: "Couldn't store the details" }, 500);
  }
  return json({ ok: true });
}

Deno.serve(async (req) => withCors(req, await handle(req)));

async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  // 1. Who is asking?
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  let claims: Record<string, any> | null = null;
  try { claims = token ? await verifySession(token, Deno.env.get("MM_JWT_SECRET") || "", db) : null; }
  catch (e) { console.error("scan-receipt:", (e as Error).message); return json({ error: "Receipt scanning is not set up on the server yet" }, 500); }
  const messId = claims?.mess_id ? String(claims.mess_id) : "";
  const memberId = claims?.member_id ? String(claims.member_id) : "";
  if (!messId || !memberId) return json({ error: "Please sign in again" }, 401);

  // 2. Validate the upload
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  if (!body || typeof body !== "object") return json({ error: "Bad request" }, 400);
  if (body.action === "contribute") return contribute(messId, memberId, body);
  const image = typeof body.image === "string" ? body.image : "";
  const mediaType = (MEDIA_TYPES as readonly string[]).includes(String(body.mediaType)) ? body.mediaType as MediaType : null;
  if (!image || !mediaType || !/^[A-Za-z0-9+/=]+$/.test(image.slice(0, 200))) return json({ error: "Send a JPG, PNG or WebP photo" }, 400);
  if (image.length > MAX_B64_LEN) return json({ error: "That photo is too large" }, 413);
  const today = typeof body.today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.today)
    ? body.today : new Date().toISOString().slice(0, 10);

  if (!GEMINI_API_KEY) {
    console.error("scan-receipt: GEMINI_API_KEY is not set");
    return json({ error: "Receipt scanning is not set up on the server yet" }, 500);
  }

  // 3. Daily limits (Google's free quota is shared by every mess).
  // Record the scan BEFORE counting, so parallel requests can't all slip under the limit.
  // Fail closed: if the scan can't be recorded, the limit can't be enforced either.
  const rec = await db.from("receipt_scans").insert({ mess_id: messId, member_id: memberId }).select("id").single();
  if (rec.error) {
    console.error("scan-receipt: could not record scan", rec.error.message);
    return json({ error: "Receipt scanning is not set up on the server yet" }, 500);
  }
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const recent = () => db.from("receipt_scans").select("id", { count: "exact", head: true }).gte("created_at", since);
  const [mine, mess, app] = await Promise.all([
    recent().eq("member_id", memberId), recent().eq("mess_id", messId), recent(),
  ]);
  const countErr = mine.error || mess.error || app.error;
  if (countErr) {
    console.error("scan-receipt: limit check failed", countErr.message);
    return json({ error: "Receipt scanning is not set up on the server yet" }, 500);
  }
  const over = limitError(
    { member: mine.count ?? 0, mess: mess.count ?? 0, app: app.count ?? 0 },
    { member: PER_MEMBER_PER_DAY, mess: PER_MESS_PER_DAY, app: dailyCap(Deno.env.get("GEMINI_DAILY_LIMIT")) },
  );
  if (over) {
    // Never reached Google, so don't count it: otherwise retries would use up everyone's scans.
    await db.from("receipt_scans").delete().eq("id", rec.data.id);
    return json({ error: over }, 429);
  }

  // 4. Read the receipt
  const answer = await askGemini({
    key: GEMINI_API_KEY, model: GEMINI_MODEL, system: SYSTEM, schema: RECEIPT_SCHEMA, image, mediaType, today,
  });
  if ("error" in answer) {
    console.error("scan-receipt:", answer.log);
    return json({ error: answer.error }, answer.status);
  }
  // The photo's text steers the model, so treat its output as untrusted: same
  // shape, lengths and number ranges as a training label, nothing else passes.
  const receipt = cleanReceipt(answer.raw, true);
  if (!receipt) return json({ error: "No result. Try a clearer photo." }, 502);
  return json({ receipt });
}
