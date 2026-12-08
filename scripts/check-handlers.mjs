#!/usr/bin/env node
// Checks that every function a handler attribute (data-on-click="…", onclick="…", …) calls
// is in the HANDLERS allowlist in js/core/events.js. A missing name means a button that
// silently does nothing (the console shows "Handler not allowed").
//
//   node scripts/check-handlers.mjs        → exit 1 if any handler is missing
//
// Also picks up handler names passed around as strings, the way the templates do it:
//   { onClick: "openBazarMonth" }   monthPick("ut-pay", "loadUtilityPayments()")
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const events = readFileSync(join(root, "js/core/events.js"), "utf8");
const listSrc = /const HANDLERS = new Set\(\[([\s\S]*?)\]\)/.exec(events);
if (!listSrc) { console.error("HANDLERS not found in js/core/events.js"); process.exit(2); }
const allowed = new Set([...listSrc[1].matchAll(/"([\w$]+)"/g)].map(m => m[1]));

const files = [];
(function walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith(".js") && !p.endsWith("js/core/events.js")) files.push(p);
  }
})(join(root, "js"));
files.push(join(root, "index.html"));

const ATTR = /\b(?:data-)?on-?(?:click|change|input|keydown|mouseover|mouseout|focus|blur)\s*=\s*\\?(["'])([\s\S]*?)\\?\1/g;
const stripInterp = v => { let prev; do { prev = v; v = v.replace(/\$\{[^{}]*\}/g, "0"); } while (v !== prev); return v; };
const used = new Map();   // name → first place it's used
const note = (name, where) => { if (!used.has(name)) used.set(name, where); };

for (const p of files) {
  // comments mention example handlers that don't exist (only comments that start a line:
  // "image/*" inside an attribute is not a comment)
  const src = readFileSync(p, "utf8").replace(/^\s*\/\*[\s\S]*?\*\//gm, "").replace(/^\s*\/\/.*$/gm, "");
  const where = relative(root, p);
  for (const m of src.matchAll(ATTR)) {
    for (const c of stripInterp(m[2]).matchAll(/(?<![\w.$])([A-Za-z_$][\w$]*)\s*\(/g)) {
      if (c[1] !== "if") note(c[1], where);
    }
  }
  for (const m of src.matchAll(/\bonClick:\s*["']([\w$]+)["']/g)) note(m[1], where);
  // a handler string passed as an argument: f("…", "name('x')")
  for (const m of src.matchAll(/[(,]\s*["']([A-Za-z_$][\w$]*)\((?:'[^']*')?\)["']\s*[,)]/g)) note(m[1], where);
}

const missing = [...used].filter(([n]) => !allowed.has(n));
const unused = [...allowed].filter(n => !used.has(n));
for (const [n, where] of missing) console.log(`MISSING  ${n}  (used in ${where})`);
for (const n of unused) console.log(`unused   ${n}  (allowed but no template calls it)`);
console.log(`${used.size} handlers used, ${allowed.size} allowed, ${missing.length} missing`);
process.exit(missing.length ? 1 : 0);
