/* ═══════════════════════════════════════════════
   CORE — Bazar receipt scan (manager Bazar Entry + member Bazar Log)

   Photo → the scan-receipt Edge Function reads it (AI) → review modal where
   every value can be edited → save adds to (or replaces) one member's bazar
   amount for that day. Nothing is saved until the user presses Save.
   Sandbox (#/demo): no network, a sample reading is shown instead.
   The photo is stored only if the user ticks "Share this photo…" (off by
   default): it then goes, with the corrected details, to a private training
   set (supabase/receipt-training.sql) for fine-tuning a Bangla receipt model.
   ═══════════════════════════════════════════════ */

let _bzs = null;   // state of the open review modal

const BZS_MAX_SIDE = 1600;          // px. Enough for small receipt print, keeps upload ≈ 300 KB

/* The button both pages render. ctx: "mgr" (Bazar Entry) or "me" (member's Bazar Log).
   A <label> opens the file picker natively, so no click handler is needed. */
function bazarScanButton(ctx) {
  return `<label class="btn btn-ghost btn-sm bzs-btn" title="Read a bazar receipt or list from a photo">
    ${ic("camera")} Scan receipt
    <input type="file" accept="image/jpeg,image/png,image/webp,image/*" class="sr-only" data-on-change="onBazarReceiptPicked(this, '${ctx === "mgr" ? "mgr" : "me"}')"/>
  </label>`;
}

/* Shown under the button, before a photo is picked: on Google's free tier photos may be
   used by Google. Not in the sandbox, where the photo never leaves the browser. */
function bazarScanNotice() {
  if (MM_MODE === "demo") return "";
  return `<div class="bzs-tip">${ic("info")} Photos are read by Google and may be used to improve its products. Hide names and phone numbers.</div>`;
}

async function onBazarReceiptPicked(input, ctx) {
  const file = input?.files?.[0];
  if (input) input.value = "";             // so picking the same photo again still fires
  if (!file) return;

  const pageDate = document.getElementById(ctx === "mgr" ? "bazar-date" : "my-bazar-date")?.value || today();
  let photo;
  try { photo = await _bzsPreparePhoto(file); }
  catch (e) { toast(e.message, "error"); return; }

  const me = ctx === "me" ? await getMe() : null;
  _bzs = {
    ctx, photo, pageDate,
    memberId: ctx === "me" ? me?.id || "" : "",
    items: [], printedTotal: 0, shop: "", date: pageDate, dateFromReceipt: false,
    confidence: "", notes: "", amountEdited: false, mode: "add", failed: "", scanId: Date.now(),
    aiReading: null, aiDate: "", datePrefilled: false,
  };
  _bzsRenderLoading();
  openModal();

  const scanId = _bzs.scanId;
  let result;
  try { result = await _bzsScan(photo); }
  catch (e) { result = { error: e.message || "Couldn't read the receipt" }; }
  // modal closed (Cancel or backdrop) or another photo picked meanwhile
  if (!_bzs || _bzs.scanId !== scanId || !document.getElementById("modal-bg")?.classList.contains("open")) return;

  if (result.error) {
    _bzs.failed = result.error;
  } else {
    _bzsApplyReading(result.receipt || {});
  }
  _bzsRenderReview();
}

/* Downscale + re-encode to JPEG (also turns HEIC/PNG into something the API accepts).
   Returns { dataUrl, b64 }. A data: URL because the CSP allows data: images, not blob:. */
function _bzsPreparePhoto(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type || "image/")) return reject(new Error("Choose a photo of the receipt (JPG, PNG or WebP)"));
    if (file.size > 20 * 1024 * 1024) return reject(new Error("That photo is too large (max 20 MB)"));
    const fr = new FileReader();
    fr.onerror = () => reject(new Error("Couldn't read that file"));
    fr.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("This photo format isn't supported here. Try a JPG or PNG"));
      img.onload = () => {
        const scale = Math.min(1, BZS_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * scale)), h = Math.max(1, Math.round(img.naturalHeight * scale));
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        const g = c.getContext("2d");
        g.imageSmoothingQuality = "high";
        g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);
        g.drawImage(img, 0, 0, w, h);
        let q = 0.85, url = c.toDataURL("image/jpeg", q);
        while (url.length > 1_500_000 && q > 0.45) { q -= 0.1; url = c.toDataURL("image/jpeg", q); }
        resolve({ dataUrl: url, b64: url.slice(url.indexOf(",") + 1) });
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}

/* Live → Edge Function. Demo → a sample reading, never the network. */
async function _bzsScan(photo) {
  if (MM_MODE === "demo") {
    await new Promise(r => setTimeout(r, 1100));
    return { receipt: {
      is_receipt: true, date: today(), shop: "Karwan Bazar",
      items: [
        { name: "চাল মিনিকেট (Miniket rice)", quantity: "5 kg", price: 380 },
        { name: "আলু (Potato)", quantity: "2 kg", price: 70 },
        { name: "পেঁয়াজ (Onion)", quantity: "1 kg", price: 110 },
        { name: "রুই মাছ (Rui fish)", quantity: "1 kg", price: 350 },
        { name: "ডিম (Eggs)", quantity: "12 pcs", price: 150 },
        { name: "সয়াবিন তেল (Soybean oil)", quantity: "1 L", price: 185 },
      ],
      printed_total: 1245, confidence: "high",
      notes: "Sandbox: this is a sample reading. In the real app your photo is read automatically.",
    } };
  }
  const token = await getAccessToken();
  if (!token) return { error: "Sign out and sign in again to use receipt scanning" };
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/scan-receipt`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` },
      body: JSON.stringify({ image: photo.b64, mediaType: "image/jpeg", today: today() }),
    });
  } catch (_) {
    return { error: "No connection. Check your internet and try again" };
  }
  if (res.status === 404) return { error: "Receipt scanning isn't set up on the server yet" };
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) return { error: data.error || "Couldn't read the receipt" };
  return data;
}

/* Turn the untrusted AI reading into clean form state. */
function _bzsApplyReading(r) {
  const num = v => { const n = Number(v); return Number.isFinite(n) ? round2(n) : 0; };
  _bzs.aiReading = r;                      // kept as-is for the training set (cleaned by the server)
  if (r.is_receipt === false) {
    _bzs.failed = "This doesn't look like a receipt or bazar list. You can still enter the amount by hand";
    return;
  }
  _bzs.items = (Array.isArray(r.items) ? r.items : []).slice(0, 80).map(it => ({
    name: cleanText(it?.name).slice(0, 80),
    qty: cleanText(it?.quantity).slice(0, 24),
    price: num(it?.price),
  })).filter(it => it.name || it.price);
  _bzs.printedTotal = Math.max(0, num(r.printed_total));
  _bzs.shop = cleanText(r.shop).slice(0, 60);
  _bzs.confidence = ["high", "medium", "low"].includes(r.confidence) ? r.confidence : "";
  _bzs.notes = cleanText(r.notes).slice(0, 240);

  // Use the receipt's date only when it's believable: valid, not in the future, within ~2 months.
  const d = String(r.date || "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(new Date(d + "T00:00:00"))) {
    _bzs.aiDate = d;
    const age = (new Date(today() + "T00:00:00") - new Date(d + "T00:00:00")) / 86400000;
    if (age >= 0 && age <= 62) { _bzs.date = d; _bzs.datePrefilled = true; _bzs.dateFromReceipt = d !== _bzs.pageDate; }
  }
}

const _bzsItemsSum = () => round2((_bzs?.items || []).reduce((s, it) => s + (Number(it.price) || 0), 0));

/* What to save by default: the printed total when there is one, else the items' sum. */
function _bzsSuggestedAmount() {
  return _bzs.printedTotal > 0 ? _bzs.printedTotal : Math.max(0, _bzsItemsSum());
}

function _bzsRenderLoading() {
  document.getElementById("modal-content").innerHTML = `
    <div class="modal-title">${ic("receipt")} Reading receipt…</div>
    <div class="modal-sub">This takes a few seconds. You'll check everything before it's saved.</div>
    <div class="bzs-loading">
      <img class="bzs-thumb" src="${_bzs.photo.dataUrl}" alt="Receipt photo"/>
      <div class="loading"><div class="spinner"></div>Finding items and total…</div>
    </div>
    <div class="modal-footer"><button class="btn btn-ghost" data-on-click="closeBazarScan()">Cancel</button></div>`;
}

function _bzsRenderReview() {
  const s = _bzs, mgr = s.ctx === "mgr";
  const conf = { high: ["badge-green", "Clear read"], medium: ["badge-amber", "Check the values"], low: ["badge-red", "Hard to read, check carefully"] }[s.confidence];
  const amount = _bzsSuggestedAmount();

  const m = document.getElementById("modal-content");
  m.innerHTML = `
    <div class="modal-title">${ic("receipt")} Check the receipt</div>
    <div class="modal-sub">${s.failed
      ? "Couldn't read it automatically. Add the items or just the amount by hand."
      : "Here's what was read from the photo. Fix anything that's wrong, then save."}</div>

    <div class="bzs-wrap">
      <div class="bzs-photo">
        <img class="bzs-thumb" src="${s.photo.dataUrl}" alt="Receipt photo"/>
        ${conf ? `<span class="badge ${conf[0]}">${conf[1]}</span>` : ""}
        ${s.notes ? `<div class="bzs-note">${ic("info")} ${escapeHtml(s.notes)}</div>` : ""}
        ${s.failed ? `<div class="bzs-note bzs-err">${ic("alert")} ${escapeHtml(s.failed)}</div>` : ""}
      </div>

      <div class="bzs-form">
        <div class="bzs-items-head"><span>Item</span><span>Qty</span><span>৳ Price</span><span></span></div>
        <div id="bzs-items"></div>
        <button class="btn btn-ghost btn-sm" data-on-click="bzsAddItem()">${ic("plus")} Add item</button>

        <div class="bzs-totals">
          <div>Items add up to <b id="bzs-sum">${fmtTk(_bzsItemsSum())}</b></div>
          <div class="field bzs-printed"><label>Receipt total</label>
            <div class="ml-amt"><span>৳</span><input type="number" class="input input-sm" id="bzs-printed" min="0" step="any" value="${s.printedTotal || ""}" placeholder="0" data-on-input="bzsPrintedEdit(this.value)"/></div>
          </div>
        </div>
        <div id="bzs-mismatch"></div>

        <div class="bzs-grid2">
          <div class="field"><label>Date</label>
            <input type="date" class="input" id="bzs-date" value="${escapeHtml(s.date)}" max="${today()}" data-on-change="bzsRefreshExisting()"/>
            ${s.dateFromReceipt ? `<div class="bzs-hint">Taken from the receipt</div>` : ""}
          </div>
          <div class="field"><label>${mgr ? "Who paid" : "Member"}</label>
            ${mgr
              ? `<select class="input" id="bzs-member" data-on-change="bzsRefreshExisting()">
                  <option value="">Choose member…</option>
                  ${membersOn(today()).map(x => `<option value="${escapeHtml(x.id)}">${escapeHtml(MemberKeys.unescape(x.name))}</option>`).join("")}
                </select>`
              : `<input class="input" value="${escapeHtml(MemberKeys.unescape(memberById(s.memberId)?.name || currentUser?.name || ""))}" disabled/>`}
          </div>
        </div>

        <div class="field"><label>Shop <span style="color:var(--text3);font-weight:400">(optional)</span></label>
          <input type="text" class="input" id="bzs-shop" maxlength="60" value="${escapeHtml(s.shop)}" placeholder="e.g. Karwan Bazar" data-on-input="bzsShopEdit(this.value)"/></div>

        <div class="field"><label>Amount to save</label>
          <div class="ml-amt bzs-amount"><span>৳</span><input type="number" class="input" id="bzs-amount" min="0" step="any" value="${amount || ""}" placeholder="0" data-on-input="bzsAmountEdit()"/></div>
        </div>

        <div class="bzs-mode" role="radiogroup" aria-label="How to save">
          <label><input type="radio" name="bzs-mode" value="add" ${s.mode === "add" ? "checked" : ""} data-on-change="bzsSetMode(this.value)"/> Add to that day's bazar</label>
          <label><input type="radio" name="bzs-mode" value="replace" ${s.mode === "replace" ? "checked" : ""} data-on-change="bzsSetMode(this.value)"/> Replace that day's bazar</label>
        </div>
        <div id="bzs-existing" class="bzs-existing"></div>

        ${mgr ? "" : `<div class="field"><label>Note <span style="color:var(--text3);font-weight:400">(optional, sent to the manager)</span></label>
          <input type="text" class="input" id="bzs-note" maxlength="140" value="${escapeHtml(_bzsDefaultNote())}"/></div>`}
      </div>
    </div>

    <label class="bzs-share">
      <input type="checkbox" id="bzs-share" ${_bzsShareDefault() ? "checked" : ""} data-on-change="bzsShareToggle(this.checked)"/>
      <span><b>Share this photo to help improve scanning</b>
        <span class="bzs-share-sub">The photo and the corrected details are kept privately to train a better reader for Bangla receipts and handwriting. Leave this off if the photo shows a phone number, address or anything else you'd rather keep private.</span></span>
    </label>

    <div class="modal-footer">
      <button class="btn btn-ghost" data-on-click="closeBazarScan()">Cancel</button>
      <button class="btn btn-primary" data-on-click="saveBazarScan()">${ic("check")} Save bazar</button>
    </div>`;
  _bzsRenderItems();
  bzsRefreshExisting();
}

function _bzsDefaultNote() {
  const n = _bzs.items.length;
  return n || _bzs.shop ? `Receipt${_bzs.shop ? " from " + _bzs.shop : ""}${n ? ` · ${n} item${n === 1 ? "" : "s"}` : ""}` : "";
}

/* Opt-in to the training set: off by default, remembered per device. */
const BZS_SHARE_KEY = "mm_bzs_share";
function _bzsShareDefault() { try { return localStorage.getItem(BZS_SHARE_KEY) === "1"; } catch (_) { return false; } }
function bzsShareToggle(on) { try { localStorage.setItem(BZS_SHARE_KEY, on ? "1" : "0"); } catch (_) { /* private mode */ } }
function bzsShopEdit(v) { if (_bzs) _bzs.shop = cleanText(v).slice(0, 60); }

/* The corrected details, in the same shape the reader returns. This is the training label. */
function _bzsLabel(chosenDate) {
  const s = _bzs;
  return {
    is_receipt: true,
    // Only a date that was on the receipt belongs in the label. If the reader found one and
    // it was put in the date box, what the user left there is the corrected receipt date.
    date: !s.aiDate ? "" : s.datePrefilled ? chosenDate : s.aiDate,
    shop: s.shop,
    items: s.items.filter(it => it.name || it.price).map(it => ({ name: it.name, quantity: it.qty, price: it.price })),
    printed_total: s.printedTotal,
  };
}

/* Upload after a successful save. Never blocks or undoes the save. */
async function _bzsContribute(payload) {
  if (MM_MODE === "demo") return;              // sandbox: nothing leaves the browser
  const token = await getAccessToken();
  if (!token) return;
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/scan-receipt`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: "contribute", ...payload }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) throw new Error(data.error || "Couldn't share the photo");
  } catch (e) {
    toast("Bazar saved, but the photo wasn't shared: " + e.message, "error");
  }
}

/* Rows reference items by index only. Untrusted text goes into value="" escaped, never into a handler. */
function _bzsRenderItems() {
  const wrap = document.getElementById("bzs-items");
  if (!wrap) return;
  wrap.innerHTML = _bzs.items.length ? _bzs.items.map((it, i) => `
    <div class="bzs-item">
      <input class="input input-sm" value="${escapeHtml(it.name)}" placeholder="Item" maxlength="80" aria-label="Item name" data-i="${i}" data-f="name" data-on-input="bzsItemEdit(this)"/>
      <input class="input input-sm" value="${escapeHtml(it.qty)}" placeholder="—" maxlength="24" aria-label="Quantity" data-i="${i}" data-f="qty" data-on-input="bzsItemEdit(this)"/>
      <input class="input input-sm" type="number" step="any" value="${it.price || ""}" placeholder="0" aria-label="Price" data-i="${i}" data-f="price" data-on-input="bzsItemEdit(this)"/>
      <button class="btn btn-ghost btn-sm btn-icon" data-on-click="bzsRemoveItem(${i})" title="Remove item" aria-label="Remove item">${ic("x")}</button>
    </div>`).join("")
    : `<div class="bzs-empty">No items. Add them, or just type the amount below.</div>`;
  _bzsUpdateTotals();
}

function bzsItemEdit(el) {
  const it = _bzs?.items[Number(el.dataset.i)];
  if (!it) return;
  if (el.dataset.f === "price") it.price = round2(parseFloat(el.value) || 0);
  else it[el.dataset.f] = cleanText(el.value);
  if (el.dataset.f === "price") _bzsUpdateTotals();
}
function bzsAddItem() {
  if (!_bzs) return;
  _bzs.items.push({ name: "", qty: "", price: 0 });
  _bzsRenderItems();
  const rows = document.querySelectorAll("#bzs-items .bzs-item input");
  rows[rows.length - 3]?.focus();
}
function bzsRemoveItem(i) {
  if (!_bzs) return;
  _bzs.items.splice(i, 1);
  _bzsRenderItems();
}
function bzsPrintedEdit(v) {
  if (!_bzs) return;
  _bzs.printedTotal = Math.max(0, round2(parseFloat(v) || 0));
  _bzsUpdateTotals();
}
function bzsAmountEdit() { if (_bzs) { _bzs.amountEdited = true; _bzsUpdateTotals(); } }
function bzsSetMode(v) { if (_bzs) { _bzs.mode = v === "replace" ? "replace" : "add"; bzsRefreshExisting(); } }
function bzsUseAmount(which) {
  if (!_bzs) return;
  const amt = document.getElementById("bzs-amount");
  if (amt) amt.value = which === "sum" ? Math.max(0, _bzsItemsSum()) : _bzs.printedTotal;
  _bzs.amountEdited = true;
  _bzsUpdateTotals();
}

/* Keeps the items' sum, the mismatch warning and (until edited by hand) the amount in step. */
function _bzsUpdateTotals() {
  if (!_bzs) return;
  const sum = _bzsItemsSum(), printed = _bzs.printedTotal;
  const sumEl = document.getElementById("bzs-sum");
  if (sumEl) sumEl.textContent = fmtTk(sum);
  const amt = document.getElementById("bzs-amount");
  if (amt && !_bzs.amountEdited) amt.value = _bzsSuggestedAmount() || "";
  const mm = document.getElementById("bzs-mismatch");
  if (mm) {
    const cur = round2(parseFloat(amt?.value) || 0);
    mm.innerHTML = printed > 0 && _bzs.items.length && Math.abs(sum - printed) >= 1
      ? `<div class="bzs-warn">${ic("alert")}<span>Items add up to <b>${fmtTk(sum)}</b> but the receipt says <b>${fmtTk(printed)}</b>. Check for a missed line or discount.</span>
          <span class="bzs-warn-act">
            ${cur !== printed ? `<button class="btn btn-ghost btn-sm" data-on-click="bzsUseAmount('printed')">Save ${fmtTk(printed)}</button>` : ""}
            ${cur !== sum && sum > 0 ? `<button class="btn btn-ghost btn-sm" data-on-click="bzsUseAmount('sum')">Save ${fmtTk(sum)}</button>` : ""}
          </span></div>`
      : "";
  }
  bzsRefreshExisting();
}

function _bzsTarget() {
  const id = _bzs?.ctx === "mgr" ? document.getElementById("bzs-member")?.value : _bzs?.memberId;
  return id ? memberById(id) : null;
}

/* Shows what's already logged for that member + day, and what it will become. */
let _bzsExistingSeq = 0;
async function bzsRefreshExisting() {
  const box = document.getElementById("bzs-existing");
  if (!box || !_bzs) return;
  const date = document.getElementById("bzs-date")?.value;
  const who = _bzsTarget();
  const amount = round2(parseFloat(document.getElementById("bzs-amount")?.value) || 0);
  if (!date || !who) { box.innerHTML = _bzs.ctx === "mgr" && !who ? `<span class="bzs-hint">Choose who paid to see their bazar for that day.</span>` : ""; return; }
  // Cached per member + day: this runs on every keystroke in the amount fields.
  const key = date + "|" + who.id;
  let old = _bzs.existingCache?.[key];
  if (old === undefined) {
    const seq = ++_bzsExistingSeq;
    old = 0;
    try {
      const { data } = await getClient().from("bazar").select("bazar").eq("mess_id", messId()).eq("date", date).maybeSingle();
      old = round2(Number(data?.bazar?.[who.name] || 0));
      if (_bzs) (_bzs.existingCache ||= {})[key] = old;
    } catch (_) { /* preview only */ }
    if (seq !== _bzsExistingSeq || !_bzs || !document.getElementById("bzs-existing")) return;
  }
  const after = _bzs.mode === "add" ? round2(old + amount) : amount;
  const name = escapeHtml(MemberKeys.unescape(who.name).split(" ")[0]);
  box.innerHTML = old > 0
    ? `${name} already has <b>${fmtTk(old)}</b> on ${escapeHtml(_bzsNiceDate(date))}. After saving: <b>${fmtTk(after)}</b>${_bzs.mode === "replace" ? " (replaced)" : ""}.`
    : `Nothing logged for ${name} on ${escapeHtml(_bzsNiceDate(date))} yet. After saving: <b>${fmtTk(after)}</b>.`;
}
function _bzsNiceDate(d) {
  const [y, m, dd] = String(d).split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, dd || 1);
  return isNaN(dt) ? d : dt.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

function closeBazarScan() {
  _bzs = null;
  closeModal();
}

function saveBazarScan() { return runOnce("bazar-scan", "saveBazarScan()", _saveBazarScan); }
async function _saveBazarScan() {
  if (!_bzs) return;
  const s = _bzs, mgr = s.ctx === "mgr";
  if (mgr && !requireManager("saveBazar")) return;

  const date = document.getElementById("bzs-date")?.value;
  const amount = round2(parseFloat(document.getElementById("bzs-amount")?.value) || 0);
  const who = mgr ? _bzsTarget() : await getMe();
  if (!date) { toast("Pick the date of this bazar", "error"); return; }
  if (date > today()) { toast("The date can't be in the future", "error"); return; }
  if (!who) { toast(mgr ? "Choose who paid for this bazar" : "Profile not found", "error"); return; }
  if (!(amount > 0)) { toast("Enter the amount to save", "error"); return; }
  if (!(await ensureMonthOpen(date))) return;

  const items = s.items.filter(it => it.name || it.price).map(it => ({ name: it.name, qty: it.qty, price: it.price }));
  try {
    const existing = await mustRead(getClient().from("bazar").select("bazar").eq("mess_id", messId()).eq("date", date).maybeSingle());
    const merged = { ...(existing?.bazar || {}) };
    const oldAmt = round2(Number(merged[who.name] || 0));
    const newAmt = s.mode === "add" ? round2(oldAmt + amount) : amount;
    merged[who.name] = newAmt;
    await dbUpsertBazar(date, merged);

    const src = `from receipt${s.shop ? " (" + s.shop + ")" : ""}`;
    await logAudit(existing ? "update" : "create", "bazar", date,
      `${mgr ? "Bazar" : "Own bazar"} ${auditName(who.name)} ${date}: ${auditTk(oldAmt)} → ${auditTk(newAmt)} ${src}`,
      { source: "receipt", mode: s.mode, amount, shop: s.shop, printed_total: s.printedTotal, items });

    if (!mgr) {
      const note = cleanText(document.getElementById("bzs-note")?.value || "").slice(0, 140);
      await notifyManagerUpdate("bazar_update", date, { member: who.name, amount: newAmt, source: "receipt", added: amount }, note);
    }

    const share = !!document.getElementById("bzs-share")?.checked;
    const contribution = share ? {
      image: s.photo.b64,
      label: _bzsLabel(date),
      model_output: s.aiReading,
      meta: { amount, mode: s.mode, scan_failed: !!s.failed && !s.aiReading },
    } : null;

    closeBazarScan();
    if (mgr) {
      // Reload the grid on that day: otherwise a later "Save bazar" with stale values would undo this.
      const d = document.getElementById("bazar-date");
      if (d) { d.value = date; await loadBazarDate(); }
      refreshBazarLists();
    } else {
      setTimeout(() => navigate("my-bazar"), 350);
    }
    toast(`${fmtTk(amount)} ${s.mode === "add" ? "added" : "saved"} for ${MemberKeys.unescape(who.name).split(" ")[0]} on ${_bzsNiceDate(date)}${mgr ? "" : ". Manager notified"}${share ? ". Thanks for sharing the photo" : ""}`, "success");
    if (contribution) _bzsContribute(contribution);   // in the background
  } catch (e) {
    toast("Error: " + e.message, "error");
  }
}
