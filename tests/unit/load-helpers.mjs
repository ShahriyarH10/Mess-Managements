// Loads the browser's classic-global scripts into a Node vm sandbox so the
// pure money math in js/core/helpers.js can be unit-tested without a browser.
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const FILES = ["js/core/config.js", "js/core/member-keys.js", "js/core/helpers.js"];

// Any DOM access at load time returns an inert object instead of throwing.
const inert = new Proxy(function () {}, {
  get: (_, k) => (k === Symbol.toPrimitive ? () => "" : inert),
  apply: () => inert, construct: () => inert,
});

// extra: more scripts to load after the helpers · at: freeze "now" (ISO string)
export function loadHelpers(extra = [], at = null) {
  const win = {};
  const ctx = vm.createContext({
    console, document: inert, window: extra.length ? win : inert, localStorage: inert, sessionStorage: inert,
    navigator: inert, location: inert, matchMedia: () => ({ matches: false, addEventListener() {} }),
    setTimeout, clearTimeout, URL, crypto: globalThis.crypto, TextEncoder, TextDecoder,
  });
  // `members` is declared by config.js; `formerMembers` lives in a page script not loaded here.
  vm.runInContext("var formerMembers = [];", ctx);
  if (at) vm.runInContext(`{ const D = Date, T = new D(${JSON.stringify(at)}).getTime();
    Date = class extends D { constructor(...a) { a.length ? super(...a) : super(T); } static now() { return T; } }; }`, ctx);
  for (const f of [...FILES, ...extra]) vm.runInContext(readFileSync(root + f, "utf8"), ctx, { filename: f });
  const get = (expr) => vm.runInContext(expr, ctx);
  return {
    get,
    setMembers(list, former = []) { ctx.__m = list; ctx.__f = former; get("members = __m; formerMembers = __f;"); },
  };
}
