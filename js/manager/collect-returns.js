/* MANAGER — Collect: Return Amount table and change receipts (split from collect.js) */
/* ═════════════════════════════════════════════════════════════════
   Receipts this month — every confirmed payment, newest first, with
   View and Reverse. Reverse undoes exactly that payment (see _reverseCheck
   for when it is allowed); the member then sees it as "Reversed".
   ═════════════════════════════════════════════════════════════════ */
function buildReceiptsTable() {
  const wrap = document.getElementById("cp-receipts");
  if (!wrap || !_collectCtx) return;
  const ctx  = _collectCtx;
  const list = (ctx.receipts || []).filter(p => p.status === "confirmed")
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  if (!list.length) { wrap.innerHTML = ""; return; }
  _cachePayments(list);
  const wasOpen = !!document.getElementById("cp-receipts-card")?.open;

  const chip = (v, icon, lbl) => Number(v) > 0.01 ? `<span class="cp-rc-chip">${ic(icon)} ${lbl} ${fmtTk(Number(v))}</span>` : "";
  const rows = list.map(p => {
    const m   = memberById(p.member_id);
    const chk = _reverseCheck(p, list, m && ctx.perMember[m.id]);
    const sp  = p.split || {};
    const neg = p.split ? _receiptNegExcess(p) : 0;
    const id  = _safeId(p.id);
    return `
      <div class="cp-rc-row">
        <div class="cp-rc-main">
          <div><b>${escapeHtml(paymentMemberName(p))}</b> · ${fmtTk(Number(p.amount))}
            <span class="cp-rc-meta">${paymentReceiptNo(p.receipt_no)} · ${escapeHtml(_payDate(p.created_at))} · ${escapeHtml(paymentGeneratedBy(p))}</span></div>
          <div class="cp-rc-chips">
            ${chip(sp.allocPrevDue, "rewind", "Prev")}${chip(sp.allocRent, "home", "Rent")}${chip(sp.allocUtil, "zap", "Util")}${chip(sp.allocMeal, "meal", "Meal")}${chip(sp.change, "send", "Change")}${chip(neg, "bank", "Owed back")}
            ${p.split ? "" : `<span class="cp-rc-meta">no split stored</span>`}
          </div>
        </div>
        ${chk.ok ? "" : `<div class="cp-rc-why">${ic("info")} ${escapeHtml(chk.reason)}</div>`}
        <div class="cp-rc-actions">
          ${id ? `<button class="btn btn-ghost btn-sm" data-on-click="showPaymentReceipt('${id}')">${ic("eye")} View</button>` : ""}
          ${id && chk.ok
            ? `<button class="btn btn-ghost btn-sm cp-rc-rev" data-on-click="reverseReceipt('${id}')">${ic("undo")} Reverse</button>`
            : `<button class="btn btn-ghost btn-sm" disabled title="${escapeHtml(chk.reason)}">${ic("undo")} Reverse</button>`}
        </div>
      </div>`;
  }).join("");

  wrap.innerHTML = `
    <details class="card" style="margin-top:14px" id="cp-receipts-card"${wasOpen ? " open" : ""}>
      <summary style="cursor:pointer;display:flex;align-items:center;gap:10px;list-style:none">
        <span style="font-weight:700;font-size:14px">${ic("receipt")} Receipts this month (${list.length})</span>
        <span style="font-size:12px;color:var(--text3)">Entered something wrong? Reverse it here, then enter the right payment.</span>
      </summary>
      <div style="font-size:12px;color:var(--text3);margin:10px 0 4px">Reverse takes back exactly what that payment added to rent, utility, meal and previous due — other payments stay as they are. If Reverse is greyed out, the reason is shown on that receipt.</div>
      ${rows}
    </details>`;
}

function buildReturnTable() {
  const card = document.getElementById("cp-return-card");
  const wrap = document.getElementById("cp-return-wrap");
  if (!wrap || !card) return;

  const rows = (_collectCtx.roster || members)
    .map(m => ({ m, r: _collectCtx.perMember[m.id] }))
    .filter(x => x.r)
    .map(x => ({ ...x, amts: returnAmountsFor(x.r) }))
    .filter(x => x.amts.total > 0.01);

  if (!rows.length) { card.style.display = "none"; return; }

  card.style.display = "";
  const { nextMonth: nm } = _collectCtx;

  const avatarColors = [
    {bg:'rgba(76,175,130,.15)',color:'var(--green)'},
    {bg:'rgba(91,155,213,.15)',color:'var(--blue)'},
    {bg:'rgba(212,168,83,.15)',color:'var(--accent-text)'},
    {bg:'rgba(167,139,250,.15)',color:'var(--purple)'},
    {bg:'rgba(224,82,82,.15)',color:'var(--red)'},
  ];

  const cards = rows.map(({ m, r, amts }, idx) => {
    const { changeRemaining, owesRemaining, alreadyCarried, total } = amts;
    const canReverse = !!_reversibleFor((_collectCtx.receipts || []).filter(p => p.member_id === m.id), _collectCtx.key, r);
    const av       = avatarColors[idx % avatarColors.length];
    const pct = v => (total > 0 ? Math.round((v / total) * 100) : 0);

    const breakdown = [];
    if (changeRemaining > 0.01) breakdown.push(`
          <div class="cp-brow">
            <span class="cp-brow-ico">${ic("send")}</span>
            <span class="cp-brow-lbl">Overpaid change</span>
            <div class="cp-brow-bar-wrap"><div class="cp-brow-bar" style="width:${pct(changeRemaining)}%;background:var(--green)"></div></div>
            <span class="cp-brow-val" style="color:var(--green)">${fmtTk(changeRemaining)}</span>
          </div>`);
    if (owesRemaining > 0.01) breakdown.push(`
          <div class="cp-brow">
            <span class="cp-brow-ico">${ic("bank")}</span>
            <span class="cp-brow-lbl">Negative balance owed</span>
            <div class="cp-brow-bar-wrap"><div class="cp-brow-bar" style="width:${pct(owesRemaining)}%;background:var(--green)"></div></div>
            <span class="cp-brow-val" style="color:var(--green)">${fmtTk(owesRemaining)}</span>
          </div>`);

    return `
      <div class="cp-mcard cp-mcard-ret" id="retr-${m.id}">
        ${canReverse ? `<button class="cp-mcard-x" data-on-click="reverseReturnCard('${m.id}')" title="Reverse this payment" aria-label="Reverse ${m.name}'s overpaid collection">${ic("x")}</button>` : ""}
        <div class="cp-mcard-head">
          <div class="cp-mcard-avatar" style="background:${av.bg};color:${av.color}">${avFace(m.id, m.name)}</div>
          <div>
            <div class="cp-mcard-name">${m.name}${hasLeft(m) ? ' <span class="badge" style="font-size:9px" title="Moved out — settling their last month">left</span>' : ''}</div>
            <div style="font-size:11px;color:var(--green);margin-top:1px">Return money to this member</div>
          </div>
          <div class="cp-mcard-total">
            <div class="cp-mcard-total-lbl">To return</div>
            <div class="cp-mcard-total-val" id="ret-rem-${m.id}" style="color:var(--green)">${fmtTk(total)}</div>
          </div>
        </div>

        <div class="cp-breakdown">${breakdown.join('')}</div>

        <div style="margin-bottom:10px;display:flex;flex-wrap:wrap;gap:6px">
          ${alreadyCarried > 0 ? `<span class="cp-carry-tag" title="Already moved to next month as account credit — shown for context">${ic("undo")} ${fmtTk(alreadyCarried)} already carried → ${MONTHS[nm.month]} ${nm.year}</span>` : ''}
          <span id="ret-carry-${m.id}" class="cp-carry-tag">${ic("clock")} ${fmtTk(total)} still to return</span>
        </div>

        <div class="cp-input-row">
          <div style="position:relative;flex:1">
            <span style="position:absolute;left:12px;top:50%;transform:translateY(-50%);font-size:15px;font-weight:700;color:var(--text3);pointer-events:none">৳</span>
            <input type="number" class="input cp-amt-input" id="ret-amt-${m.id}" aria-label="Cash returned to ${safeText(m.name)}"
              min="0" max="${total}" step="1" placeholder="0.00"
              style="padding-left:26px!important"
              data-on-input="onReturnAmtInput('${m.id}')"
              data-on-focus="this.closest('.cp-mcard').classList.add('cp-mcard-active')"
              data-on-blur="this.closest('.cp-mcard').classList.remove('cp-mcard-active')"/>
          </div>
          <button class="btn cp-save-btn" style="background:var(--green-bg);border:1px solid var(--green);color:var(--green)"
            data-on-click="saveReturnRow('${m.id}')" title="Record the cash handed back — the rest stays here to return">Save</button>
          <button class="btn btn-ghost cp-save-btn" data-on-click="carryReturnRow('${m.id}')"
            title="Record any cash typed, then carry the rest to ${MONTHS[nm.month]} ${nm.year}">${ic("undo")} Carry fwd</button>
        </div>
      </div>`;
  }).join('');

  wrap.innerHTML = `
    <div class="cp-cards-grid">${cards}</div>
    <div style="margin-top:10px;padding:8px 12px;background:var(--bg3);border-radius:8px;font-size:12px;color:var(--text3)">
      ${ic("lightbulb")} <b>Save</b> records the cash you hand back — anything not returned stays here. <b>Carry fwd</b> moves what is left to ${MONTHS[nm.month]} ${nm.year}, where it auto-deducts from utility dues.
    </div>`;
}

/* Live carry / "to return" preview as the manager types. */
function onReturnAmtInput(memberId) {
  if (!_collectCtx) return;
  const r = _collectCtx.perMember[memberId];
  if (!r) return;
  const { total } = returnAmountsFor(r);

  const raw      = parseFloat(document.getElementById("ret-amt-" + memberId)?.value || 0);
  const cashNow  = round2(Math.min(Math.max(0, raw), total));
  const left     = round2(total - cashNow);

  const carryEl = document.getElementById("ret-carry-" + memberId);
  if (carryEl) {
    carryEl.textContent = left > 0 ? fmtTk(left) + " still to return (or Carry fwd)" : "fully returned";
    carryEl.classList.toggle("is-green", left <= 0);
  }
  const remEl = document.getElementById("ret-rem-" + memberId);
  if (remEl) remEl.textContent = cashNow > 0 ? fmtTk(cashNow) : fmtTk(total);
}

/* ── Portion writers — same DB effects the old Save buttons had, no UI ── */

/* Overpaid change: take the cash handed back off this month's pending_change.
   Only when `carry` is set does the unpaid rest move to next month's
   bills.change_credit; otherwise it stays pending, still to return. */
async function _applyChangePortion(ctx, r, m, giveRaw, carry = false) {
  const totalChange = round2(r.pendingChange || 0);
  const alreadyFwd  = round2(r.existingChangeCredit);
  // Only the fresh, unresolved overpayment is settled here; whatever was already
  // carried forward is added to, never replaced.
  const remaining   = round2(Math.max(0, totalChange));
  const cashNow     = round2(Math.min(Math.max(0, giveRaw), remaining));
  const newCarry    = carry ? round2(remaining - cashNow) : 0;
  const stillDue    = round2(remaining - cashNow - newCarry);

  if (newCarry > 0.001) {
    const nm = ctx.nextMonth;
    const latestNext = await mustRead(getClient().from("utility_payments")
      .select("*").eq("mess_id", messId()).eq("month_key", nm.key).maybeSingle());
    const nextBills    = { ...(latestNext?.bills    || {}) };
    const nextPayments = { ...(latestNext?.payments || {}) };
    const changeCredits = { ...(nextBills.change_credit || {}) };
    changeCredits[m.name] = round2(alreadyFwd + newCarry);
    nextBills.change_credit = changeCredits;
    await dbUpsertUtility(nm.month, nm.year, nm.key, nextBills, nextPayments);
  }

  const curUtil = await mustRead(getClient().from("utility_payments")
    .select("*").eq("mess_id", messId()).eq("month_key", ctx.key).maybeSingle());
  const curBills    = { ...(curUtil?.bills || {}) };
  const curPayments = curUtil?.payments || {};
  const pendingMap  = { ...(curBills.pending_change || {}) };
  if (stillDue > 0.01) pendingMap[m.name] = stillDue; else delete pendingMap[m.name];
  if (Object.keys(pendingMap).length === 0) delete curBills.pending_change;
  else curBills.pending_change = pendingMap;
  await dbUpsertUtility(ctx.month, ctx.year, ctx.key, curBills, curPayments);

  return { totalChange, cashNow, newCarry, stillDue };
}

/* Negative balance the mess owes: record cash as credit_paid this month.
   Only when `carry` is set does the rest move to next month's bills.mess_credit;
   otherwise it stays on the card, still to return. */
async function _applyCreditPortion(ctx, r, m, giveRaw, carry = false) {
  // Net of old unpaid dues: a member still behind on prevDue is not owed money.
  const messOwes      = round2(Math.abs(Math.min(0, Number(r.netPayable || 0) + Number(r.prevDue || 0))));
  const alreadyFwd    = round2(r.existingCarryCredit);
  const remainingCred = round2(Math.max(0, messOwes - alreadyFwd));
  const cashNow       = round2(Math.min(Math.max(0, giveRaw), remainingCred));
  const newCarry      = carry ? round2(remainingCred - cashNow) : 0;
  const stillDue      = round2(remainingCred - cashNow - newCarry);

  if (cashNow > 0) {
    const curUtil = await mustRead(getClient().from("utility_payments")
      .select("*").eq("mess_id", messId()).eq("month_key", ctx.key).maybeSingle());
    const curBills    = curUtil?.bills || {};
    const curPayments = { ...(curUtil?.payments || {}) };
    const curPay      = { ...(curPayments[m.name] || {}) };
    curPay.credit_paid = round2(Number(curPay.credit_paid || 0) + cashNow);
    curPayments[m.name] = curPay;
    await dbUpsertUtility(ctx.month, ctx.year, ctx.key, curBills, curPayments);
  }

  if (newCarry > 0.001) {
    const nm = ctx.nextMonth;
    const latestNext = await mustRead(getClient().from("utility_payments")
      .select("*").eq("mess_id", messId()).eq("month_key", nm.key).maybeSingle());
    const nextBills    = { ...(latestNext?.bills    || {}) };
    const nextPayments = { ...(latestNext?.payments || {}) };
    const existCredit = { ...(nextBills.mess_credit || {}) };
    existCredit[m.name] = round2(alreadyFwd + newCarry);
    nextBills.mess_credit = existCredit;
    await dbUpsertUtility(nm.month, nm.year, nm.key, nextBills, nextPayments);
  }

  return { messOwes, cashNow, newCarry, stillDue };
}

/* Save: record the cash handed back (overpaid change first, then the negative
   balance). Whatever is not returned stays in Return Amount — never carried
   automatically. Carry fwd: same, then moves the rest to next month. */
function saveReturnRow(memberId) {
  return runOnce("return:" + memberId, `saveReturnRow('${memberId}')`, () => _saveReturnRow(memberId, false));
}
function carryReturnRow(memberId) {
  return runOnce("return:" + memberId, `carryReturnRow('${memberId}')`, () => _saveReturnRow(memberId, true));
}
async function _saveReturnRow(memberId, carry) {
  if (!requireManager(carry ? 'carryReturnRow' : 'saveReturnRow')) return;
  if (!_collectCtx) return;
  const ctx = _collectCtx;
  if (!(await ensureMonthOpen(ctx.key))) return;
  const r   = ctx.perMember[memberId];
  const m   = memberById(memberId);
  if (!r || !m) return;

  const { changeRemaining, owesRemaining } = returnAmountsFor(r);
  const raw = parseFloat(document.getElementById("ret-amt-" + memberId)?.value || 0);
  let cashLeft = round2(Math.max(0, raw));
  if (!carry && cashLeft <= 0) {
    toast("Enter the cash you are handing back — or use Carry fwd to move it to next month", "error");
    return;
  }

  try {
    let chgRes = null, credRes = null;
    if (changeRemaining > 0.01) {
      chgRes = await _applyChangePortion(ctx, r, m, Math.min(cashLeft, changeRemaining), carry);
      cashLeft = round2(Math.max(0, cashLeft - chgRes.cashNow));
    }
    if (owesRemaining > 0.01) {
      credRes = await _applyCreditPortion(ctx, r, m, Math.min(cashLeft, owesRemaining), carry);
      cashLeft = round2(Math.max(0, cashLeft - credRes.cashNow));
    }

    await loadCollectMonth();

    const nm         = ctx.nextMonth;
    const cashTotal  = round2((chgRes?.cashNow  || 0) + (credRes?.cashNow  || 0));
    const carryTotal = round2((chgRes?.newCarry || 0) + (credRes?.newCarry || 0));
    const parts = [];
    if (cashTotal  > 0) parts.push(`Cash returned: ${fmtTk(cashTotal)}`);
    const stillTotal = round2((chgRes?.stillDue || 0) + (credRes?.stillDue || 0));
    if (carryTotal > 0) parts.push(`Carry to ${MONTHS[nm.month]} ${nm.year}: ${fmtTk(carryTotal)}`);
    if (stillTotal > 0) parts.push(`Still to return: ${fmtTk(stillTotal)}`);
    toast("Return saved  " + (parts.join("  ·  ") || "Nothing to return"), "success");
    if (cashTotal > 0 || carryTotal > 0) {
      const what = [cashTotal > 0 && `returned ${auditTk(cashTotal)} cash`, carryTotal > 0 && `carried ${auditTk(carryTotal)} to ${MONTHS[nm.month]} ${nm.year}`,
        stillTotal > 0 && `${auditTk(stillTotal)} still to return`].filter(Boolean).join(", ");
      await logAudit("update", "collect", ctx.key, `Return Amount for ${auditName(m.name)}: ${what}`,
        { cash: cashTotal, carried: carryTotal, still_to_return: stillTotal,
          change: chgRes ? { cash: chgRes.cashNow, carried: chgRes.newCarry } : null,
          negative_balance: credRes ? { cash: credRes.cashNow, carried: credRes.newCarry } : null });
    }

    const nextMonthLabel = MONTHS[nm.month] + " " + nm.year;
    if (chgRes) {
      showChangeReceipt({
        member: m, monthLabel: monthLabelFromKey(ctx.key), nextMonthLabel,
        totalChange: chgRes.totalChange, cashNow: chgRes.cashNow, newCarry: chgRes.newCarry, stillDue: chgRes.stillDue,
        timestamp: new Date(),
      });
    } else if (credRes) {
      showCreditReceipt({
        member: m, monthLabel: monthLabelFromKey(ctx.key), nextMonthLabel,
        cashNow: credRes.cashNow, newCarry: credRes.newCarry, messOwes: credRes.messOwes, stillDue: credRes.stillDue,
        timestamp: new Date(),
      });
    }
  } catch (e) {
    toast("Error: " + e.message, "error");
  }
}


/* Status line for a change / credit receipt that is not fully settled. */
function _retStatus(d, f) {
  if (d.stillDue > 0.01) return `${ic("clock")} ${f(d.stillDue)} still to return` + (d.newCarry > 0 ? ` · ${f(d.newCarry)} carried` : "");
  return `${ic("undo")} ${f(d.newCarry)} carried forward`;
}

/* ── Change receipt ── */
function buildChangeReceiptText(d) {
  const messName = currentMess?.name || "Mess";
  const dt = d.timestamp.toLocaleString("en-IN", {
    day:"2-digit", month:"short", year:"numeric",
    hour:"2-digit", minute:"2-digit", hour12:true
  });
  const lines = [];
  lines.push(`CHANGE RECEIPT`);
  lines.push(`─────────────────────`);
  lines.push(`Mess:    ${messName}`);
  lines.push(`Member:  ${d.member.name}`);
  lines.push(`Month:   ${d.monthLabel}`);
  lines.push(`Date:    ${dt}`);
  lines.push(``);
  lines.push(`Overpaid (change):  ${fmtTk(d.totalChange)}`);
  lines.push(`─────────────────────`);
  if (d.cashNow  > 0) lines.push(`Cash returned now:  ${fmtTk(d.cashNow)}`);
  if (d.newCarry > 0) lines.push(`Carried to ${d.nextMonthLabel}:  ${fmtTk(d.newCarry)}`);
  if (d.stillDue > 0.01) lines.push(`Still to return:  ${fmtTk(d.stillDue)}`);
  lines.push(`─────────────────────`);
  lines.push(d.stillDue > 0.01
    ? `Change still to return: ${fmtTk(d.stillDue)}`
    : d.newCarry > 0
    ? `Remaining carried forward: ${fmtTk(d.newCarry)}`
    : `Change fully returned`);
  lines.push(``);
  lines.push(`— sent from ${messName} manager`);
  return lines.join("\n");
}

function showChangeReceipt(d) {
  const messName = currentMess?.name || "Mess";
  const dt = d.timestamp.toLocaleString("en-IN", {
    day:"2-digit", month:"short", year:"numeric",
    hour:"2-digit", minute:"2-digit", hour12:true
  });

  const receiptNo = "CHG-"
    + d.timestamp.getFullYear()
    + String(d.timestamp.getMonth()+1).padStart(2,"0")
    + String(d.timestamp.getDate()).padStart(2,"0")
    + "-" + String(d.timestamp.getHours()).padStart(2,"0")
    + String(d.timestamp.getMinutes()).padStart(2,"0");

  const isFullyReturned = d.newCarry === 0 && !(d.stillDue > 0.01);
  const text   = buildChangeReceiptText(d);
  const phoneRaw = (d.member.phone || "").replace(/[^\d]/g, "");
  const phone  = phoneRaw.length === 11 && phoneRaw.startsWith("0") ? "880" + phoneRaw.slice(1) : phoneRaw;
  const waUrl  = phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;

  const html = `
  <style>
    #chg-modal{font-family:var(--font);max-width:420px;margin:0 auto;}
    .chg-head{text-align:center;padding:4px 0 16px;border-bottom:2px dashed var(--border2);margin-bottom:16px;}
    .chg-head-icon{font-size:30px;line-height:1;margin-bottom:6px;}
    .chg-head-name{font-family:var(--font-serif);font-size:21px;font-weight:700;color:var(--text);}
    .chg-head-sub{font-size:10px;color:var(--text3);letter-spacing:.8px;text-transform:uppercase;margin-top:3px;}
    .chg-badge{display:inline-block;margin-top:8px;padding:3px 10px;border-radius:20px;font-size:10px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;}
    .chg-badge-ok{background:var(--green-bg);color:var(--green);border:1px solid rgba(76,175,130,.3);}
    .chg-badge-fwd{background:var(--amber-bg,rgba(243,156,18,.1));color:var(--amber);border:1px solid rgba(243,156,18,.3);}
    .chg-meta{display:grid;grid-template-columns:1fr 1fr;gap:6px 12px;background:var(--bg3);border-radius:8px;padding:10px 14px;margin-bottom:14px;}
    .chg-ml{display:flex;flex-direction:column;gap:1px;}
    .chg-ml span:first-child{font-size:9px;text-transform:uppercase;letter-spacing:.6px;color:var(--text3);}
    .chg-ml span:last-child{font-size:12px;font-weight:600;color:var(--text);}
    .chg-hero{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;background:var(--amber-bg,rgba(243,156,18,.08));border:2px solid var(--amber);border-radius:10px;margin-bottom:14px;}
    .chg-hero-lbl{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.8px;color:var(--amber);}
    .chg-hero-sub{font-size:11px;color:var(--text3);margin-top:2px;}
    .chg-hero-amt{font-size:26px;font-weight:800;color:var(--amber);}
    .chg-sec{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.9px;color:var(--text3);display:flex;align-items:center;gap:8px;margin:14px 0 7px;}
    .chg-sec::after{content:'';flex:1;height:1px;background:var(--border2);}
    .chg-row{display:flex;justify-content:space-between;align-items:center;padding:10px 13px;background:var(--bg3);border-radius:7px;margin-bottom:6px;}
    .chg-row-left{display:flex;align-items:center;gap:10px;}
    .chg-row-ico{font-size:18px;line-height:1;}
    .chg-row-lbl{font-size:13px;font-weight:600;color:var(--text);}
    .chg-row-sub{font-size:10px;color:var(--text3);margin-top:1px;}
    .chg-row-val{font-size:15px;font-weight:800;}
    .chg-hr{border:none;border-top:2px dashed var(--border2);margin:14px 0;}
    .chg-net{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;border-radius:10px;margin-top:12px;font-weight:800;font-size:15px;}
    .chg-net-ok{background:var(--green-bg);border:2px solid rgba(76,175,130,.45);}
    .chg-net-fwd{background:var(--amber-bg,rgba(243,156,18,.08));border:2px solid var(--amber);}
    .chg-foot{text-align:center;padding:12px 0 2px;border-top:2px dashed var(--border2);margin-top:14px;}
    .chg-foot-txt{font-size:10px;color:var(--text3);letter-spacing:.4px;}
    .chg-btns{display:flex;gap:7px;flex-wrap:wrap;margin-top:14px;}
    .chg-btns .btn{flex:1;min-width:90px;justify-content:center;}
  </style>

  <div id="chg-modal">
    <div class="chg-head">
      <div class="chg-head-icon">${ic("send")}</div>
      <div class="chg-head-name">${escapeHtml(messName)}</div>
      <div class="chg-head-sub">Change & Carry Forward Receipt</div>
      <span class="chg-badge ${isFullyReturned ? 'chg-badge-ok' : 'chg-badge-fwd'}">
        ${isFullyReturned ? "" + ic("check") + " Fully Returned" : (d.stillDue > 0.01 ? ic("clock") + " Partially Returned" : ic("undo") + " Partially Carried")}
      </span>
    </div>

    <div class="chg-meta">
      <div class="chg-ml"><span>Receipt No.</span><span style="font-family:monospace;font-size:11px">${receiptNo}</span></div>
      <div class="chg-ml"><span>Date &amp; Time</span><span style="font-size:11px">${dt}</span></div>
      <div class="chg-ml" style="margin-top:5px"><span>Member</span><span>${d.member.name}</span></div>
      <div class="chg-ml" style="margin-top:5px"><span>Settlement Month</span><span>${d.monthLabel}</span></div>
    </div>

    <div class="chg-hero">
      <div>
        <div class="chg-hero-lbl">Overpaid (Change Owed)</div>
        <div class="chg-hero-sub">Member paid more than net payable</div>
      </div>
      <div class="chg-hero-amt">${fmtTk(d.totalChange)}</div>
    </div>

    <div class="chg-sec">Breakdown</div>

    ${d.cashNow > 0 ? `
    <div class="chg-row">
      <div class="chg-row-left">
        <span class="chg-row-ico">${ic("cash")}</span>
        <div>
          <div class="chg-row-lbl">Cash Returned Now</div>
          <div class="chg-row-sub">Handed back to ${d.member.name}</div>
        </div>
      </div>
      <span class="chg-row-val" style="color:var(--green)">${fmtTk(d.cashNow)}</span>
    </div>` : ""}

    ${d.newCarry > 0 ? `
    <div class="chg-row" style="border:1px solid var(--blue)">
      <div class="chg-row-left">
        <span class="chg-row-ico">${ic("undo")}</span>
        <div>
          <div class="chg-row-lbl">Carried to ${d.nextMonthLabel}</div>
          <div class="chg-row-sub">Reduces utility total due next month</div>
        </div>
      </div>
      <span class="chg-row-val" style="color:var(--blue)">${fmtTk(d.newCarry)}</span>
    </div>` : ""}

    ${d.cashNow === 0 && d.newCarry === 0 ? `
    <div class="chg-row" style="color:var(--text3);font-size:12px;justify-content:center">No action recorded.</div>` : ""}

    <hr class="chg-hr">

    <div class="chg-net ${isFullyReturned ? 'chg-net-ok' : 'chg-net-fwd'}">
      <span>Change Status</span>
      <span style="color:${isFullyReturned ? 'var(--green)' : 'var(--blue)'}">
        ${isFullyReturned ? "" + ic("check") + " Fully returned" : _retStatus(d, fmtTk)}
      </span>
    </div>

    <div class="chg-foot">
      <div class="chg-foot-txt">— Generated by ${escapeHtml(messName)} Manager —</div>
      ${d.member.phone ? "" : `<div style="font-size:10px;color:var(--text3);margin-top:4px">${ic("lightbulb")} Add ${d.member.name}'s phone to enable direct WhatsApp</div>`}
    </div>

    <div class="chg-btns">
      <button class="btn btn-primary btn-sm" data-on-click="copyChangeReceipt(this)">${ic("clipboard")} Copy</button>
      <a class="btn btn-sm" href="${waUrl}" target="_blank" rel="noopener"
         style="background:#25D366;border:1px solid #1fb759;color:#fff;display:flex;align-items:center;justify-content:center;gap:4px;text-decoration:none;border-radius:var(--radius-sm)">
        ${ic("message")} WhatsApp
      </a>
      <button class="btn btn-ghost btn-sm" data-on-click="printChangeReceipt()">${ic("print")} Print</button>
      <button class="btn btn-ghost btn-sm" data-on-click="closeModal()" style="margin-left:auto">${ic("x")} Close</button>
    </div>
  </div>`;

  window._lastChangeReceiptText = text;
  window._lastChangeReceiptData = d;
  document.getElementById("modal-content").innerHTML = html;
  document.querySelector(".modal").classList.remove("modal-wide");
  openModal();
}

async function copyChangeReceipt(btn) {
  const text = window._lastChangeReceiptText || "";
  try {
    await navigator.clipboard.writeText(text);
    if (btn) { const o = btn.textContent; btn.textContent = "Copied"; setTimeout(() => btn.textContent = o, 1600); }
    toast("Receipt copied to clipboard", "success");
  } catch (e) {
    const ta = document.createElement("textarea");
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); toast("Receipt copied", "success"); }
    catch (_) { toast("Copy failed", "error"); }
    document.body.removeChild(ta);
  }
}

function printChangeReceipt() {
  const d = window._lastChangeReceiptData;
  if (!d) { toast("No receipt data", "error"); return; }

  const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);
  let w, frame;
  if (isSafari) {
    w = window.open("", "_blank", "width:480,height:700");
    if (!w) { toast("Pop-up blocked — allow pop-ups to print", "error"); return; }
  } else {
    frame = document.getElementById("_chg-print-frame");
    if (frame) frame.remove();
    frame = document.createElement("iframe");
    frame.id = "_chg-print-frame";
    frame.style.cssText = "position:fixed;top:-9999px;left:-9999px;width:0;height:0;border:none;";
    document.body.appendChild(frame);
    w = frame.contentWindow;
  }

  const messName = currentMess?.name || "Mess";
  const dt = d.timestamp.toLocaleString("en-IN", { day:"2-digit", month:"short", year:"numeric", hour:"2-digit", minute:"2-digit", hour12:true });
  const receiptNo = "CHG-" + d.timestamp.getFullYear() + String(d.timestamp.getMonth()+1).padStart(2,"0") + String(d.timestamp.getDate()).padStart(2,"0") + "-" + String(d.timestamp.getHours()).padStart(2,"0") + String(d.timestamp.getMinutes()).padStart(2,"0");
  const isFullyReturned = d.newCarry === 0 && !(d.stillDue > 0.01);
  const fmtTkP = v => "৳" + Number(v).toLocaleString("en-IN", { minimumFractionDigits:0, maximumFractionDigits:2 });

  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Change Receipt — ${d.member.name}</title>
  <style>*{box-sizing:border-box;margin:0;padding:0;}body{font-family:'Segoe UI',Arial,sans-serif;background:#fff;color:#222;padding:28px 24px;max-width:440px;margin:0 auto;}
  .head{text-align:center;padding-bottom:16px;border-bottom:2px dashed #ccc;margin-bottom:16px;}.head-icon{font-size:32px;line-height:1;margin-bottom:6px;}.head-name{font-size:22px;font-weight:700;}.head-sub{font-size:10px;color:#888;text-transform:uppercase;letter-spacing:.8px;margin-top:3px;}
  .badge{display:inline-block;margin-top:8px;padding:3px 12px;border-radius:20px;font-size:10px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;}.badge-ok{background:#e8f8f0;color:#27ae60;border:1px solid #b2dfce;}.badge-fwd{background:#fef9ee;color:#d4950a;border:1px solid #f5d78a;}
  .meta{display:grid;grid-template-columns:1fr 1fr;gap:6px 14px;background:#f7f7f7;border-radius:8px;padding:10px 14px;margin-bottom:14px;border:1px solid #eee;}.ml{display:flex;flex-direction:column;gap:1px;}.ml-lbl{font-size:9px;text-transform:uppercase;letter-spacing:.6px;color:#999;}.ml-val{font-size:12px;font-weight:600;color:#222;}
  .hero{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;background:#fef9ee;border:2px solid #d4950a;border-radius:10px;margin-bottom:14px;}.hero-lbl{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.8px;color:#d4950a;}.hero-sub{font-size:11px;color:#999;margin-top:2px;}.hero-amt{font-size:26px;font-weight:800;color:#d4950a;}
  .sec{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.9px;color:#aaa;display:flex;align-items:center;gap:8px;margin:14px 0 7px;}.sec::after{content:'';flex:1;height:1px;background:#ddd;}
  .row{display:flex;justify-content:space-between;align-items:center;padding:10px 13px;background:#f7f7f7;border-radius:7px;margin-bottom:6px;}.row-left{display:flex;align-items:center;gap:10px;}.row-ico{font-size:18px;line-height:1;}.row-lbl{font-size:13px;font-weight:600;color:#222;}.row-sub{font-size:10px;color:#888;margin-top:1px;}.row-val{font-size:15px;font-weight:800;}
  .divider{border:none;border-top:2px dashed #ccc;margin:14px 0;}.net{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;border-radius:10px;margin-top:12px;font-weight:800;font-size:15px;}.net-ok{background:#e8f8f0;border:2px solid #b2dfce;}.net-fwd{background:#fef9ee;border:2px solid #d4950a;}
  .foot{text-align:center;padding:12px 0 2px;border-top:2px dashed #ccc;margin-top:16px;}.foot-txt{font-size:10px;color:#aaa;letter-spacing:.4px;}
  @media print{body{padding:16px 14px;}@page{margin:10mm;size:A5;}}</style></head><body>
  <div class="head"><div class="head-icon">${ic("send")}</div><div class="head-name">${escapeHtml(messName)}</div><div class="head-sub">Change &amp; Carry Forward Receipt</div>
  <span class="badge ${isFullyReturned ? 'badge-ok' : 'badge-fwd'}">${isFullyReturned ? "" + ic("check") + " Fully Returned" : (d.stillDue > 0.01 ? ic("clock") + " Partially Returned" : ic("undo") + " Partially Carried")}</span></div>
  <div class="meta">
    <div class="ml"><span class="ml-lbl">Receipt No.</span><span class="ml-val" style="font-family:monospace;font-size:11px">${receiptNo}</span></div>
    <div class="ml"><span class="ml-lbl">Date &amp; Time</span><span class="ml-val" style="font-size:11px">${dt}</span></div>
    <div class="ml" style="margin-top:5px"><span class="ml-lbl">Member</span><span class="ml-val">${d.member.name}</span></div>
    <div class="ml" style="margin-top:5px"><span class="ml-lbl">Settlement Month</span><span class="ml-val">${d.monthLabel}</span></div>
  </div>
  <div class="hero"><div><div class="hero-lbl">Overpaid (Change Owed)</div><div class="hero-sub">Member paid more than net payable</div></div><div class="hero-amt">${fmtTkP(d.totalChange)}</div></div>
  <div class="sec">Breakdown</div>
  ${d.cashNow > 0 ? `<div class="row"><div class="row-left"><span class="row-ico">${ic("cash")}</span><div><div class="row-lbl">Cash Returned Now</div><div class="row-sub">Handed back to ${d.member.name}</div></div></div><span class="row-val" style="color:#27ae60">${fmtTkP(d.cashNow)}</span></div>` : ""}
  ${d.newCarry > 0 ? `<div class="row" style="border:1px solid #aed6f1"><div class="row-left"><span class="row-ico">${ic("undo")}</span><div><div class="row-lbl">Carried to ${d.nextMonthLabel}</div><div class="row-sub">Reduces utility total due next month</div></div></div><span class="row-val" style="color:#2980b9">${fmtTkP(d.newCarry)}</span></div>` : ""}
  <hr class="divider">
  <div class="net ${isFullyReturned ? 'net-ok' : 'net-fwd'}"><span>Change Status</span><span style="color:${isFullyReturned ? '#27ae60' : '#d4950a'}">${isFullyReturned ? "" + ic("check") + " Fully returned" : _retStatus(d, fmtTkP)}</span></div>
  <div class="foot"><div class="foot-txt">— Generated by ${escapeHtml(messName)} Manager —</div></div>
  </body></html>`);
  w.document.close();
  if (isSafari) { setTimeout(() => { w.focus(); w.print(); }, 250); }
  else { frame.onload = () => setTimeout(() => { w.focus(); w.print(); }, 250); }
}

