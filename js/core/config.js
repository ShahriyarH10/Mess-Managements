/* ═══════════════════════════════════════════════
   CORE — Config: backend selection, global state, constants
   ═══════════════════════════════════════════════ */
/* ═══════════════════════════════════════════
   BACKEND
   "demo" → in-memory mock (js/demo/*), no network, resets on reload
   "live" → Supabase (only when MM_ENV.liveLogin is true)
═══════════════════════════════════════════ */
const SUPABASE_URL = "https://lrzotklutnyzcadutgwf.supabase.co";
const SUPABASE_KEY = "sb_publishable__22c2PXW3UFp8RGF_C1rpQ_uvcyFXnb"; // publishable (anon) key — safe to ship; protect data with RLS

let MM_MODE = "demo";   // current backend mode
let sb = null;          // anon client (live) or mock client (demo) — set by useBackend()
let _demoDb = null;     // demo data store; null → re-seed on next useBackend("demo")
let _authedClient = null, _anonClient = null;

async function useBackend(mode) {
  if (mode === "live" && !MM_ENV.liveLogin) mode = "demo"; // sandbox-only builds never build a live client
  MM_MODE = mode;
  document.body.classList.toggle("is-demo", mode === "demo");
  if (mode === "demo") {
    await loadScripts(SCRIPT_GROUPS.demo);
    if (!_demoDb) _demoDb = MMDemo.load() || MMDemo.buildSeed(); // refresh keeps your sandbox; new tab starts clean
    sb = MemberKeys.wrap(MMDemo.createClient(_demoDb));
  } else {
    await loadScripts(SCRIPT_GROUPS.live);
    // The app manages its own session (mm_session); Supabase Auth isn't used, so neither
    // client may persist or refresh one — and they need separate storage keys.
    // one anon client for the page's lifetime (re-creating it warns "Multiple GoTrueClient instances")
    sb = _anonClient = _anonClient || MemberKeys.wrap(supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "mm-anon" },
    }));
  }
}

function resetDemoData() { _demoDb = null; if (window.MMDemo) MMDemo.clear(); }

// Every client is wrapped by MemberKeys (js/core/member-keys.js): member records are
// stored by member id and handed to the pages by name.
// Returns the mess-scoped client. Live: one client for the page, which asks
// getAccessToken() before EVERY request, so it always sends a current token. Demo: the mock.
function getClient() {
  if (MM_MODE === "demo") return sb;
  if (!_getSessionToken()) return sb;
  _authedClient = _authedClient || MemberKeys.wrap(supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    accessToken: () => getAccessToken(),
  }));
  return _authedClient;
}

/* Claims inside a session token (mm-auth), or null. */
function _claimsOf(t) {
  if (!t) return null;
  try { return JSON.parse(atob(t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))); } catch (_) { return null; }
}
function _tokenClaims() { return _claimsOf(_getSessionToken()); }

/* ═══════════════════════════════════════════
   ACCESS TOKEN — 15 minutes, renewed with the refresh secret (mm-auth "refresh").
   The refresh secret is single-use: each renewal returns a new one. Presenting a used
   one again tells the server a copy exists elsewhere, and it ends that sign-in. So
   renewals are serialised: one per page (_refreshing) and one across tabs (Web Locks);
   a tab that waited re-reads storage and uses what the other tab just got.
═══════════════════════════════════════════ */
const ACCESS_SKEW_S = 60;   // renew a minute early: clocks drift, requests take time
const _tokenLive = (t, skew = 0) => { const c = _claimsOf(t); return !!c && typeof c.exp === "number" && c.exp - skew > Date.now() / 1000; };
let _refreshing = null;

async function getAccessToken() {
  if (MM_MODE !== "live") return null;
  const t = _getSessionToken();
  if (!t || _tokenLive(t, ACCESS_SKEW_S)) return t;
  return _refreshing || (_refreshing = _refreshSession().finally(() => { _refreshing = null; }));
}

async function _refreshSession() {
  const run = async () => {
    const p = readStoredSession("live");
    if (!p?.jwt) return null;
    if (_tokenLive(p.jwt, ACCESS_SKEW_S)) return p.jwt;           // another tab renewed it
    if (!p.refresh) {                                            // session from before refresh tokens
      if (_tokenLive(p.jwt)) return p.jwt;
      _sessionEnded(); return null;
    }
    const r = await mmAuth("refresh", { refresh: p.refresh });
    if (MM_MODE !== "live") return null;                         // left for the sandbox meanwhile
    if (r.token && r.refresh) {
      saveSession(currentUser || p.u, currentMess || p.m, r.token, r.refresh);
      return r.token;
    }
    if (r.status === 401) { _sessionEnded(); return null; }
    // 409 (another tab is mid-renewal, no Web Locks), offline, or a server error:
    // keep the sign-in and use what's stored; the next request tries again.
    return readStoredSession("live")?.jwt || p.jwt;
  };
  return navigator.locks?.request ? navigator.locks.request("mm-refresh", run) : run();
}

function _sessionEnded() {
  clearSession();
  if (typeof Router !== "undefined") { Router.resetShell(); Router.go("login"); }
  setTimeout(() => typeof toast === "function" && toast("Your session has ended — please sign in again.", "error"), 50);
}

function _getSessionToken() {
  const payload = readStoredSession("live");
  return payload?.jwt || null;
}

/* Session storage. Live sessions persist (localStorage, 30 days). Demo sessions
   live in sessionStorage only: closing the tab ends the demo, and a demo can never
   be mistaken for a real login. Every access is guarded — storage can throw
   in private windows / blocked-cookie browsers. */
const SESSION_KEY      = "mm_session";
const DEMO_SESSION_KEY = "mm_demo_session";
function readStoredSession(mode) {
  try {
    const st = mode === "demo" ? sessionStorage : localStorage;
    const raw = st.getItem(mode === "demo" ? DEMO_SESSION_KEY : SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

/* ═══════════════════════════════════════════
   SECURITY — Password hashing
   Passwords are hashed with PBKDF2-SHA-256 +
   per-user salt before storing. Plain text
   never leaves the browser.
═══════════════════════════════════════════ */

/**
 * Hash a password with PBKDF2-SHA-256.
 * Returns "pbkdf2:<salt_hex>:<hash_hex>".
 */
async function hashPassword(plain, saltHex) {
  const salt = saltHex
    ? hexToBytes(saltHex)
    : crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(plain), "PBKDF2", false, ["deriveBits"]
  );
  const derived = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" },
    keyMaterial, 256
  );
  const hashHex = bytesToHex(new Uint8Array(derived));
  const saltOut = bytesToHex(salt);
  return `pbkdf2:${saltOut}:${hashHex}`;
}

async function comparePassword(plain, stored) {
  if (!stored) return false;
  if (stored.startsWith("pbkdf2:")) {
    const [, saltHex] = stored.split(":");
    const rehashed = await hashPassword(plain, saltHex);
    return rehashed === stored;
  }
  return false;   // unsalted SHA-256 hashes are no longer accepted
}

function bytesToHex(bytes) {
  return Array.from(bytes).map(b => b.toString(16).padStart(2, "0")).join("");
}
function hexToBytes(hex) {
  const arr = new Uint8Array(hex.length / 2);
  for (let i = 0; i < arr.length; i++) arr[i] = parseInt(hex.slice(i*2, i*2+2), 16);
  return arr;
}

/* ═══════════════════════════════════════════
   SESSION — localStorage only. The stored access token lasts 15 minutes; the
   sign-in itself lasts while its refresh secret is used at least once a week,
   at most 30 days (mm-auth REFRESH_IDLE_DAYS / REFRESH_MAX_DAYS).
═══════════════════════════════════════════ */
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;  // matches mm-auth's REFRESH_MAX_DAYS

/* ═══════════════════════════════════════════
   LOGIN RATE LIMITING CONSTANTS
═══════════════════════════════════════════ */
const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_LOCKOUT_MS   = 5 * 60 * 1000; // 5 minutes
const LOGIN_LOCKOUT_KEY  = "mm_login_lock";
const LOGIN_ATTEMPTS_KEY = "mm_login_attempts";
const LATE_NIGHT_HOUR    = 23; // hour at which to show "tomorrow" for meal entry

/* ═══════════════════════════════════════════
   GLOBAL STATE
═══════════════════════════════════════════ */
let currentUser = null;
let currentMess = null;
let members = [];
let currentPage = "";

/* ═══════════════════════════════════════════
   CONSTANTS
═══════════════════════════════════════════ */
const MONTHS = [
  "January","February","March","April","May","June",
  "July","August","September","October","November","December",
];

const PALETTE = [
  { bg: "#1a2a3a", fg: "#5b9bd5" },  // blue
  { bg: "#1a2e25", fg: "#4caf82" },  // green
  { bg: "#2e1a1a", fg: "#e05252" },  // red
  { bg: "#2a2218", fg: "#d4a853" },  // amber
  { bg: "#251a2e", fg: "#9b7fd4" },  // purple
  { bg: "#1e2a2a", fg: "#4cb8b8" },  // teal
  { bg: "#2e1f1a", fg: "#d47a4c" },  // orange
  { bg: "#1a1a2e", fg: "#7a7dd4" },  // indigo
  { bg: "#1e2a1e", fg: "#6abf6a" },  // lime
  { bg: "#2e2420", fg: "#c49a6c" },  // brown
  { bg: "#2a1a24", fg: "#d47aaa" },  // pink
  { bg: "#1a2428", fg: "#5bbbd4" },  // cyan
];
