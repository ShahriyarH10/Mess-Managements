#!/usr/bin/env node
/* ═══════════════════════════════════════════════
   Export the opt-in receipt photos + corrected labels as a fine-tuning dataset.

   Source: the receipt_training table + private "receipt-training" bucket
           (supabase/receipt-training.sql), filled when users tick
           "Share this photo to help improve scanning" in the Scan receipt window.

   Run (Node 18+, no npm install needed):
     SUPABASE_URL=https://<project>.supabase.co \
     SUPABASE_SERVICE_ROLE_KEY=<service role key> \
     node scripts/export-receipt-dataset.mjs [--out receipt-dataset] [--test 0.15] [--since 2026-01-01] [--keep-empty]

   The service role key bypasses all security: keep it in your shell or a local
   .env, never in the web app or in git.

   Output (re-running only downloads new photos):
     receipt-dataset/
       images/<id>.jpg
       train.jsonl   test.jsonl     one example per line (format below)
       manifest.json                counts, split method, date

   Each line:
     { "id": 12, "image": "images/12.jpg",
       "messages": [ {system}, {user: [image, text]}, {assistant: [text = label JSON]} ],
       "label": {…},                   the corrected receipt (the target)
       "baseline": {…} | null }        what the current AI read first (test.jsonl only),
                                       to compare a fine-tuned model against it
   "messages" uses the chat format Hugging Face TRL / Unsloth expect for
   vision models such as Qwen2.5-VL. The system prompt is read from
   supabase/functions/scan-receipt/index.ts, so training and live use stay identical.
   ═══════════════════════════════════════════════ */
import { mkdir, readFile, writeFile, access } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

/* ── args ── */
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf("--" + name); return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : dflt; };
const flag = (name) => args.includes("--" + name);
const OUT = path.resolve(opt("out", "receipt-dataset"));
const TEST_RATIO = Math.min(0.5, Math.max(0.05, Number(opt("test", "0.15")) || 0.15));
const SINCE = opt("since", "");
const KEEP_EMPTY = flag("keep-empty");     // keep labels with a total but no items

const URL_ = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
if (!URL_ || !KEY) {
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (Dashboard → Settings → API).");
  process.exit(1);
}
if (SINCE && !/^\d{4}-\d{2}-\d{2}$/.test(SINCE)) { console.error("--since must be YYYY-MM-DD"); process.exit(1); }
const headers = { apikey: KEY, Authorization: `Bearer ${KEY}` };

/* ── the live system prompt, read from the Edge Function ── */
async function systemPrompt() {
  const src = await readFile(path.join(root, "supabase/functions/scan-receipt/index.ts"), "utf8");
  const m = /const SYSTEM = `([\s\S]*?)`;/.exec(src);
  if (!m) throw new Error("Couldn't find SYSTEM in supabase/functions/scan-receipt/index.ts");
  return m[1];
}

/* ── data ── */
async function fetchRows() {
  const rows = [];
  for (let offset = 0; ; offset += 1000) {
    const q = new URLSearchParams({ select: "*", order: "id.asc", limit: "1000", offset: String(offset) });
    if (SINCE) q.set("created_at", `gte.${SINCE}`);
    const res = await fetch(`${URL_}/rest/v1/receipt_training?${q}`, { headers });
    if (!res.ok) throw new Error(`Reading receipt_training failed: ${res.status} ${await res.text()}`);
    const page = await res.json();
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

const exists = (p) => access(p).then(() => true, () => false);

async function downloadImage(row) {
  // Both values end up in paths (a local file, a storage URL). scan-receipt only ever
  // writes "<mess id>/<uuid>.jpg" and a numeric id; refuse anything else, so a bad row
  // can't write outside OUT or ask storage for "../" another object.
  if (!/^\d+$/.test(String(row.id)) || !/^[A-Za-z0-9_-]{1,64}\/[0-9a-f-]{36}\.jpg$/.test(String(row.image_path))) {
    console.warn(`  skip #${row.id}: unexpected id or image path`);
    return false;
  }
  const file = path.join(OUT, "images", `${row.id}.jpg`);
  if (await exists(file)) return true;
  const objectPath = String(row.image_path).split("/").map(encodeURIComponent).join("/");
  const res = await fetch(`${URL_}/storage/v1/object/receipt-training/${objectPath}`, { headers });
  if (!res.ok) { console.warn(`  skip #${row.id}: photo missing (${res.status})`); return false; }
  await writeFile(file, Buffer.from(await res.arrayBuffer()));
  return true;
}

/* Deterministic 0..1 from a string (FNV-1a), so the split never changes between runs. */
function unit(s) {
  let h = 0x811c9dc5;
  for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h / 0x100000000;
}

/* Main */
const SYSTEM = await systemPrompt();
await mkdir(path.join(OUT, "images"), { recursive: true });

console.log("Reading receipt_training…");
const all = await fetchRows();
const usable = all.filter(r => KEEP_EMPTY || (Array.isArray(r.label?.items) && r.label.items.length > 0));
console.log(`  ${all.length} shared, ${usable.length} with items${KEEP_EMPTY ? " (or totals)" : ""}`);

// Split by person (who scanned) so one handwriting isn't in both train and test,
// which would make the test score look better than it is. Too few people → split by receipt.
const writers = new Set(usable.map(r => r.member_id));
const byWriter = writers.size >= 5;
const groupOf = (r) => byWriter ? `w:${r.member_id}` : `r:${r.id}`;
// Take groups in a fixed pseudo-random order until the test share is reached,
// so the test set is never empty and doesn't change between runs.
const groupSize = new Map();
usable.forEach(r => groupSize.set(groupOf(r), (groupSize.get(groupOf(r)) || 0) + 1));
const testGroups = new Set();
let testCount = 0;
for (const g of [...groupSize.keys()].sort((a, b) => unit(a) - unit(b))) {
  if (usable.length < 2 || testCount >= usable.length * TEST_RATIO) break;
  testGroups.add(g); testCount += groupSize.get(g);
}
const isTest = (r) => testGroups.has(groupOf(r));

console.log("Downloading photos…");
const train = [], test = [];
let missing = 0, done = 0;
for (const r of usable) {
  if (!(await downloadImage(r))) { missing++; continue; }
  const image = `images/${r.id}.jpg`;
  const day = String(r.created_at || "").slice(0, 10);
  const label = r.label;
  const ex = {
    id: r.id,
    image,
    messages: [
      { role: "system", content: [{ type: "text", text: SYSTEM }] },
      { role: "user", content: [{ type: "image", image }, { type: "text", text: `Today's date is ${day}. Read this receipt.` }] },
      { role: "assistant", content: [{ type: "text", text: JSON.stringify(label) }] },
    ],
    label,
  };
  if (isTest(r)) test.push({ ...ex, baseline: r.model_output ?? null });
  else train.push(ex);
  if (++done % 50 === 0) console.log(`  ${done}/${usable.length}`);
}

const jsonl = (list) => list.map(x => JSON.stringify(x)).join("\n") + (list.length ? "\n" : "");
await writeFile(path.join(OUT, "train.jsonl"), jsonl(train));
await writeFile(path.join(OUT, "test.jsonl"), jsonl(test));
const manifest = {
  exported_at: new Date().toISOString(),
  since: SINCE || null,
  shared: all.length,
  exported: train.length + test.length,
  train: train.length,
  test: test.length,
  photos_missing: missing,
  split: byWriter ? `by person (${writers.size} people)` : "by receipt (fewer than 5 people)",
  test_ratio: TEST_RATIO,
  ai_failed_or_none: usable.filter(r => !r.model_output).length,
};
await writeFile(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

console.log(`\nDone → ${OUT}`);
console.log(`  train ${train.length} · test ${test.length} · split ${manifest.split}${missing ? ` · ${missing} photos missing` : ""}`);
if (train.length + test.length < 300) console.log("  Tip: aim for 300–1,000 receipts before fine-tuning.");
