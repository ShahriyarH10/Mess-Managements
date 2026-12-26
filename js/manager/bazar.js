/* ═══════════════════════════════════════════════
   MANAGER — Utility: prepaid/postpaid bill entry + smart payment tracking
   ═══════════════════════════════════════════════ */

async function renderUtility(el) {
  const n    = new Date();
  const opts = buildMonthOptions(n.getMonth(), n.getFullYear());
  const billField = (id, icon, label) => `
    <div class="field ut-field"><label>${icon} ${label}</label>
      <div class="ml-amt"><span>৳</span><input type="number" class="input" id="${id}" min="0" placeholder="0" data-on-input="updUtilityPreview()"/></div></div>`;

  el.innerHTML = `
  <div class="topbar">
    <div>
      <div class="page-title">Utility Entry</div>
      <div class="page-sub">Enter the month's bills and correct paid totals — record cash in Collect Payment to give a receipt</div>
    </div>
    <div class="topbar-actions"><div class="ut-pick">
      <select class="input" id="ut-month" aria-label="Settlement month" data-on-change="loadUtilityMonth()">${opts.monthOptions}</select>
      <select class="input" id="ut-year" aria-label="Settlement year" data-on-change="loadUtilityMonth()">${opts.yearOptions}</select>
    </div></div>
  </div>
  <div class="content dk">

    <div class="ut-bills">
      <div class="card ut-bill ut-pre">
        <div class="dk-card-title"><span>${ic("calendar")} Prepaid · <span id="ut-pre-label">this month</span></span></div>
        <div class="ut-help">Electricity, gas and WiFi for the <b>selected</b> month.</div>
        <div class="ut-fields">
          ${billField("ut-elec", ic("zap"), "Electricity")}
          ${billField("ut-gas", ic("flame"), "Gas")}
          ${billField("ut-wifi", ic("wifi"), "WiFi")}
        </div>
        <div class="ut-foot">
          <div class="ent-pills"><span class="ent-pill">Total <b id="ut-pre-total">৳0</b></span><span class="ent-pill ent-d">Each <b id="ut-pre-share">৳0</b></span></div>
          <button class="btn btn-primary btn-sm" data-on-click="saveUtilityGroup('prepaid')">Save prepaid</button>
        </div>
      </div>

      <div class="card ut-bill ut-post">
        <div class="dk-card-title"><span>${ic("clock")} Postpaid · <span id="ut-post-label">last month</span></span></div>
        <div class="ut-help">Khala and other costs for the month <b>before</b> it — charged in this settlement.</div>
        <div class="ut-fields ut-fields-2">
          ${billField("ut-khala", ic("cook"), "Khala")}
          ${billField("ut-other", ic("box"), "Other")}
        </div>
        <div class="ut-foot">
          <div class="ent-pills"><span class="ent-pill">Total <b id="ut-post-total">৳0</b></span><span class="ent-pill ent-n">Each <b id="ut-post-share">৳0</b></span></div>
          <button class="btn btn-primary btn-sm" data-on-click="saveUtilityGroup('postpaid')">Save postpaid</button>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="dk-card-title"><span>${ic("card")} Member payments</span></div>
      <div class="ut-help">Each member owes this month's prepaid + last month's postpaid, split equally. Type what someone paid and their status updates itself.</div>

      <div id="ut-summary-bar" style="display:none" class="ut-summary">
        <div class="ent-pills">
          <span class="ent-pill">Each owes <b id="ut-per-head">৳0</b></span>
          <span class="ent-pill ent-d">Prepaid <b id="ut-cur-prepaid">৳0</b></span>
          <span class="ent-pill ent-n">Postpaid <b id="ut-prev-postpaid">৳0</b></span>
          <span class="ent-pill ent-g">Collected <b id="ut-total-collected">৳0</b></span>
        </div>
        <div class="dk-bar ut-progress"><i id="ut-progress" style="width:0%;background:var(--green)"></i></div>
      </div>

      <div id="ut-payment-table">
        <div class="loading"><div class="spinner"></div>Loading…</div>
      </div>

      <div id="ut-payment-actions" style="display:none" class="ent-foot">
        <button class="btn btn-ghost" data-on-click="markAllUtilPaid()">${ic("check")} Mark all fully paid</button>
        <button class="btn btn-primary" data-on-click="saveUtilityPayments()">${ic("save")} Save payments</button>
      </div>
    </div>

    <div class="card">
      <div class="dk-card-title"><span>${ic("clipboard")} Utility history</span></div>
      <div id="ut-history"><div class="loading"><div class="spinner"></div>Loading…</div></div>
    </div>
  </div>`;

  _utMonth = null;
  await loadUtilityMonth();
  await loadUtilHistory();
}

/* The settlement month the page is showing. Set only once that month's data is in the
   boxes, so a save can never write one month's numbers into another. */
let _utMonth = null;

function getPaymentKey() {
  if (_utMonth) return _utMonth;
  const n = new Date();
  return { month: n.getMonth(), year: n.getFullYear(), key: monthKey(n.getFullYear(), n.getMonth()) };
}

/* Prepaid bills belong to the settlement month, postpaid ones to the month before it. */
function getUtilityGroupKey(type) {
  const pick = getPaymentKey();
  return type === "postpaid" ? previousMonth(pick.month, pick.year) : pick;
}

function _pickedUtilityMonth() {
  const m = document.getElementById("ut-month"), y = document.getElementById("ut-year");
  if (!m || !y) return null;
  const month = Number(m.value), year = Number(y.value);
  return { month, year, key: monthKey(year, month) };
}

/* That month's utility record and the one before it. */
function _readUtilityPair(key) {
  const read = k => mustRead(getClient().from("utility_payments").select("*").eq("mess_id", messId()).eq("month_key", k).maybeSingle());
  return Promise.all([read(key), read(previousMonthFromKey(key).key)]);
}

/* One picker drives the whole page: prepaid, postpaid (month before) and payments. */
async function loadUtilityMonth() {
  const pick = _pickedUtilityMonth();
  if (!pick) return;
  let current, previous;
  try { [current, previous] = await _readUtilityPair(pick.key); }
  catch (e) {
    if (_pickedUtilityMonth()?.key !== pick.key) return;
    if (_utMonth) { // put the picker back on the month still shown
      document.getElementById("ut-month").value = String(_utMonth.month);
      document.getElementById("ut-year").value  = String(_utMonth.year);
    }
    toast("Error: " + e.message, "error");
    return;
  }
  if (_pickedUtilityMonth()?.key !== pick.key) return; // another month was picked meanwhile
  _utMonth = pick;
  const fill = (keys, bills) => keys.forEach(k => { const i = document.getElementById("ut-" + k); if (i) i.value = bills?.[k] || ""; });
  fill(["elec", "gas", "wifi"], current?.bills);
  fill(["khala", "other"], previous?.bills);
  document.getElementById("ut-pre-label").textContent  = monthLabelFromKey(pick.key);
  document.getElementById("ut-post-label").textContent = monthLabelFromKey(previousMonthFromKey(pick.key).key);
  updUtilityPreview();
  showUtilityPayments(pick.key, current, previous);
}

function updUtilityPreview() {
  const preTotal  = utilTotalFromBills({
    elec: parseFloat(document.getElementById("ut-elec")?.value || 0),
    gas:  parseFloat(document.getElementById("ut-gas")?.value  || 0),
    wifi: parseFloat(document.getElementById("ut-wifi")?.value || 0),
  }, UTIL_PREPAID_KEYS);
  const postTotal = utilTotalFromBills({
    khala: parseFloat(document.getElementById("ut-khala")?.value || 0),
    other: parseFloat(document.getElementById("ut-other")?.value || 0),
  }, UTIL_POSTPAID_KEYS);
  // Split among who lives here in each bill's own month (see shareCount)
  const preShare  = members.length > 0 ? round2(preTotal  / shareCount(getUtilityGroupKey("prepaid").key))  : 0;
  const postShare = members.length > 0 ? round2(postTotal / shareCount(getUtilityGroupKey("postpaid").key)) : 0;
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = fmtTk(v); };
  set("ut-pre-total",  preTotal);  set("ut-pre-share",  preShare);
  set("ut-post-total", postTotal); set("ut-post-share", postShare);
}

async function saveUtilityGroup(type) {
  if (!requireManager('saveUtilityGroup')) return;
  if (hasNegativeAmount(type === "prepaid" ? ["ut-elec", "ut-gas", "ut-wifi"] : ["ut-khala", "ut-other"])) return;
  if (!_utMonth) { toast("This month hasn't loaded yet", "error"); return; }
  const { month, year, key } = getUtilityGroupKey(type);
  // read the boxes now: the picker could change them while the checks below run
  const typed = {};
  (type === "prepaid" ? ["elec", "gas", "wifi"] : ["khala", "other"])
    .forEach(k => { typed[k] = parseFloat(document.getElementById("ut-" + k)?.value || 0); });
  if (await isMonthLocked(key)) { toast(monthLabelFromKey(key) + " is locked — unlock it first", "error"); return; }
  let rec;
  try { rec = await mustRead(getClient().from("utility_payments").select("*").eq("mess_id", messId()).eq("month_key", key).maybeSingle()); }
  catch (e) { toast("Error: " + e.message, "error"); return; }
  const bills = { ...(rec?.bills || {}), ...typed };
  try {
    await dbUpsertUtility(month, year, key, bills, rec?.payments || {});
    const billKeys = type === "prepaid" ? [["elec", "Electricity"], ["gas", "Gas"], ["wifi", "Wi-Fi"]] : [["khala", "Khala"], ["other", "Other"]];
    const diffs = auditDiffs(billKeys.map(([k, l]) => [l, auditTk(rec?.bills?.[k]), auditTk(bills[k])]));
    if (diffs.length) await logAudit(rec ? "update" : "create", "utility", key, auditLine(`${type === "prepaid" ? "Prepaid" : "Postpaid"} bills ${monthLabelFromKey(key)}`, diffs), { changes: diffs });
    toast(type === "prepaid" ? "Prepaid utility saved" : "Postpaid utility saved for next month settlement", "success");
    await loadUtilityPayments();
    await loadUtilHistory();
  } catch (e) { toast("Error: " + e.message, "error"); }
}

/* ── Payment tracking ──────────────────────────────────────────────────────
   perHead = (current prepaid + previous postpaid) / members
   Manager enters how much a member paid → remaining shown instantly
   ───────────────────────────────────────────────────────────────────────── */
let _utList = []; // members shown in the payments table
let _utPerHead = 0; // module-level so oninput can access it
let _utShareCtx = null; // month + bills, for each member's own share (joined / left mid-year)

function buildUtilPaymentTable(perHead, payments = {}, messCredit = {}) {
  _utPerHead = perHead;
  const wrap = document.getElementById("ut-payment-table");
  const actions = document.getElementById("ut-payment-actions");
  const summary = document.getElementById("ut-summary-bar");
  if (!wrap) return;

  _utList = membersSettling(_utShareCtx?.key || getPaymentKey().key, payments);
  if (!_utList.length) {
    wrap.innerHTML = '<div class="empty">No members in this mess</div>';
    return;
  }

  wrap.innerHTML = `
    <div class="ut-rows">
      <div class="ut-row ut-row-head"><span>Member</span><span>Owes</span><span>Paid</span><span>Status</span><span>Note</span></div>
      ${_utList.map((m, i) => {
        const p       = payments[m.name] || {};
        const credit  = round2(Number(messCredit[m.name] || 0));
        const paid    = Number(p.paid || 0);
        // Carry-forward reduces what the member owes, not what they paid
        const ownShare = _utShareCtx ? utilShareFor(_utShareCtx.key, _utShareCtx.currentUtilRec, _utShareCtx.previousUtilRec, m) : perHead;
        const effectiveDue = round2(Math.max(0, ownShare - credit));
        const status  = p.status || "unpaid";
        const col     = avatarCol(i);
        return `
        <div class="ut-row" id="utr-${m.id}" data-status="${status}">
          <div class="dk-who"><span class="dk-av" style="background:${col.bg};color:${col.fg}">${avFace(m.id, m.name)}</span>${m.name}</div>
          <div class="ut-due"><b>${fmtTk(effectiveDue)}</b>${credit > 0 ? `<div class="dk-mini" style="color:var(--blue)">${ic("undo")} ${fmtTk(credit)} carried</div>` : ""}</div>
          <div class="ml-amt ut-paid"><span>৳</span><input type="number" class="input input-sm" id="up-${m.id}" aria-label="${safeText(m.name)}: paid" value="${paid}" min="0" step="1"
            data-due="${effectiveDue}" data-on-input="onUtilPaidInput('${m.id}', ${effectiveDue})"/></div>
          <select class="input input-sm ut-status" id="ust-${m.id}" aria-label="${safeText(m.name)}: status" data-on-change="utStatusChanged(this)">
            <option value="unpaid" ${status === "unpaid" ? "selected" : ""}>Not paid</option>
            <option value="partial" ${status === "partial" ? "selected" : ""}>Partial</option>
            <option value="paid" ${status === "paid" ? "selected" : ""}>Paid</option>
          </select>
          <input type="text" class="input input-sm ut-note" id="un-${m.id}" aria-label="${safeText(m.name)}: note" placeholder="Note" value="${escapeHtml(p.notes || "")}"/>
        </div>`;
      }).join("")}
    </div>`;

  if (actions)  actions.style.display  = "block";
  if (summary)  summary.style.display  = "block";
  updateSummaryBar(perHead, payments, messCredit);
}

function onUtilPaidInput(memberId, perHead) {
  const paidEl = document.getElementById("up-" + memberId);
  const statEl = document.getElementById("ust-" + memberId);
  if (!paidEl) return;

  const paid = parseFloat(paidEl.value || 0);

  // Auto-set status based on amount
  if (statEl) {
    if (paid <= 0)             statEl.value = "unpaid";
    else if (paid >= perHead)  statEl.value = "paid";
    else                       statEl.value = "partial";
    const row = document.getElementById("utr-" + memberId);
    if (row) row.dataset.status = statEl.value;
  }

  // Update summary totals
  updateSummaryTotals(perHead);
}

function updateSummaryTotals(perHead, messCredit = {}) {
  let totalDue = 0;
  let totalCollected = 0;
  _utList.forEach(m => {
    const credit = round2(Number((messCredit)[m.name] || 0));
    // Read effective due from the input's data-due attribute if available
    const inputEl = document.getElementById("up-" + m.id);
    const effectiveDue = inputEl
      ? round2(parseFloat(inputEl.dataset.due ?? (perHead - credit)))
      : round2(Math.max(0, perHead - credit));
    totalDue       += effectiveDue;
    totalCollected += parseFloat(inputEl?.value || 0);
  });
  totalDue       = round2(totalDue);
  totalCollected = round2(totalCollected);

  const set = (id, v, color) => {
    const el = document.getElementById(id);
    if (el) { el.textContent = fmtTk(v); if (color) el.style.color = color; }
  };
  set("ut-total-collected", totalCollected, "var(--green)");
  const bar = document.getElementById("ut-progress");
  if (bar) bar.style.width = (totalDue > 0 ? Math.min(100, Math.round((totalCollected / totalDue) * 100)) : 0) + "%";
}

function updateSummaryBar(perHead, payments, messCredit = {}) {
  updateSummaryTotals(perHead, messCredit);
}

/* Refresh the payments table after a bill is saved, leaving the bill boxes alone. */
async function loadUtilityPayments() {
  const { key } = getPaymentKey();
  const [current, previous] = await _readUtilityPair(key);
  if (getPaymentKey().key === key) showUtilityPayments(key, current, previous);
}

function showUtilityPayments(key, currentUtilRec, previousUtilRec) {
  const currentPrepaid   = utilTotalFromBills(currentUtilRec?.bills  || {}, UTIL_PREPAID_KEYS);
  const previousPostpaid = utilTotalFromBills(previousUtilRec?.bills || {}, UTIL_POSTPAID_KEYS);
  const totalPayable     = round2(currentPrepaid + previousPostpaid);
  const perHead          = members.length > 0 ? utilShareFor(key, currentUtilRec, previousUtilRec) : 0;
  _utShareCtx = { key, currentUtilRec, previousUtilRec };

  // Update summary bar static values
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = fmtTk(v); };
  set("ut-per-head",       perHead);
  set("ut-cur-prepaid",    currentPrepaid);
  set("ut-prev-postpaid",  previousPostpaid);

  const rawMessCredit   = currentUtilRec?.bills?.mess_credit   || {};
  const rawChangeCredit = currentUtilRec?.bills?.change_credit || {};

  // Merge both credit sources per member into a single credit map
  const messCredit = {};
  members.forEach(m => {
    messCredit[m.name] = round2(
      Number(rawMessCredit[m.name]   || 0) +
      Number(rawChangeCredit[m.name] || 0)
    );
  });

  buildUtilPaymentTable(perHead, currentUtilRec?.payments || {}, messCredit);
}

function markAllUtilPaid() {
  _utList.forEach(m => {
    const paidEl = document.getElementById("up-" + m.id);
    const statEl = document.getElementById("ust-" + m.id);
    if (paidEl) {
      // Use the per-member effective due (after credit deduction) stored in data-due
      const due = parseFloat(paidEl.dataset.due ?? _utPerHead);
      paidEl.value = due;
    }
    if (statEl) { statEl.value = "paid"; utStatusChanged(statEl); }
  });
  updateSummaryTotals(_utPerHead);
}

/* Tint the member row by its status (CSS: .ut-row[data-status]). */
function utStatusChanged(sel) {
  const row = sel && sel.closest(".ut-row");
  if (row) row.dataset.status = sel.value;
}

function saveUtilityPayments() { return runOnce("utility-payments", "saveUtilityPayments()", _saveUtilityPayments); }
async function _saveUtilityPayments() {
  if (!requireManager('saveUtilityPayments')) return;
  if (hasNegativeAmount(_utList.map(m => "up-" + m.id))) return;
  if (!_utMonth) { toast("This month hasn't loaded yet", "error"); return; }
  const { month, year, key } = getPaymentKey();
  // read the rows now: the picker could change them while the checks below run
  const rows = _utList.map(m => ({
    name:   m.name,
    paid:   parseFloat(document.getElementById("up-"  + m.id)?.value || 0),
    status: document.getElementById("ust-" + m.id)?.value || "unpaid",
    notes:  cleanText(document.getElementById("un-"  + m.id)?.value || ""),
  }));
  if (await isMonthLocked(key)) { toast(monthLabelFromKey(key) + " is locked — unlock it first", "error"); return; }
  let rec;
  try { rec = await mustRead(getClient().from("utility_payments").select("*").eq("mess_id", messId()).eq("month_key", key).maybeSingle()); }
  catch (e) { toast("Error: " + e.message, "error"); return; }
  const old = rec?.payments || {};
  const payments = { ...old };
  // keep meal_paid / prev_due_paid written by Collect Payment
  rows.forEach(({ name, ...row }) => { payments[name] = { ...(old[name] || {}), ...row }; });
  try {
    await dbUpsertUtility(month, year, key, rec?.bills || {}, payments);
    // Corrections only — no receipts here; cash is recorded in Collect Payment.
    const diffs = auditDiffs(rows.map(m => [`${auditName(m.name)} paid`, auditTk(old[m.name]?.paid), auditTk(payments[m.name].paid)]));
    if (diffs.length) await logAudit("update", "utility", key, auditLine(`Utility payments ${monthLabelFromKey(key)}`, diffs), { changes: diffs });
    toast("Utility payments saved", "success");
    await loadUtilHistory();
  } catch (e) { toast("Error: " + e.message, "error"); }
}

async function loadUtilHistory() {
  const wrap = document.getElementById("ut-history");
  if (!wrap) return;
  wrap.innerHTML = '<div class="loading"><div class="spinner"></div>Loading…</div>';

  const { data: all } = await getClient().from("utility_payments").select("*").eq("mess_id", messId()).order("month_key", { ascending: false });
  if (!all?.length) { wrap.innerHTML = '<div class="empty">No utility records yet</div>'; return; }

  const map = {};
  all.forEach(r => { map[r.month_key] = r; });

  wrap.innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px">
      ${all.slice(0, 12).map(r => {
        const prev      = previousMonthFromKey(r.month_key);
        const prevRec   = map[prev.key];
        const prepaid   = utilTotalFromBills(r.bills || {},          UTIL_PREPAID_KEYS);
        const postpaid  = utilTotalFromBills(prevRec?.bills || {},   UTIL_POSTPAID_KEYS);
        const total     = round2(prepaid + postpaid);
        const perHead   = members.length > 0 ? utilShareFor(r.month_key, r, prevRec) : 0;
        const payments  = r.payments || {};
        const here      = membersSettling(r.month_key, payments);
        const collected = round2(Object.values(payments).reduce((s, p) => s + Number(p.paid || 0), 0));
        const rate      = total > 0 ? Math.min(100, Math.round((collected / total) * 100)) : 0;

        // Per-member status counts
        const memberStates = here.map(m => (payments[m.name]?.status) || "unpaid");
        const paidCount   = memberStates.filter(s => s === "paid").length;
        const totalCount  = here.length;
        const allPaid     = totalCount > 0 && memberStates.every(s => s === "paid");
        const anyUnpaid   = memberStates.some(s => s === "unpaid");
        const status      = allPaid
          ? "complete"
          : anyUnpaid && paidCount === 0
            ? "pending"
            : "partial";

        const sCfg = {
          complete: { cls: "badge-green", label: ic("check") + " Complete", bar: "var(--green)", border: "rgba(39,174,96,.35)" },
          partial:  { cls: "badge-amber", label: ic("alert") + " Partial",  bar: "var(--amber)", border: "rgba(243,156,18,.35)" },
          pending:  { cls: "badge-red",   label: ic("clock") + " Pending",  bar: "var(--red)",   border: "rgba(231,76,60,.35)"  },
        }[status];

        const unpaidNames = here.filter(m => (payments[m.name]?.status || "unpaid") !== "paid").map(m => m.name);
        const dueList = unpaidNames.length === 0
          ? '<span style="color:var(--green);font-weight:600">All cleared</span>'
          : `<span style="color:var(--text2)">Pending: ${unpaidNames.slice(0,3).join(", ")}${unpaidNames.length>3?` +${unpaidNames.length-3}`:""}</span>`;

        return `
          <div class="profile-card" style="
            padding:14px 14px 12px;
            border:1px solid ${sCfg.border};
            display:flex;flex-direction:column;gap:10px
          ">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
              <div>
                <div style="font-family:var(--font-serif);font-size:17px;font-weight:700;line-height:1.1">
                  ${monthLabelFromKey(r.month_key)}
                </div>
                <div style="font-size:11px;color:var(--text3);margin-top:2px">
                  postpaid from ${monthLabelFromKey(prev.key)}
                </div>
              </div>
              <span class="badge ${sCfg.cls}" style="font-size:10px;white-space:nowrap">${sCfg.label}</span>
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <div style="background:var(--bg3);border-radius:6px;padding:7px 9px">
                <div style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:.5px">${ic("calendar")} Prepaid</div>
                <div style="font-size:14px;font-weight:700;margin-top:1px">${fmtTk(prepaid)}</div>
              </div>
              <div style="background:var(--bg3);border-radius:6px;padding:7px 9px">
                <div style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:.5px">${ic("clock")} Postpaid</div>
                <div style="font-size:14px;font-weight:700;margin-top:1px">${fmtTk(postpaid)}</div>
              </div>
              <div style="background:var(--bg3);border-radius:6px;padding:7px 9px">
                <div style="font-size:10px;color:var(--text3);text-transform:uppercase;letter-spacing:.5px">Total payable</div>
                <div style="font-size:14px;font-weight:700;margin-top:1px">${fmtTk(total)}</div>
                <div style="font-size:10px;color:var(--text3)">${fmtTk(perHead)} per member</div>
              </div>
              <div style="background:var(--bg3);border-radius:6px;padding:7px 9px">
                <div style="font-size:10px;color:var(--green);text-transform:uppercase;letter-spacing:.5px">Collected</div>
                <div style="font-size:14px;font-weight:700;margin-top:1px;color:var(--green)">${fmtTk(collected)}</div>
                <div style="font-size:10px;color:var(--text3)">${paidCount}/${totalCount} done</div>
              </div>
            </div>

            <div>
              <div style="display:flex;justify-content:space-between;font-size:10px;color:var(--text3);margin-bottom:3px">
                <span>Collection rate</span><span><b style="color:var(--text2)">${rate}%</b></span>
              </div>
              <div style="height:6px;background:var(--bg3);border-radius:99px;overflow:hidden">
                <div style="height:100%;width:${rate}%;background:${sCfg.bar};transition:width .4s"></div>
              </div>
            </div>

            <div style="font-size:11px;line-height:1.4">
              ${dueList}
            </div>
          </div>`;
      }).join("")}
    </div>`;
}
