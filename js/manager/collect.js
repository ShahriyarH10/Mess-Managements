/* ═══════════════════════════════════════════════
   MANAGER — Collect Payment (Quick Settle)
   Member hands over cash → auto-split proportionally
   between Meal-balance, Utility and Room Rent for the
   selected settlement month. Excess → "Change to return".

   NEW: Mess Owes Credit
   When netPayable < 0, the mess owes the member money.
   Manager can draw a custom amount from that credit.
   Any remaining credit carries forward to the next
   month's utility record as bills.mess_credit[memberName].
   calcMemberSettlement picks that up to offset next month.

   Writes to existing tables only:
     • utility_payments.payments[name].paid       (utility cash)
     • utility_payments.payments[name].meal_paid  (meal cash)
     • utility_payments.bills.mess_credit[name]   (carry-fwd credit)
     • rent.entries[i].paid                        (rent cash)
   ═══════════════════════════════════════════════ */

let _collectCtx = null;

async function renderCollect(el) {
  const n = new Date();
  const opts = buildMonthOptions(n.getMonth(), n.getFullYear());

  el.innerHTML = `
  <div class="topbar">
    <div>
      <div class="page-title">Collect Payment</div>
      <div class="page-sub">Enter the cash a member hands over — it splits automatically</div>
    </div>
  </div>
  <div class="content">

    <!-- Month picker + how-it-works -->
    <div class="card" style="margin-bottom:14px">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <select class="input" id="cp-month" aria-label="Month" style="width:148px">${opts.monthOptions}</select>
        <select class="input" id="cp-year" aria-label="Year"  style="width:92px">${opts.yearOptions}</select>
        <button class="btn btn-primary btn-sm" data-on-click="loadCollectMonth()" style="gap:6px">
          ${ic("refresh")} Load
        </button>
      </div>

      <!-- Compact how-it-works pills -->
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:14px">
        <div class="cp-pill cp-pill-red">
          <span class="cp-pill-num">1</span>
          <div>
            <div class="cp-pill-title">Enter cash received</div>
            <div class="cp-pill-body">Type how much the member handed you</div>
          </div>
        </div>
        <div class="cp-pill cp-pill-amber">
          <span class="cp-pill-num">2</span>
          <div>
            <div class="cp-pill-title">Split previews live</div>
            <div class="cp-pill-body">Auto-fills: Prev.Due → Rent → Utility → Meal</div>
          </div>
        </div>
        <div class="cp-pill cp-pill-green">
          <span class="cp-pill-num">3</span>
          <div>
            <div class="cp-pill-title">Hit Save</div>
            <div class="cp-pill-body">Overpay? Change shown — carry forward if needed</div>
          </div>
        </div>
      </div>
    </div>

    <!-- Member "Give Payment" requests waiting for confirmation -->
    <div id="cp-pending-wrap"></div>

    <!-- Same payment saved twice: flagged here so the manager can remove the copy -->
    <div id="cp-dupes"></div>

    <!-- Member payment cards -->
    <div id="cp-table-wrap">
      <div class="empty" style="padding:32px;text-align:center">
        <div style="font-size:32px;margin-bottom:8px">${ic("cash")}</div>
        <div style="font-size:14px;color:var(--text2)">Pick a month above and click <b>${ic("refresh")} Load</b></div>
      </div>
    </div>

    <!-- Return Amount section — overpaid change + negative balance, merged -->
    <div class="card" id="cp-return-card" style="display:none;margin-top:14px">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:14px">
        <div style="width:34px;height:34px;border-radius:50%;background:var(--green-bg);border:1.5px solid var(--green);display:flex;align-items:center;justify-content:center;font-size:17px;flex-shrink:0">${ic("cash")}</div>
        <div>
          <div style="font-weight:700;font-size:14px;color:var(--green)">Return Amount to These Members</div>
          <div style="font-size:12px;color:var(--text3);margin-top:1px">Overpaid change and negative balances — hand cash back now or carry it forward</div>
        </div>
      </div>
      <div id="cp-return-wrap"></div>
    </div>

    <!-- Every confirmed receipt of this month — reverse a wrongly entered one -->
    <div id="cp-receipts"></div>

  </div>

  <style>
    /* ── Receipts this month ── */
    .cp-rc-row{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:10px 0;border-top:1px solid var(--border);}
    .cp-rc-main{flex:1;min-width:240px;font-size:13px;}
    .cp-rc-meta{font-size:11px;color:var(--text3);margin-left:4px;}
    .cp-rc-chips{display:flex;flex-wrap:wrap;gap:5px;margin-top:5px;}
    .cp-rc-chip{font-size:11px;padding:2px 7px;border-radius:99px;background:var(--bg3);border:1px solid var(--border);color:var(--text2);display:inline-flex;align-items:center;gap:4px;}
    .cp-rc-actions{display:flex;gap:6px;}
    .cp-rc-why{flex-basis:100%;order:3;font-size:11px;color:var(--warn);display:flex;gap:5px;align-items:flex-start;line-height:1.4;}
    .cp-rc-rev:hover{color:var(--red);border-color:var(--red);}

    /* ── How-it-works pills ── */
    .cp-pill{display:flex;align-items:flex-start;gap:10px;padding:10px 14px;border-radius:var(--radius-sm);border:1px solid var(--border);background:var(--bg3);flex:1;min-width:180px;}
    /* how-to steps are instructions, not statuses: all neutral, brand-numbered */
    .cp-pill-red,.cp-pill-amber,.cp-pill-green{border-color:var(--border);background:var(--bg3);}
    .cp-pill-num{width:22px;height:22px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:800;flex-shrink:0;margin-top:1px;}
    .cp-pill-red .cp-pill-num,.cp-pill-amber .cp-pill-num,.cp-pill-green .cp-pill-num{background:var(--accent);color:#0f0f0f;}
    .cp-pill-title{font-size:12px;font-weight:700;color:var(--text);}
    .cp-pill-body{font-size:11px;color:var(--text2);margin-top:2px;line-height:1.4;}

    /* ── Member payment cards grid ── */
    .cp-cards-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(340px,100%),1fr));gap:12px;}

    /* ── Individual member card ── */
    .cp-mcard{background:var(--bg2);border:1.5px solid var(--border);border-radius:var(--radius);padding:16px;transition:border-color .2s,box-shadow .2s;}
    .cp-mcard:hover{border-color:var(--border2);box-shadow:0 4px 20px var(--shadow);}
    .cp-mcard.cp-mcard-active{border-color:var(--accent);box-shadow:0 0 0 3px rgba(212,168,83,.12);}

    /* header row */
    .cp-mcard-head{display:flex;align-items:center;gap:10px;margin-bottom:14px;}
    .cp-mcard-ret{position:relative;}
    .cp-mcard-ret .cp-mcard-head{padding-right:26px;}
    .cp-mcard-x{position:absolute;top:8px;right:8px;width:24px;height:24px;border-radius:50%;border:1px solid var(--border2);background:var(--bg3);color:var(--text3);font-size:12px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:color .15s,border-color .15s,background .15s,transform .2s;}
    .cp-mcard-x:hover{color:var(--red);border-color:var(--red);background:var(--red-bg);transform:rotate(90deg);}

    .cp-mcard-avatar{width:36px;height:36px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;flex-shrink:0;}
    .cp-mcard-name{font-size:15px;font-weight:700;color:var(--text);}
    .cp-mcard-total{margin-left:auto;text-align:right;}
    .cp-mcard-total-lbl{font-size:10px;color:var(--text3);text-transform:uppercase;letter-spacing:.5px;}
    .cp-mcard-total-val{font-size:18px;font-weight:800;line-height:1.1;}

    /* breakdown bars */
    .cp-breakdown{display:flex;flex-direction:column;gap:6px;margin-bottom:14px;}
    .cp-brow{display:flex;align-items:center;gap:8px;}
    .cp-brow-ico{font-size:13px;width:18px;text-align:center;flex-shrink:0;}
    .cp-brow-lbl{font-size:12px;color:var(--text2);flex:1;}
    .cp-brow-bar-wrap{flex:2;height:5px;background:var(--bg4);border-radius:99px;overflow:hidden;}
    .cp-brow-bar{height:100%;border-radius:99px;transition:width .4s var(--ease-spring);}
    .cp-brow-val{font-size:12px;font-weight:600;width:68px;text-align:right;flex-shrink:0;}

    /* amount input area */
    .cp-input-row{display:flex;align-items:center;gap:8px;margin-bottom:10px;}
    .cp-amt-input{flex:1;font-size:18px!important;font-weight:700!important;padding:10px 13px!important;border-radius:var(--radius-sm)!important;text-align:right;}
    .cp-amt-input:focus{box-shadow:0 0 0 3px rgba(212,168,83,.18)!important;}
    .cp-save-btn{padding:10px 18px!important;font-size:13px!important;white-space:nowrap;}

    /* live split preview chips */
    .cp-split-preview{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:4px;min-height:26px;}
    .cp-chip{display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border-radius:99px;font-size:11px;font-weight:600;}
    .cp-chip-pd{background:var(--red-bg);color:var(--red);border:1px solid rgba(224,82,82,.25);}
    .cp-chip-rent{background:var(--c-rent-bg);color:var(--c-rent);border:1px solid color-mix(in srgb,var(--c-rent) 30%,transparent);}
    .cp-chip-util{background:var(--c-util-bg);color:var(--c-util);border:1px solid color-mix(in srgb,var(--c-util) 30%,transparent);}
    .cp-chip-meal{background:var(--c-meal-bg);color:var(--c-meal);border:1px solid color-mix(in srgb,var(--c-meal) 30%,transparent);}
    .cp-chip-change{background:var(--green-bg);color:var(--green);border:1px solid rgba(76,175,130,.3);}

    /* prev-due warning banner */
    .cp-prevdue-banner{display:flex;align-items:center;gap:8px;padding:7px 11px;background:var(--red-bg);border:1px solid rgba(224,82,82,.25);border-radius:var(--radius-sm);margin-bottom:10px;font-size:12px;color:var(--red);font-weight:600;}

    /* credit applied note */
    .cp-credit-note{font-size:11px;color:var(--blue);display:flex;align-items:center;gap:5px;margin-top:4px;}

    /* high-visibility carry-forward / applied-credit tag */
    .cp-carry-tag{display:inline-flex;align-items:center;gap:5px;margin-top:6px;padding:3px 10px;border-radius:999px;font-size:11px;font-weight:800;letter-spacing:.2px;border:1px solid var(--blue);background:var(--blue-bg,rgba(91,155,213,.14));color:var(--blue);}
    .cp-carry-tag.is-green{border-color:var(--green);background:var(--green-bg);color:var(--green);}
    .cp-carry-tag.is-accent{border-color:var(--accent);background:var(--accent-bg);color:var(--accent-text);}

    /* Mess-owes & Change tables (simplified) */
    .cp-simple-row{display:flex;align-items:center;gap:12px;padding:12px 14px;background:var(--bg3);border-radius:var(--radius-sm);margin-bottom:8px;flex-wrap:wrap;}
    .cp-simple-name{font-weight:700;font-size:14px;color:var(--text);flex:1;min-width:80px;}
    .cp-simple-amt-lbl{font-size:11px;color:var(--text3);}
    .cp-simple-amt-val{font-size:16px;font-weight:800;}
    .cp-simple-input{width:130px!important;}
    .cp-simple-carry{font-size:12px;color:var(--blue);font-weight:600;min-width:90px;text-align:right;}
  </style>`;

  await loadCollectMonth();
}

function getCollectKey() {
  const month = parseInt(document.getElementById("cp-month")?.value ?? new Date().getMonth());
  const year  = parseInt(document.getElementById("cp-year")?.value  ?? new Date().getFullYear());
  return { month, year, key: monthKey(year, month) };
}

async function loadCollectMonth() {
  members = await dbGetMembers(); buildInitialsMap(members);
  const { month, year, key } = getCollectKey();
  const next     = nextMonth(month, year);

  const [allMeals, allBazar, allRentArr, allUtilR, utilNextR] = await Promise.all([
    dbGetAll("meals"),
    dbGetAll("bazar"),
    dbGetAll("rent"),
    getClient().from("utility_payments").select("*").eq("mess_id", messId()),
    getClient().from("utility_payments").select("*").eq("mess_id", messId()).eq("month_key", next.key).maybeSingle(),
  ]);

  const allUtilArr = allUtilR.data || [];
  const rentByKey = {}; allRentArr.forEach(r => { rentByKey[r.month_key] = r; });
  const utilByKey = {}; allUtilArr.forEach(u => { utilByKey[u.month_key] = u; });
  const prevKey = previousMonthFromKey(key).key;

  const utilRec     = utilByKey[key]     || null;
  const utilRecPrev = utilByKey[prevKey] || null;
  const rentRec     = rentByKey[key]     || null;
  const utilRecNext = utilNextR.data     || null;

  // Existing carry-forward credits stored in NEXT month's bills
  const existingCredits       = utilRecNext?.bills?.mess_credit    || {};
  // Change carry-forward credits (from overpayment) also stored in next month's bills
  const existingChangeCredits = utilRecNext?.bills?.change_credit  || {};
  // Pending change (overpayment not yet resolved) stored in CURRENT month's bills
  const pendingChangeBills    = utilRec?.bills?.pending_change     || {};

  // Current members + anyone who moved out recently and still owes for their last month
  const roster = settlementRoster(key);
  const perMember = {};
  roster.forEach(m => {
    const p = calcMemberSettlement(m, allMeals, allBazar, rentRec, utilRec, utilRecPrev, key);

    // Carry-forward: outstanding net due, walked back through every unpaid
    // month (not just the immediately-previous one — see calcPrevDueForMember).
    const prevDue     = calcPrevDueForMember(m, allMeals, allBazar, allRentArr, allUtilArr, key);
    const prevDuePaid = round2(Number((utilRec?.payments || {})[m.name]?.prev_due_paid || 0));

    perMember[m.id] = {
      name:          m.name,
      mealCost:      p.mealCost,
      memberBazar:   p.memberBazar,
      mealPaid:      p.mealPaid,
      utilDue:       round2(Math.max(0, p.prepaidUtility + p.postpaidUtility - p.messCredit)),
      utilPaid:      p.utilityPaid,
      rentDue:       p.roomRent,
      rentPaid:      p.roomRentPaid,
      netPayable:    p.netPayable,
      messCredit:    p.messCredit,
      creditPaid:    p.creditPaid || 0,
      prevDue,
      prevDuePaid,
      existingCarryCredit:  round2(Number(existingCredits[m.name]       || 0)),
      // Persisted pending change — survives page reload
      pendingChange:        round2(Number(pendingChangeBills[m.name]    || 0)),
      existingChangeCredit: round2(Number(existingChangeCredits[m.name] || 0)),
    };
  });

  // This month's confirmed receipts — decides which Return Amount cards can be reversed
  let receipts = [];
  try { receipts = (await dbGetMemberPayments({ status: "confirmed", limit: 1000 })).filter(p => p.month_key === key); }
  catch (_) { /* receipts.sql not run yet — nothing to reverse */ }

  _collectCtx = { roster, month, year, key, prevKey, nextMonth: next, utilRec, utilRecNext, rentRec, perMember, existingCredits, existingChangeCredits, receipts };
  buildCollectTable();
  buildReturnTable();
  buildReceiptsTable();
  await loadPendingPayments();
  await loadDuplicateReceipts();
}

function buildCollectTable() {
  const wrap = document.getElementById("cp-table-wrap");
  if (!wrap) return;
  const roster = _collectCtx.roster || members;
  if (!roster.length) { wrap.innerHTML = '<div class="empty">No members in this mess</div>'; return; }

  // Show members whose net (this month + any old unpaid dues) is positive.
  // A meal surplus that more than covers their dues moves them to the
  // "Return Amount" section instead — never both.
  const owing = roster.filter(m => {
    const r = _collectCtx.perMember[m.id];
    return r && round2(Number(r.netPayable || 0) + Number(r.prevDue || 0)) > 0.01;
  });

  if (!owing.length) {
    wrap.innerHTML = `
      <div style="text-align:center;padding:36px 20px">
        <div style="font-size:40px;margin-bottom:10px">${ic("checkCircle", "ic-green")}</div>
        <div style="font-size:16px;font-weight:700;color:var(--text);margin-bottom:4px">All settled!</div>
        <div style="font-size:13px;color:var(--text3)">Every member has paid up for this month.</div>
      </div>`;
    return;
  }

  // Avatar colour palette (cycles through members)
  const avatarColors = [
    {bg:'rgba(212,168,83,.15)',color:'var(--accent-text)'},
    {bg:'rgba(91,155,213,.15)',color:'var(--blue)'},
    {bg:'rgba(76,175,130,.15)',color:'var(--green)'},
    {bg:'rgba(224,82,82,.15)',color:'var(--red)'},
    {bg:'rgba(167,139,250,.15)',color:'var(--purple)'},
  ];

  const cards = owing.map((m, idx) => {
    const r       = _collectCtx.perMember[m.id];
    const mealRem = round2(r.mealCost - r.memberBazar - r.mealPaid);
    const utilRem = round2(Math.max(0, r.utilDue - r.utilPaid));
    const rentRem = round2(Math.max(0, r.rentDue - r.rentPaid));
    const pd      = round2(r.prevDue || 0);
    const total   = round2(r.netPayable + pd);
    const prefill = total > 0 ? total : '';

    // Bar widths (as % of total, for visual)
    const barTotal = Math.max(0.01, pd + Math.max(0, mealRem) + utilRem + rentRem);
    const pctPd   = Math.round((pd / barTotal) * 100);
    const pctMeal = Math.round((Math.max(0, mealRem) / barTotal) * 100);
    const pctUtil = Math.round((utilRem / barTotal) * 100);
    const pctRent = Math.round((rentRem / barTotal) * 100);

    const av = avatarColors[idx % avatarColors.length];

    return `
      <div class="cp-mcard" id="cpr-${m.id}">
        <div class="cp-mcard-head">
          <div class="cp-mcard-avatar" style="background:${av.bg};color:${av.color}">${avFace(m.id, m.name)}</div>
          <div>
            <div class="cp-mcard-name">${m.name}${hasLeft(m) ? ' <span class="badge" style="font-size:9px" title="Moved out — settling their last month">left</span>' : ''}</div>
            ${r.messCredit > 0 ? `<span class="cp-carry-tag is-green" title="Carry-forward credit from a previous month, reducing this month's total">${ic("undo")} −${fmtTk(r.messCredit)} carried-forward credit</span>` : ''}
          </div>
          <div class="cp-mcard-total">
            <div class="cp-mcard-total-lbl">Total due</div>
            <div class="cp-mcard-total-val" id="cp-net-${m.id}" style="color:${total > 0 ? 'var(--red)' : 'var(--green)'}">${total > 0 ? fmtTk(total) : '' + ic("check") + ' Clear'}</div>
          </div>
        </div>

        ${pd > 0.01 ? `
          <div class="cp-prevdue-banner" id="cp-pd-disp-${m.id}">
            ${ic("alert", "ic-amber")} ${fmtTk(pd)} unpaid from last month
          </div>
        ` : `<div id="cp-pd-disp-${m.id}" style="display:none"></div>`}

        <div class="cp-breakdown">
          ${pd > 0.01 ? `
          <div class="cp-brow">
            <span class="cp-brow-ico">${ic("rewind")}</span>
            <span class="cp-brow-lbl">Prev. Month Due</span>
            <div class="cp-brow-bar-wrap"><div class="cp-brow-bar" style="width:${pctPd}%;background:var(--red)"></div></div>
            <span class="cp-brow-val" id="cp-pd-bar-${m.id}" style="color:var(--red)">${fmtTk(pd)}</span>
          </div>` : ''}
          <div class="cp-brow">
            <span class="cp-brow-ico">${ic("home")}</span>
            <span class="cp-brow-lbl">Rent</span>
            <div class="cp-brow-bar-wrap"><div class="cp-brow-bar" style="width:${pctRent}%;background:var(--c-rent)"></div></div>
            <span class="cp-brow-val" id="cp-rr-${m.id}" style="color:${rentRem > 0 ? 'var(--red)' : 'var(--green)'}">${rentRem > 0 ? fmtTk(rentRem) : '' + ic("check") + ' 0'}</span>
          </div>
          <div class="cp-brow">
            <span class="cp-brow-ico">${ic("zap")}</span>
            <span class="cp-brow-lbl">Utility</span>
            <div class="cp-brow-bar-wrap"><div class="cp-brow-bar" style="width:${pctUtil}%;background:var(--c-util)"></div></div>
            <span class="cp-brow-val" id="cp-ur-${m.id}" style="color:${utilRem > 0 ? 'var(--red)' : 'var(--green)'}">${utilRem > 0 ? fmtTk(utilRem) : '' + ic("check") + ' 0'}</span>
          </div>
          <div class="cp-brow">
            <span class="cp-brow-ico">${ic("meal")}</span>
            <span class="cp-brow-lbl">Meal Balance</span>
            <div class="cp-brow-bar-wrap"><div class="cp-brow-bar" style="width:${pctMeal}%;background:var(--c-meal)"></div></div>
            <span class="cp-brow-val" id="cp-mr-${m.id}" style="color:${mealRem > 0 ? 'var(--red)' : mealRem < 0 ? 'var(--green)' : 'var(--text3)'}">${mealRem > 0 ? fmtTk(mealRem) : mealRem < 0 ? '+'+fmtTk(Math.abs(mealRem)) : '' + ic("check") + ' 0'}</span>
          </div>
        </div>

        <div class="cp-split-preview" id="cp-split-${m.id}" style="display:none">
          <span class="cp-chip cp-chip-pd"     id="cp-apd-${m.id}" style="display:none">${ic("rewind")} ৳0</span>
          <span class="cp-chip cp-chip-rent"   id="cp-ar-${m.id}"  style="display:none">${ic("home")} ৳0</span>
          <span class="cp-chip cp-chip-util"   id="cp-au-${m.id}"  style="display:none">${ic("zap")} ৳0</span>
          <span class="cp-chip cp-chip-meal"   id="cp-am-${m.id}"  style="display:none">${ic("meal")} ৳0</span>
          <span class="cp-chip cp-chip-change" id="cp-ch-${m.id}"  style="display:none">${ic("send")} Change ৳0</span>
        </div>

        <div class="cp-input-row">
          <div style="position:relative;flex:1">
            <span style="position:absolute;left:12px;top:50%;transform:translateY(-50%);font-size:15px;font-weight:700;color:var(--text3);pointer-events:none">৳</span>
            <input type="number" class="input cp-amt-input" id="cp-amt-${m.id}" aria-label="Cash received from ${safeText(m.name)}"
              min="0" step="1" placeholder="0.00"
              style="padding-left:26px!important"
              value="${prefill}"
              data-on-input="onCollectAmtInput('${m.id}')"
              data-on-focus="this.closest('.cp-mcard').classList.add('cp-mcard-active')"
              data-on-blur="this.closest('.cp-mcard').classList.remove('cp-mcard-active')"/>
          </div>
          <button class="btn btn-primary cp-save-btn" data-on-click="saveCollectRow('${m.id}')">
            Save
          </button>
        </div>
      </div>`;
  }).join('');

  wrap.innerHTML = `
    <div class="cp-cards-grid">${cards}</div>
    <div style="margin-top:12px;display:flex;gap:8px;">
      <button class="btn btn-ghost btn-sm" data-on-click="loadCollectMonth()">${ic("refresh")} Refresh</button>
    </div>`;

  // Trigger split calculation for all pre-filled inputs
  owing.forEach(m => {
    const r = _collectCtx.perMember[m.id];
    const total = round2(r.netPayable + (r.prevDue || 0));
    if (total > 0) onCollectAmtInput(m.id);
  });
}
/* Live preview + save for the "Mess owes" drawdown now live in
   saveReturnRow / _applyCreditPortion above (merged Return Amount section). */

/* computeSplit3 (the Prev.Due → Rent → Util → Meal waterfall) lives in core/helpers.js —
   members' Give Payment page uses it too. */

function onCollectAmtInput(memberId) {
  if (!_collectCtx) return;
  const r = _collectCtx.perMember[memberId];
  if (!r) return;
  const amt     = parseFloat(document.getElementById("cp-amt-" + memberId)?.value || 0);
  const mealRem = round2(r.mealCost - r.memberBazar - r.mealPaid);
  const utilRem = round2(Math.max(0, r.utilDue - r.utilPaid));
  const rentRem = round2(Math.max(0, r.rentDue - r.rentPaid));
  const prevDue = round2(r.prevDue || 0);
  const { allocMeal, allocUtil, allocRent, allocPrevDue, change } = computeSplit3(amt, mealRem, utilRem, rentRem, prevDue);

  // Show/hide the chip row
  const splitEl = document.getElementById("cp-split-" + memberId);
  if (splitEl) splitEl.style.display = amt > 0 ? "flex" : "none";

  // Helper: update a chip — show if value > 0, hide if 0
  const setChip = (id, label, v) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (v > 0) {
      el.innerHTML = label + " " + fmtTk(v);   // label is an icon (ic()), v a number
      el.style.display = "inline-flex";
    } else {
      el.style.display = "none";
    }
  };
  setChip("cp-apd-" + memberId, "" + ic("rewind") + "",         allocPrevDue);
  setChip("cp-ar-"  + memberId, "" + ic("home") + "",         allocRent);
  setChip("cp-au-"  + memberId, "" + ic("zap") + "",         allocUtil);
  setChip("cp-am-"  + memberId, "" + ic("meal") + "",        allocMeal);
  setChip("cp-ch-"  + memberId, "" + ic("send") + " Change", change);
}

function saveCollectRow(memberId) {
  return runOnce("collect:" + memberId, `saveCollectRow('${memberId}')`, () => _saveCollectRow(memberId));
}
async function _saveCollectRow(memberId) {
  if (!requireManager('saveCollectRow')) return;
  if (!_collectCtx) return;
  if (!(await ensureMonthOpen(_collectCtx.key))) return;
  const ctx = _collectCtx;
  const r = ctx.perMember[memberId];
  const m = memberById(memberId);
  if (!r || !m) return;

  const amt = parseFloat(document.getElementById("cp-amt-" + memberId)?.value || 0);
  if (amt <= 0) { toast("Enter an amount first", "error"); return; }

  const mealRem = round2(r.mealCost - r.memberBazar - r.mealPaid);
  const utilRem = round2(Math.max(0, r.utilDue - r.utilPaid));
  const rentRem = round2(Math.max(0, r.rentDue - r.rentPaid));
  const prevDue = round2(r.prevDue || 0);
  const { allocMeal, allocUtil, allocRent, allocPrevDue, change } = computeSplit3(amt, mealRem, utilRem, rentRem, prevDue);
  const dueBefore = round2(r.netPayable + prevDue);

  try {
    /* ── 1) Update utility_payments — utility paid + meal_paid + prev_due_paid live here ── */
    if (allocUtil > 0 || allocMeal > 0 || allocPrevDue > 0) {
      const latestUtil = await mustRead(getClient().from("utility_payments")
        .select("*").eq("mess_id", messId()).eq("month_key", ctx.key).maybeSingle());
      const bills    = latestUtil?.bills    || {};
      const payments = { ...(latestUtil?.payments || {}) };
      const cur      = payments[m.name] || {};
      const newPaid         = round2(Number(cur.paid          || 0) + allocUtil);
      const newMeal         = round2(Number(cur.meal_paid     || 0) + allocMeal);
      const newPrevDuePaid  = round2(Number(cur.prev_due_paid || 0) + allocPrevDue);
      const status   = newPaid <= 0           ? "unpaid"
                     : newPaid >= r.utilDue   ? "paid"
                     : "partial";
      payments[m.name] = {
        ...cur,                 // keep credit_paid and any other recorded fields
        paid:          newPaid,
        meal_paid:     newMeal,
        prev_due_paid: newPrevDuePaid,
        status,
        notes:         cleanText(cur.notes || ""),
      };
      await dbUpsertUtility(ctx.month, ctx.year, ctx.key, bills, payments);
    }

    /* ── 2) Update rent ─────────────────────────────────────────── */
    if (allocRent > 0) {
      const latestRent = await mustRead(getClient().from("rent")
        .select("*").eq("mess_id", messId()).eq("month_key", ctx.key).maybeSingle());
      const entries = withRentEntries(latestRent?.entries, members.filter(x => x.id === m.id || memberActiveInMonth(x, ctx.key)));   // keeps former members' entries
      const target = rentEntryFor(entries, m);
      target.paid = round2(Number(target.paid || 0) + allocRent);
      target.status = target.paid <= 0           ? "unpaid"
                    : target.paid >= rentDueOf(target) ? "paid"
                    : "partial";
      await dbUpsertRent(ctx.month, ctx.year, ctx.key, entries);
    }

    /* ── 3) Refresh in-memory ctx ── */
    r.utilPaid    = round2(r.utilPaid    + allocUtil);
    r.rentPaid    = round2(r.rentPaid    + allocRent);
    r.mealPaid    = round2(r.mealPaid    + allocMeal);
    r.prevDuePaid = round2(r.prevDuePaid + allocPrevDue);
    r.prevDue     = round2(Math.max(0, r.prevDue - allocPrevDue));
    r.netPayable  = round2(r.netPayable  - allocMeal - allocUtil - allocRent);

    const newMealRem = round2(r.mealCost - r.memberBazar - r.mealPaid);
    const newUtilRem = round2(Math.max(0, r.utilDue - r.utilPaid));
    const newRentRem = round2(Math.max(0, r.rentDue - r.rentPaid));
    const newTotal   = round2(r.netPayable + r.prevDue);

    const setCell = (id, txt, color) => {
      const el = document.getElementById(id);
      if (el) { el.innerHTML = txt; if (color) el.style.color = color; }
    };
    setCell("cp-pd-disp-" + memberId,
      r.prevDue > 0 ? `<span title="Unpaid from last month">${fmtTk(r.prevDue)}</span>` : "—",
      r.prevDue > 0 ? "var(--red)" : "var(--text3)");
    setCell("cp-mr-" + memberId,
      newMealRem > 0
        ? `<span style="color:var(--red)">${fmtTk(newMealRem)}</span>`
        : newMealRem < 0
          ? `<span style="color:var(--green)" title="Bazar credit (৳${fmtTk(Math.abs(mealRem))}) covers meal — no meal payment needed">surplus ${fmtTk(Math.abs(mealRem))}</span>`
          : `<span style="color:var(--green)">${ic("check")} 0</span>`);
    setCell("cp-ur-" + memberId, newUtilRem > 0 ? fmtTk(newUtilRem) : "" + ic("check") + " 0", newUtilRem > 0 ? "var(--red)" : "var(--green)");
    setCell("cp-rr-" + memberId, newRentRem > 0 ? fmtTk(newRentRem) : "" + ic("check") + " 0", newRentRem > 0 ? "var(--red)" : "var(--green)");
    setCell("cp-net-" + memberId,
      newTotal > 0
        ? `<b style="color:var(--red)">${fmtTk(newTotal)}</b>`
        : r.netPayable < 0
          ? `<b style="color:var(--green)">Get ${fmtTk(Math.abs(r.netPayable))}</b>`
          : `<b style="color:var(--green)">${ic("check")} Settled</b>`);

    const amtEl = document.getElementById("cp-amt-" + memberId);
    if (amtEl) amtEl.value = "";
    onCollectAmtInput(memberId);

    // If member is now owed (netPayable < 0), rebuild the return section
    if (r.netPayable < 0) {
      buildReturnTable();
    }

    // If there's change to return, persist it to DB and show change table
    if (change > 0) {
      r.pendingChange = round2((r.pendingChange || 0) + change);

      // Persist to current month's bills.pending_change so it survives reload
      try {
        const freshUtil = await mustRead(getClient().from("utility_payments")
          .select("*").eq("mess_id", messId()).eq("month_key", ctx.key).maybeSingle());
        const freshBills    = { ...(freshUtil?.bills    || {}) };
        const freshPayments = freshUtil?.payments || {};
        const pendingMap    = { ...(freshBills.pending_change || {}) };
        pendingMap[m.name]  = r.pendingChange;
        freshBills.pending_change = pendingMap;
        await dbUpsertUtility(ctx.month, ctx.year, ctx.key, freshBills, freshPayments);
      } catch (_) { /* non-critical — in-memory still works this session */ }

      buildReturnTable();
    }

    const parts = [];
    if (allocPrevDue > 0) parts.push(`Prev.Due ${fmtTk(allocPrevDue)}`);
    if (allocMeal    > 0) parts.push(`Meal ${fmtTk(allocMeal)}`);
    if (allocUtil    > 0) parts.push(`Util ${fmtTk(allocUtil)}`);
    if (allocRent    > 0) parts.push(`Rent ${fmtTk(allocRent)}`);
    const msg = change > 0
      ? `Saved — ${parts.join(" • ") || "—"} · Change: ${fmtTk(change)}`
      : `Saved — ${parts.join(" • ") || "—"}`;
    toast(msg, "success");

    // ── Re-fetch from DB so the table reflects exactly what was saved ──
    await loadCollectMonth();

    /* ── 4) Store it as a confirmed receipt, so the member sees it under My Receipts
             and it has a shareable link. The money is already saved above, so a
             failure here only costs the stored copy. ── */
    let saved = null;
    try {
      saved = await dbCreateManagerReceipt({
        memberId: m.id, memberName: m.name,
        monthKey: ctx.key, month: ctx.month, year: ctx.year,
        amount: amt, dueAtSubmit: dueBefore,
        split: { allocMeal, allocUtil, allocRent, allocPrevDue, change },
        stillDue: newTotal,
      });
      _paymentCache.set(saved.id, saved);
      // The month was reloaded before this receipt existed — add it so its
      // Return Amount card can offer ✕ (reverse) straight away.
      if (_collectCtx?.key === ctx.key) {
        _collectCtx.receipts = [saved, ...(_collectCtx.receipts || [])];
        buildReturnTable();
        buildReceiptsTable();
      }
    } catch (e) {
      console.warn("[Receipts] not stored:", e.message);
      toast("Payment saved, but its receipt was not stored: " + e.message, "error");
    }
    {
      const parts = [["Prev. due", allocPrevDue], ["Rent", allocRent], ["Utility", allocUtil], ["Meal", allocMeal], ["Change", change]]
        .filter(([, v]) => v > 0).map(([l, v]) => `${l} ${auditTk(v)}`);
      await logAudit("create", "collect", ctx.key,
        `Collected ${auditTk(amt)} from ${auditName(m.name)}${parts.length ? " — " + parts.join(", ") : ""}${saved ? " · receipt " + paymentReceiptNo(saved.receipt_no) : ""}`,
        { split: { allocMeal, allocUtil, allocRent, allocPrevDue, change }, receipt_id: saved?.id || null });
    }

    /* ── 5) Auto-open shareable receipt ─────────────────────────── */
    showCollectReceipt({
      member:        m,
      monthLabel:    monthLabelFromKey(ctx.key),
      amountReceived: amt,
      allocMeal, allocUtil, allocRent, allocPrevDue, change,
      newUtilRem, newRentRem, newMealRem,
      newNet:        r.netPayable,
      timestamp:     saved ? new Date(saved.created_at) : new Date(),
      receiptNo:     saved ? paymentReceiptNo(saved.receipt_no) : undefined,
      generatedBy:   escapeHtml(`Manager · ${currentUser?.name || "Manager"}`),
      link:          saved ? receiptLink(saved.id) : "",
    });
  } catch (e) {
    toast("Error: " + e.message, "error");
  }
}

