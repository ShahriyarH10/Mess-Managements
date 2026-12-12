/* MANAGER — Collect: reversing receipts and removing duplicate receipts (split from collect.js) */
/* ═════════════════════════════════════════════════════════════════
   Return Amount — one section per member, merging two old sources:
     • overpaid change (bills.pending_change)  → carried as change_credit
     • negative settlement the mess owes (netPayable < 0) → carried as mess_credit
   The manager types one cash figure; it fills the overpaid change first,
   then the negative balance, and whatever is left of either carries forward.
   ═════════════════════════════════════════════════════════════════ */

/* Money the mess still has to return to this member, split by source.
   Amounts already carried to next month are a separate committed credit —
   reported for context, never re-resolved or netted against here. The
   "negative balance" is taken AFTER old unpaid dues (prevDue), so a member who
   still owes from before never shows up as owed money. */
function returnAmountsFor(r) {
  const changeRemaining = round2(Math.max(0, round2(r.pendingChange || 0)));
  const netAfterDues    = round2(Number(r.netPayable || 0) + Number(r.prevDue || 0));
  const settlementOwed  = round2(Math.abs(Math.min(0, netAfterDues)));
  const owesRemaining   = round2(Math.max(0, settlementOwed - round2(r.existingCarryCredit || 0)));
  return {
    changeRemaining,
    owesRemaining,
    settlementOwed,
    alreadyCarried: round2(round2(r.existingChangeCredit || 0) + round2(r.existingCarryCredit || 0)),
    total: round2(changeRemaining + owesRemaining),
  };
}

/* ── Reversing a receipt ───────────────────────────────────────────────────
   Two entry points share one exact undo (doReverseCollection):
     • ✕ on a Return Amount card — the payment that overpaid;
     • Reverse in "Receipts this month" — any wrongly entered payment.
   The receipt's stored split is subtracted from utility_payments / rent and its
   change from pending_change; other payments are left untouched. The receipt is
   kept, marked "reversed", so the member still sees it.
   Rules (_reverseCheck): any order is fine — each receipt only takes back its
   own parts, and totals are plain sums — but every total it takes back from must
   still hold at least that much (not lowered by hand since), and its change /
   negative balance must not have been handed back or carried forward yet. */
const _reverseBusy = new Set();

/* How far this receipt pushed the member's balance below zero ("Negative balance
   owed") — money that went into rent / utility beyond what was actually due.
   The "before" balance is rebuilt as still_due + allocated: still_due is set when
   the money is applied, while a member's due_at_submit is from when they sent the
   request and may be stale by the time a manager confirms it. Old receipts without
   still_due fall back to due_at_submit. */
function _receiptNegExcess(p) {
  const sp = p.split || {};
  const allocated = round2(Number(p.amount || 0) - Number(sp.change || 0));
  const hasAfter  = p.still_due != null;
  const before    = hasAfter ? round2(Number(p.still_due) + allocated) : Number(p.due_at_submit || 0);
  const after     = hasAfter ? Number(p.still_due) : round2(before - allocated);
  return round2(Math.max(0, Math.max(0, -after) - Math.max(0, -before)));
}

/* Can receipt p be reversed now? `list` = this mess's confirmed receipts (any
   order), r = the member's Collect row for p's month. Resolves { ok, reason }. */
function _reverseCheck(p, list, r) {
  if (!p || p.status !== "confirmed") return { ok: false, reason: "Already reversed." };
  if (!p.split) return { ok: false, reason: "Saved before receipts stored their split — correct it on the Utility / Room Rent pages." };
  if (!r) return { ok: false, reason: "This member is no longer in the mess — correct it on the Utility / Room Rent pages." };
  const short = _reverseShortfall(p.split, {
    rent: r.rentPaid, util: r.utilPaid, meal: r.mealPaid, prev: r.prevDuePaid,
  });
  if (short) return { ok: false, reason: short };
  const { changeRemaining, owesRemaining } = returnAmountsFor(r);
  const change = Number(p.split.change || 0), neg = _receiptNegExcess(p);
  if (change > changeRemaining + 0.01)
    return { ok: false, reason: `Its ${fmtTk(change)} change was already handed back or carried forward.` };
  if (neg > owesRemaining + 0.01)
    return { ok: false, reason: `Its ${fmtTk(neg)} negative balance was already handed back or carried forward.` };
  return { ok: true, reason: "" };
}

/* Every paid total a receipt takes back from must still hold at least its part,
   or undoing it would push that total below zero (it was lowered by hand, e.g.
   on the Room Rent / Utility page, after this payment). Resolves a reason or "". */
function _reverseShortfall(sp, have) {
  const parts = [
    ["allocRent",    "rent",  "Rent paid",              "Room Rent page"],
    ["allocUtil",    "util",  "Utility paid",           "Utility page"],
    ["allocMeal",    "meal",  "Meal paid",              null],
    ["allocPrevDue", "prev",  "Previous-due paid",      null],
  ];
  for (const [k, h, label, where] of parts) {
    const need = round2(Number(sp?.[k] || 0)), got = round2(Number(have[h] || 0));
    if (need > 0.01 && got < need - 0.01)
      return `${label} is now ${fmtTk(got)}, less than the ${fmtTk(need)} this receipt added — it was lowered by hand${where ? " on the " + where : ""} after this payment. Raise it back by ${fmtTk(round2(need - got))} first, or leave this receipt as it is.`;
  }
  return "";
}

/* ✕ on a Return Amount card: the member's newest receipt this month, if it is the
   one that overpaid (change and/or negative balance) and can still be undone. */
function _reversibleFor(list, key, r) {
  const own = list.filter(p => p.month_key === key && p.status === "confirmed")
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const p = own[0];
  if (!p?.split) return null;
  if (Number(p.split.change || 0) <= 0.01 && _receiptNegExcess(p) <= 0.01) return null;
  return _reverseCheck(p, own, r).ok ? p : null;
}

async function reverseReturnCard(memberId) {
  if (!requireManager("reverseReturnCard")) return;
  const ctx = _collectCtx, r = ctx?.perMember[memberId], m = memberById(memberId);
  if (!r || !m) return;
  let p;
  try {
    const list = await dbGetMemberPayments({ memberId, status: "confirmed", limit: 100 });
    p = _reversibleFor(list, ctx.key, r);
  } catch (e) { toast("Could not load receipts: " + e.message, "error"); return; }
  if (!p) {
    toast("No saved collection to reverse — this balance was not created by a stored receipt (or was already returned / carried). Correct it on the Utility / Room Rent pages.", "error");
    return;
  }
  _confirmReverse(p, m);
}

/* Reverse button in "Receipts this month" — any confirmed receipt of this month. */
function reverseReceipt(id) {
  if (!requireManager("reverseReceipt")) return;
  const ctx = _collectCtx, list = ctx?.receipts || [];
  const p = list.find(x => x.id === id);
  const m = p && memberById(p.member_id);
  const chk = _reverseCheck(p, list, m && ctx.perMember[m.id]);
  if (!chk.ok) { toast(chk.reason, "error"); return; }
  _confirmReverse(p, m);
}

function _confirmReverse(p, m) {
  const memberId = m.id;
  const sp = p.split, name = _decodeEntities(m.name);
  const neg = _receiptNegExcess(p), chg = Number(sp.change || 0);
  const excess = [
    chg > 0.01 && `the ${fmtTk(chg)} change`,
    neg > 0.01 && `the ${fmtTk(neg)} negative balance`,
  ].filter(Boolean).join(" and ");
  const parts = [
    sp.allocPrevDue > 0 && `Prev. due ${fmtTk(sp.allocPrevDue)}`,
    sp.allocRent    > 0 && `Rent ${fmtTk(sp.allocRent)}`,
    sp.allocUtil    > 0 && `Utility ${fmtTk(sp.allocUtil)}`,
    sp.allocMeal    > 0 && `Meal ${fmtTk(sp.allocMeal)}`,
  ].filter(Boolean);
  showConfirm({
    title: `Reverse ${fmtTk(Number(p.amount))} from ${name}?`,
    body: `Receipt ${paymentReceiptNo(p.receipt_no)}, collected ${_payDate(p.created_at)}. `
      + (parts.length ? `This takes back what it paid: ${parts.join(", ")}. ` : "")
      + `Earlier payments are left as they are. `
      + (excess ? `${excess.charAt(0).toUpperCase() + excess.slice(1)} will no longer need returning. ` : "")
      + `The receipt stays in ${name}'s My Receipts, marked Reversed. Enter the correct payment again afterwards if needed.`,
    confirmLabel: "Reverse payment",
    danger: true,
    onConfirm: () => doReverseCollection(p.id, memberId),
  });
}

async function doReverseCollection(id, memberId) {
  if (!requireManager("doReverseCollection") || _reverseBusy.has(id)) return;
  const ctx = _collectCtx, r = ctx?.perMember[memberId], m = memberById(memberId);
  if (!r || !m) return;
  _reverseBusy.add(id);
  let before = null, claimed = null, wrote = false;
  try {
    if (await isMonthLocked(ctx.key)) throw new Error(`${monthLabelFromKey(ctx.key)} is locked — unlock it first.`);
    before  = await dbGetMemberPayment(id);
    if (!before || before.month_key !== ctx.key) throw new Error("Receipt not found for this month — reload and try again.");
    const fresh = await dbGetMemberPayments({ memberId, status: "confirmed", limit: 200 });
    const chk = _reverseCheck(before, fresh, r);
    if (!chk.ok) throw new Error(chk.reason);
    // re-check the totals straight from the database — another manager may have edited them
    const sp0 = before.split || {};
    const u0  = await mustRead(getClient().from("utility_payments")
      .select("*").eq("mess_id", messId()).eq("month_key", ctx.key).maybeSingle());
    const pay0 = (u0?.payments || {})[m.name] || {};
    let rentHave = 0;
    if (Number(sp0.allocRent || 0) > 0) {
      const r0 = await mustRead(getClient().from("rent")
        .select("*").eq("mess_id", messId()).eq("month_key", ctx.key).maybeSingle());
      const e0 = rentEntryFor(r0?.entries || [], m);
      if (!e0) throw new Error(`${_decodeEntities(m.name)} has no rent entry for ${monthLabelFromKey(ctx.key)} — add it on the Room Rent page first.`);
      rentHave = Number(e0.paid || 0);
    }
    const short = _reverseShortfall(sp0, { rent: rentHave, util: pay0.paid, meal: pay0.meal_paid, prev: pay0.prev_due_paid });
    if (short) throw new Error(short);
    claimed = await dbClaimReversal(id, currentUser.name);
    if (!claimed) throw new Error("This payment was already reversed.");
    const sp = claimed.split || {};
    const allocMeal = Number(sp.allocMeal || 0), allocUtil = Number(sp.allocUtil || 0),
          allocRent = Number(sp.allocRent || 0), allocPrevDue = Number(sp.allocPrevDue || 0),
          change    = Number(sp.change || 0);

    /* utility_payments: paid / meal_paid / prev_due_paid + this month's pending change */
    const util = await mustRead(getClient().from("utility_payments")
      .select("*").eq("mess_id", messId()).eq("month_key", ctx.key).maybeSingle());
    const bills    = { ...(util?.bills || {}) };
    const payments = { ...(util?.payments || {}) };
    const cur      = payments[m.name] || {};
    const paid     = round2(Number(cur.paid || 0) - allocUtil);
    payments[m.name] = {
      ...cur,
      paid,
      meal_paid:     round2(Number(cur.meal_paid     || 0) - allocMeal),
      prev_due_paid: round2(Number(cur.prev_due_paid || 0) - allocPrevDue),
      status: paid <= 0 ? "unpaid" : paid >= r.utilDue ? "paid" : "partial",
    };
    const pending = { ...(bills.pending_change || {}) };
    const left = round2(Number(pending[m.name] || 0) - change);
    if (left > 0.01) pending[m.name] = left; else delete pending[m.name];
    if (Object.keys(pending).length) bills.pending_change = pending; else delete bills.pending_change;
    await dbUpsertUtility(ctx.month, ctx.year, ctx.key, bills, payments);
    wrote = true;

    /* rent */
    if (allocRent > 0) {
      const rent = await mustRead(getClient().from("rent")
        .select("*").eq("mess_id", messId()).eq("month_key", ctx.key).maybeSingle());
      const entries = (rent?.entries || []).map(e => ({ ...e }));
      const t = rentEntryFor(entries, m);
      if (t) {
        t.paid = round2(Number(t.paid || 0) - allocRent);
        t.status = t.paid <= 0 ? "unpaid" : t.paid >= Number(t.rent || 0) ? "paid" : "partial";
        await dbUpsertRent(ctx.month, ctx.year, ctx.key, entries);
      }
    }

    await logAudit("delete", "collect", ctx.key, `Reversed payment ${auditTk(claimed.amount)} from ${auditName(m.name)} · receipt ${paymentReceiptNo(claimed.receipt_no)}`, sp);
    toast(`Reversed ${fmtTk(Number(claimed.amount))} from ${_decodeEntities(m.name)}`, "success");
  } catch (e) {
    if (claimed && wrote) {
      // utility was already undone — releasing the claim would let a retry undo it twice
      toast("Reversal was only partly applied — check this member's rent before retrying: " + e.message, "error");
    } else {
      if (claimed && before) await dbReleaseReversal(before);
      toast("Error: " + e.message, "error");
    }
  } finally {
    _reverseBusy.delete(id);
    try { await loadCollectMonth(); } catch (_) { /* the toast already reported the outcome */ }
  }
}

/* ═════════════════════════════════════════════════════════════════
   Duplicate receipts — the same payment saved twice at once
   (a double tap on Save before runOnce() guarded it). Both copies are
   "confirmed", so the member's receipt totals count the money twice.

   Remove duplicate:
     • the copy is kept but stored "reversed" with split.duplicate_of set,
       so it shows as "Duplicate — not counted" and leaves every total;
     • each part of the money (utility / meal / rent / previous due / change)
       is checked against that month's receipts. Only a part whose stored
       total provably includes the copy is taken back; a part that was
       counted once is left alone; anything that can't be proven is left
       untouched and named in the result so the manager can check it.
   ═════════════════════════════════════════════════════════════════ */
const DUP_WINDOW_MS = 2 * 60 * 1000;
const _DUP_PARTS = [
  ["allocUtil",    "utility"],
  ["allocMeal",    "meal"],
  ["allocRent",    "rent"],
  ["allocPrevDue", "previous due"],
];
const _splitSig = (p) => { const { duplicate_of, ...s } = p.split || {}; return JSON.stringify(s); };

/* [{ original, dup }] — newest copy of each pair is the duplicate */
function findDuplicateReceipts(list) {
  const rows = (list || []).filter(p => p.status === "confirmed")
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  const pairs = [];
  rows.forEach((b, i) => {
    for (let j = i - 1; j >= 0; j--) {
      const a = rows[j];
      if (new Date(b.created_at) - new Date(a.created_at) > DUP_WINDOW_MS) break;
      if (a.member_id === b.member_id && a.month_key === b.month_key
          && Number(a.amount) === Number(b.amount)
          && (a.source || "member") === (b.source || "member")
          && String(a.due_at_submit ?? "") === String(b.due_at_submit ?? "")
          && _splitSig(a) === _splitSig(b)
          && !pairs.some(d => d.dup.id === a.id || d.dup.id === b.id)) {
        pairs.push({ original: a, dup: b });
        break;
      }
    }
  });
  return pairs;
}

let _dupPairs = [];
async function loadDuplicateReceipts() {
  const wrap = document.getElementById("cp-dupes");
  if (!wrap || !_collectCtx) return;
  try { _dupPairs = findDuplicateReceipts(_collectCtx.receipts || []); }
  catch (_) { _dupPairs = []; }
  if (!_dupPairs.length) { wrap.innerHTML = ""; return; }
  wrap.innerHTML = `<div class="card" style="margin-bottom:14px;border-color:color-mix(in srgb,var(--warn) 35%,transparent)">
    <div class="dk-card-title"><span style="color:var(--warn)">${ic("copy")} Duplicate receipts (${_dupPairs.length})</span></div>
    <div style="font-size:12px;color:var(--text2);margin:-4px 0 12px">The same payment was saved twice. The copy is counted in the member's receipts — remove it to fix their totals. Balances are only corrected where the numbers prove it was counted twice.</div>
    ${_dupPairs.map(({ original: a, dup: b }) => `
      <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:10px 0;border-top:1px solid var(--border)">
        <div style="flex:1;min-width:220px">
          <b>${escapeHtml(paymentMemberName(b))}</b> · ${fmtTk(Number(b.amount))}
          <div style="font-size:12px;color:var(--text3)">${paymentReceiptNo(b.receipt_no)} is a copy of ${paymentReceiptNo(a.receipt_no)} · saved ${Math.max(0, Math.round((new Date(b.created_at) - new Date(a.created_at)) / 1000))}s apart</div>
        </div>
        <button class="btn btn-ghost btn-sm" data-on-click="removeDuplicateReceipt('${_safeId(b.id)}')">${ic("trash")} Remove duplicate</button>
      </div>`).join("")}
  </div>`;
}

/* What removing this copy would change — every number is checked, nothing guessed. */
async function _duplicatePlan(pair) {
  const { original: a, dup: b } = pair;
  const m = memberById(b.member_id);
  if (!m) throw new Error("Member not found.");
  const [util, rent, list] = await Promise.all([
    mustRead(getClient().from("utility_payments").select("*").eq("mess_id", messId()).eq("month_key", b.month_key).maybeSingle()),
    mustRead(getClient().from("rent").select("*").eq("mess_id", messId()).eq("month_key", b.month_key).maybeSingle()),
    dbGetMemberPayments({ memberId: m.id, status: "confirmed", limit: 500 }),
  ]);
  const mine = list.filter(p => p.month_key === b.month_key);          // includes both copies
  const sum  = (f) => round2(mine.reduce((s, p) => s + Number((p.split || {})[f] || 0), 0));
  const pay  = (util?.payments || {})[m.name] || {};
  const stored = {
    allocUtil:    round2(Number(pay.paid          || 0)),
    allocMeal:    round2(Number(pay.meal_paid     || 0)),
    allocPrevDue: round2(Number(pay.prev_due_paid || 0)),
    allocRent:    round2(Number(rentEntryFor(rent?.entries, m)?.paid || 0)),
    change:       round2(Number(((util?.bills || {}).pending_change || {})[m.name] || 0)),
  };
  const sp = b.split || {};
  const takeBack = {}, unsure = [];
  [..._DUP_PARTS, ["change", "change to return"]].forEach(([f, label]) => {
    const v = round2(Number(sp[f] || 0));
    if (v <= 0) return;
    const both = sum(f), once = round2(both - v);
    if (Math.abs(stored[f] - both) < 0.01)      takeBack[f] = v;          // stored total includes the copy
    else if (Math.abs(stored[f] - once) < 0.01) { /* counted once — nothing to undo */ }
    else unsure.push(`${label} (stored ${fmtTk(stored[f])}, receipts say ${fmtTk(once)} once or ${fmtTk(both)} twice)`);
  });
  return { m, a, b, takeBack, unsure };
}

function removeDuplicateReceipt(dupId) {
  if (!requireManager("removeDuplicateReceipt")) return;
  return runOnce("dup:" + dupId, `removeDuplicateReceipt('${dupId}')`, async () => {
    const pair = _dupPairs.find(d => d.dup.id === dupId);
    if (!pair) return;
    let plan;
    try { plan = await _duplicatePlan(pair); }
    catch (e) { toast("Error: " + e.message, "error"); return; }
    const name = _decodeEntities(plan.m.name);
    const back = Object.entries(plan.takeBack).map(([f, v]) => `${(_DUP_PARTS.find(x => x[0] === f) || [f, "change to return"])[1]} ${fmtTk(v)}`);
    showConfirm({
      title: `Remove duplicate ${paymentReceiptNo(plan.b.receipt_no)}?`,
      body: `${name}'s receipt ${paymentReceiptNo(plan.b.receipt_no)} (${fmtTk(Number(plan.b.amount))}) is a copy of ${paymentReceiptNo(plan.a.receipt_no)}. `
        + `It stays in ${name}'s receipts marked "Duplicate" and stops counting in their totals. `
        + (back.length ? `The stored balance counted it twice, so this also takes back: ${back.join(", ")}. ` : `The balance already counted the payment once, so no amounts change. `)
        + (plan.unsure.length ? `Not changed — please check by hand: ${plan.unsure.join("; ")}.` : ""),
      confirmLabel: "Remove duplicate",
      danger: true,
      onConfirm: () => runOnce("dup-do:" + dupId, null, () => _doRemoveDuplicate(plan)),
    });
  });
}

async function _doRemoveDuplicate({ m, a, b, takeBack, unsure }) {
  let claimed = null, before = null;
  try {
    if (await isMonthLocked(b.month_key)) throw new Error(`${monthLabelFromKey(b.month_key)} is locked — unlock it first.`);
    before  = await dbGetMemberPayment(b.id);
    claimed = before && await dbClaimReversal(b.id, currentUser.name);
    if (!claimed) throw new Error("This receipt was already removed or reversed.");
    const { error } = await getClient().from("member_payments")
      .update({ split: { ...(claimed.split || {}), duplicate_of: a.id } }).eq("id", b.id).eq("mess_id", messId());
    if (error) throw error;

    // take back only what the numbers proved was counted twice
    const tb = (f) => Number(takeBack[f] || 0);
    if (tb("allocUtil") || tb("allocMeal") || tb("allocPrevDue") || tb("change")) {
      const util = await mustRead(getClient().from("utility_payments").select("*").eq("mess_id", messId()).eq("month_key", b.month_key).maybeSingle());
      const bills = { ...(util?.bills || {}) }, payments = { ...(util?.payments || {}) };
      const cur = payments[m.name] || {};
      payments[m.name] = {
        ...cur,
        paid:          round2(Number(cur.paid          || 0) - tb("allocUtil")),
        meal_paid:     round2(Number(cur.meal_paid     || 0) - tb("allocMeal")),
        prev_due_paid: round2(Number(cur.prev_due_paid || 0) - tb("allocPrevDue")),
      };
      if (tb("change")) {
        const pending = { ...(bills.pending_change || {}) };
        const left = round2(Number(pending[m.name] || 0) - tb("change"));
        if (left > 0.01) pending[m.name] = left; else delete pending[m.name];
        if (Object.keys(pending).length) bills.pending_change = pending; else delete bills.pending_change;
      }
      await dbUpsertUtility(b.month, b.year, b.month_key, bills, payments);
    }
    if (tb("allocRent")) {
      const rent = await mustRead(getClient().from("rent").select("*").eq("mess_id", messId()).eq("month_key", b.month_key).maybeSingle());
      const entries = (rent?.entries || []).map(e => ({ ...e }));
      const t = rentEntryFor(entries, m);
      if (t) {
        t.paid = round2(Number(t.paid || 0) - tb("allocRent"));
        t.status = t.paid <= 0 ? "unpaid" : t.paid >= Number(t.rent || 0) ? "paid" : "partial";
        await dbUpsertRent(b.month, b.year, b.month_key, entries);
      }
    }
    await logAudit("delete", "collect", b.month_key, `Removed duplicate receipt ${paymentReceiptNo(b.receipt_no)} (${b.amount}) from ${m.name}`, { duplicate_of: a.id, takeBack, unsure });
    toast(unsure.length ? `Duplicate removed — check ${_decodeEntities(m.name)}'s ${unsure.length} unconfirmed amount${unsure.length > 1 ? "s" : ""} by hand` : "Duplicate removed", unsure.length ? "error" : "success");
  } catch (e) {
    toast("Error: " + e.message, "error");
  } finally {
    try { await loadCollectMonth(); } catch (_) { /* toast already reported the outcome */ }
  }
}

