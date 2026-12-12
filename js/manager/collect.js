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
        <select class="input" id="cp-month" style="width:148px">${opts.monthOptions}</select>
        <select class="input" id="cp-year"  style="width:92px">${opts.yearOptions}</select>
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
    .cp-cards-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:12px;}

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
    .cp-carry-tag.is-accent{border-color:var(--accent);background:var(--accent-bg);color:var(--accent);}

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
    {bg:'rgba(212,168,83,.15)',color:'var(--accent)'},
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
            <div class="cp-mcard-name">${m.name}${m.left_at ? ' <span class="badge" style="font-size:9px" title="Moved out — settling their last month">left</span>' : ''}</div>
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
            <input type="number" class="input cp-amt-input" id="cp-amt-${m.id}"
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
    {bg:'rgba(212,168,83,.15)',color:'var(--accent)'},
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
            <div class="cp-mcard-name">${m.name}${m.left_at ? ' <span class="badge" style="font-size:9px" title="Moved out — settling their last month">left</span>' : ''}</div>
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
            <input type="number" class="input cp-amt-input" id="ret-amt-${m.id}"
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
      const entries = withRentEntries(latestRent?.entries, members);   // keeps former members' entries
      const target = rentEntryFor(entries, m);
      target.paid = round2(Number(target.paid || 0) + allocRent);
      target.status = target.paid <= 0           ? "unpaid"
                    : target.paid >= target.rent ? "paid"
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

/* ═════════════════════════════════════════════════════════════════
   Credit Receipt — compact modal for Mess Owes drawdown
   ═════════════════════════════════════════════════════════════════ */
function buildCreditReceiptText(d) {
  const messName = currentMess?.name || "Mess";
  const dt = d.timestamp.toLocaleString("en-IN", {
    day:"2-digit", month:"short", year:"numeric",
    hour:"2-digit", minute:"2-digit", hour12:true
  });
  const lines = [];
  lines.push(`CREDIT DRAWDOWN NOTICE`);
  lines.push(`─────────────────────`);
  lines.push(`Mess:    ${messName}`);
  lines.push(`Member:  ${d.member.name}`);
  lines.push(`Month:   ${d.monthLabel}`);
  lines.push(`Date:    ${dt}`);
  lines.push(``);
  lines.push(`Mess owed total:  ${fmtTk(d.messOwes)}`);
  lines.push(`─────────────────────`);
  if (d.cashNow > 0)  lines.push(`Cash handed back now:  ${fmtTk(d.cashNow)}`);
  if (d.newCarry > 0) lines.push(`Carried to ${d.nextMonthLabel}:  ${fmtTk(d.newCarry)}`);
  if (d.stillDue > 0.01) lines.push(`Still to return:  ${fmtTk(d.stillDue)}`);
  lines.push(`─────────────────────`);
  lines.push(d.stillDue > 0.01
    ? `Credit still to return: ${fmtTk(d.stillDue)}`
    : d.newCarry > 0
    ? `Remaining credit carried forward: ${fmtTk(d.newCarry)}`
    : `Credit fully settled`);
  lines.push(``);
  lines.push(`— sent from ${messName} manager`);
  return lines.join("\n");
}

function showCreditReceipt(d) {
  const messName = currentMess?.name || "Mess";
  const dt = d.timestamp.toLocaleString("en-IN", {
    day:"2-digit", month:"short", year:"numeric",
    hour:"2-digit", minute:"2-digit", hour12:true
  });

  const receiptNo = "CRD-"
    + d.timestamp.getFullYear()
    + String(d.timestamp.getMonth()+1).padStart(2,"0")
    + String(d.timestamp.getDate()).padStart(2,"0")
    + "-" + String(d.timestamp.getHours()).padStart(2,"0")
    + String(d.timestamp.getMinutes()).padStart(2,"0");

  const isFullySettled = d.newCarry === 0 && !(d.stillDue > 0.01);

  const phoneRaw = (d.member.phone || "").replace(/[^\d]/g, "");
  const phone = phoneRaw.length === 11 && phoneRaw.startsWith("0")
    ? "880" + phoneRaw.slice(1) : phoneRaw;
  const text = buildCreditReceiptText(d);
  const waUrl = phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;

  const html = `
  <style>
    #crdt-modal{font-family:var(--font);max-width:420px;margin:0 auto;}
    .crdt-head{text-align:center;padding:4px 0 16px;border-bottom:2px dashed var(--border2);margin-bottom:16px;}
    .crdt-head-icon{font-size:30px;line-height:1;margin-bottom:6px;}
    .crdt-head-name{font-family:var(--font-serif);font-size:21px;font-weight:700;color:var(--text);}
    .crdt-head-sub{font-size:10px;color:var(--text3);letter-spacing:.8px;text-transform:uppercase;margin-top:3px;}
    .crdt-badge{display:inline-block;margin-top:8px;padding:3px 10px;border-radius:20px;font-size:10px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;}
    .crdt-badge-ok{background:var(--green-bg);color:var(--green);border:1px solid rgba(76,175,130,.3);}
    .crdt-badge-fwd{background:var(--blue-bg,rgba(52,152,219,.1));color:var(--blue);border:1px solid rgba(52,152,219,.3);}
    .crdt-meta{display:grid;grid-template-columns:1fr 1fr;gap:6px 12px;background:var(--bg3);border-radius:8px;padding:10px 14px;margin-bottom:14px;}
    .crdt-ml{display:flex;flex-direction:column;gap:1px;}
    .crdt-ml span:first-child{font-size:9px;text-transform:uppercase;letter-spacing:.6px;color:var(--text3);}
    .crdt-ml span:last-child{font-size:12px;font-weight:600;color:var(--text);}
    .crdt-hero{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;background:var(--green-bg);border:2px solid rgba(76,175,130,.45);border-radius:10px;margin-bottom:14px;}
    .crdt-hero-lbl{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.8px;color:var(--green);}
    .crdt-hero-sub{font-size:11px;color:var(--text3);margin-top:2px;}
    .crdt-hero-amt{font-size:26px;font-weight:800;color:var(--green);}
    .crdt-sec{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.9px;color:var(--text3);display:flex;align-items:center;gap:8px;margin:14px 0 7px;}
    .crdt-sec::after{content:'';flex:1;height:1px;background:var(--border2);}
    .crdt-row{display:flex;justify-content:space-between;align-items:center;padding:10px 13px;background:var(--bg3);border-radius:7px;margin-bottom:6px;}
    .crdt-row-left{display:flex;align-items:center;gap:10px;}
    .crdt-row-ico{font-size:18px;line-height:1;}
    .crdt-row-lbl{font-size:13px;font-weight:600;color:var(--text);}
    .crdt-row-sub{font-size:10px;color:var(--text3);margin-top:1px;}
    .crdt-row-val{font-size:15px;font-weight:800;}
    .crdt-hr{border:none;border-top:2px dashed var(--border2);margin:14px 0;}
    .crdt-net{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;border-radius:10px;margin-top:12px;font-weight:800;font-size:15px;}
    .crdt-net-ok{background:var(--green-bg);border:2px solid rgba(76,175,130,.45);}
    .crdt-net-fwd{background:var(--bg3);border:2px solid var(--blue);}
    .crdt-foot{text-align:center;padding:12px 0 2px;border-top:2px dashed var(--border2);margin-top:14px;}
    .crdt-foot-txt{font-size:10px;color:var(--text3);letter-spacing:.4px;}
    .crdt-btns{display:flex;gap:7px;flex-wrap:wrap;margin-top:14px;}
    .crdt-btns .btn{flex:1;min-width:90px;justify-content:center;}
  </style>

  <div id="crdt-modal">

    <!-- ── Header ── -->
    <div class="crdt-head">
      <div class="crdt-head-icon">${ic("bank")}</div>
      <div class="crdt-head-name">${escapeHtml(messName)}</div>
      <div class="crdt-head-sub">Credit Drawdown Receipt</div>
      <span class="crdt-badge ${isFullySettled ? 'crdt-badge-ok' : 'crdt-badge-fwd'}">
        ${isFullySettled ? "" + ic("check") + " Fully Settled" : (d.stillDue > 0.01 ? ic("clock") + " Partially Returned" : ic("undo") + " Partially Carried")}
      </span>
    </div>

    <!-- ── Meta grid ── -->
    <div class="crdt-meta">
      <div class="crdt-ml">
        <span>Receipt No.</span>
        <span style="font-family:monospace;font-size:11px">${receiptNo}</span>
      </div>
      <div class="crdt-ml">
        <span>Date &amp; Time</span>
        <span style="font-size:11px">${dt}</span>
      </div>
      <div class="crdt-ml" style="margin-top:5px">
        <span>Member</span>
        <span>${d.member.name}</span>
      </div>
      <div class="crdt-ml" style="margin-top:5px">
        <span>Settlement Month</span>
        <span>${d.monthLabel}</span>
      </div>
    </div>

    <!-- ── Mess owed hero ── -->
    <div class="crdt-hero">
      <div>
        <div class="crdt-hero-lbl">Mess Owed to Member</div>
        <div class="crdt-hero-sub">Total credit for ${d.monthLabel}</div>
      </div>
      <div class="crdt-hero-amt">${fmtTk(d.messOwes)}</div>
    </div>

    <!-- ── Breakdown ── -->
    <div class="crdt-sec">Credit Breakdown</div>

    ${d.cashNow > 0 ? `
    <div class="crdt-row">
      <div class="crdt-row-left">
        <span class="crdt-row-ico">${ic("cash")}</span>
        <div>
          <div class="crdt-row-lbl">Cash Handed Back</div>
          <div class="crdt-row-sub">Given to ${d.member.name} now</div>
        </div>
      </div>
      <span class="crdt-row-val" style="color:var(--green)">${fmtTk(d.cashNow)}</span>
    </div>` : ""}

    ${d.newCarry > 0 ? `
    <div class="crdt-row" style="border:1px solid var(--blue)">
      <div class="crdt-row-left">
        <span class="crdt-row-ico">${ic("undo")}</span>
        <div>
          <div class="crdt-row-lbl">Carried to ${d.nextMonthLabel}</div>
          <div class="crdt-row-sub">Auto-deducted from utility bills</div>
        </div>
      </div>
      <span class="crdt-row-val" style="color:var(--blue)">${fmtTk(d.newCarry)}</span>
    </div>` : ""}

    ${d.cashNow === 0 && d.newCarry === 0 ? `
    <div class="crdt-row" style="color:var(--text3);font-size:12px;justify-content:center">
      No action recorded.
    </div>` : ""}

    <hr class="crdt-hr">

    <!-- ── Final status ── -->
    <div class="crdt-net ${isFullySettled ? 'crdt-net-ok' : 'crdt-net-fwd'}">
      <span>Credit Status</span>
      <span style="color:${isFullySettled ? 'var(--green)' : 'var(--blue)'}">
        ${isFullySettled ? "" + ic("check") + " Fully settled" : _retStatus(d, fmtTk)}
      </span>
    </div>

    <!-- ── Footer ── -->
    <div class="crdt-foot">
      <div class="crdt-foot-txt">— Generated by ${escapeHtml(messName)} Manager —</div>
      ${d.member.phone ? "" : `<div style="font-size:10px;color:var(--text3);margin-top:4px">${ic("lightbulb")} Add ${d.member.name}'s phone to enable direct WhatsApp</div>`}
    </div>

    <!-- ── Actions ── -->
    <div class="crdt-btns">
      <button class="btn btn-primary btn-sm" data-on-click="copyCreditReceipt(this)">${ic("clipboard")} Copy</button>
      <a class="btn btn-sm" href="${waUrl}" target="_blank" rel="noopener"
         style="background:#25D366;border:1px solid #1fb759;color:#fff;display:flex;align-items:center;justify-content:center;gap:4px;text-decoration:none;border-radius:var(--radius-sm)">
        ${ic("message")} WhatsApp
      </a>
      <button class="btn btn-ghost btn-sm" data-on-click="printCreditReceipt()">${ic("print")} Print</button>
      <button class="btn btn-ghost btn-sm" data-on-click="closeModal()" style="margin-left:auto">${ic("x")} Close</button>
    </div>

  </div>`;

  window._lastCreditReceiptText = text;
  window._lastCreditReceiptData = d;
  document.getElementById("modal-content").innerHTML = html;
  document.querySelector(".modal").classList.remove("modal-wide");
  openModal();
}

async function copyCreditReceipt(btn) {
  const text = window._lastCreditReceiptText || "";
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

function printCreditReceipt() {
  const d = window._lastCreditReceiptData;
  if (!d) { toast("No receipt data", "error"); return; }

  const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);
  let w, frame;
  if (isSafari) {
    w = window.open("", "_blank", "width=480,height=700");
    if (!w) { toast("Pop-up blocked — allow pop-ups to print", "error"); return; }
  } else {
    frame = document.getElementById("_crdt-print-frame");
    if (frame) frame.remove();
    frame = document.createElement("iframe");
    frame.id = "_crdt-print-frame";
    frame.style.cssText = "position:fixed;top:-9999px;left:-9999px;width:0;height:0;border:none;";
    document.body.appendChild(frame);
    w = frame.contentWindow;
  }

  const messName = currentMess?.name || "Mess";
  const dt = d.timestamp.toLocaleString("en-IN", {
    day:"2-digit", month:"short", year:"numeric",
    hour:"2-digit", minute:"2-digit", hour12:true,
  });
  const receiptNo = "CRD-"
    + d.timestamp.getFullYear()
    + String(d.timestamp.getMonth()+1).padStart(2,"0")
    + String(d.timestamp.getDate()).padStart(2,"0")
    + "-" + String(d.timestamp.getHours()).padStart(2,"0")
    + String(d.timestamp.getMinutes()).padStart(2,"0");

  const isFullySettled = d.newCarry === 0 && !(d.stillDue > 0.01);
  const fmtTkP = (v) => "৳" + Number(v).toLocaleString("en-IN", {minimumFractionDigits:0, maximumFractionDigits:2});

  w.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Credit Receipt — ${d.member.name}</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0;}
    body{font-family:'Segoe UI',Arial,sans-serif;background:#fff;color:#222;padding:28px 24px;max-width:440px;margin:0 auto;}
    .head{text-align:center;padding-bottom:16px;border-bottom:2px dashed #ccc;margin-bottom:16px;}
    .head-icon{font-size:32px;line-height:1;margin-bottom:6px;}
    .head-name{font-size:22px;font-weight:700;}
    .head-sub{font-size:10px;color:#888;text-transform:uppercase;letter-spacing:.8px;margin-top:3px;}
    .badge{display:inline-block;margin-top:8px;padding:3px 12px;border-radius:20px;font-size:10px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;}
    .badge-ok{background:#e8f8f0;color:#27ae60;border:1px solid #b2dfce;}
    .badge-fwd{background:#ebf5fb;color:#2980b9;border:1px solid #aed6f1;}
    .meta{display:grid;grid-template-columns:1fr 1fr;gap:6px 14px;background:#f7f7f7;border-radius:8px;padding:10px 14px;margin-bottom:14px;border:1px solid #eee;}
    .ml{display:flex;flex-direction:column;gap:1px;}
    .ml-lbl{font-size:9px;text-transform:uppercase;letter-spacing:.6px;color:#999;}
    .ml-val{font-size:12px;font-weight:600;color:#222;}
    .hero{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;background:#e8f8f0;border:2px solid #b2dfce;border-radius:10px;margin-bottom:14px;}
    .hero-lbl{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.8px;color:#27ae60;}
    .hero-sub{font-size:11px;color:#999;margin-top:2px;}
    .hero-amt{font-size:26px;font-weight:800;color:#27ae60;}
    .sec{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.9px;color:#aaa;display:flex;align-items:center;gap:8px;margin:14px 0 7px;}
    .sec::after{content:'';flex:1;height:1px;background:#ddd;}
    .row{display:flex;justify-content:space-between;align-items:center;padding:10px 13px;background:#f7f7f7;border-radius:7px;margin-bottom:6px;}
    .row-left{display:flex;align-items:center;gap:10px;}
    .row-ico{font-size:18px;line-height:1;}
    .row-lbl{font-size:13px;font-weight:600;color:#222;}
    .row-sub{font-size:10px;color:#888;margin-top:1px;}
    .row-val{font-size:15px;font-weight:800;}
    .divider{border:none;border-top:2px dashed #ccc;margin:14px 0;}
    .net{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;border-radius:10px;margin-top:12px;font-weight:800;font-size:15px;}
    .net-ok{background:#e8f8f0;border:2px solid #b2dfce;}
    .net-fwd{background:#ebf5fb;border:2px solid #aed6f1;}
    .foot{text-align:center;padding:12px 0 2px;border-top:2px dashed #ccc;margin-top:16px;}
    .foot-txt{font-size:10px;color:#aaa;letter-spacing:.4px;}
    @media print{body{padding:16px 14px;}@page{margin:10mm;size:A5;}}
  </style>
</head>
<body>
  <div class="head">
    <div class="head-icon">${ic("bank")}</div>
    <div class="head-name">${escapeHtml(messName)}</div>
    <div class="head-sub">Credit Drawdown Receipt</div>
    <span class="badge ${isFullySettled ? 'badge-ok' : 'badge-fwd'}">${isFullySettled ? "" + ic("check") + " Fully Settled" : (d.stillDue > 0.01 ? ic("clock") + " Partially Returned" : ic("undo") + " Partially Carried")}</span>
  </div>

  <div class="meta">
    <div class="ml"><span class="ml-lbl">Receipt No.</span><span class="ml-val" style="font-family:monospace;font-size:11px">${receiptNo}</span></div>
    <div class="ml"><span class="ml-lbl">Date &amp; Time</span><span class="ml-val" style="font-size:11px">${dt}</span></div>
    <div class="ml" style="margin-top:5px"><span class="ml-lbl">Member</span><span class="ml-val">${d.member.name}</span></div>
    <div class="ml" style="margin-top:5px"><span class="ml-lbl">Settlement Month</span><span class="ml-val">${d.monthLabel}</span></div>
  </div>

  <div class="hero">
    <div>
      <div class="hero-lbl">Mess Owed to Member</div>
      <div class="hero-sub">Total credit for ${d.monthLabel}</div>
    </div>
    <div class="hero-amt">${fmtTkP(d.messOwes)}</div>
  </div>

  <div class="sec">Credit Breakdown</div>

  ${d.cashNow > 0 ? `
  <div class="row">
    <div class="row-left">
      <span class="row-ico">${ic("cash")}</span>
      <div>
        <div class="row-lbl">Cash Handed Back</div>
        <div class="row-sub">Given to ${d.member.name} now</div>
      </div>
    </div>
    <span class="row-val" style="color:#27ae60">${fmtTkP(d.cashNow)}</span>
  </div>` : ""}

  ${d.newCarry > 0 ? `
  <div class="row" style="border:1px solid #aed6f1">
    <div class="row-left">
      <span class="row-ico">${ic("undo")}</span>
      <div>
        <div class="row-lbl">Carried to ${d.nextMonthLabel}</div>
        <div class="row-sub">Auto-deducted from utility bills</div>
      </div>
    </div>
    <span class="row-val" style="color:#2980b9">${fmtTkP(d.newCarry)}</span>
  </div>` : ""}

  <hr class="divider">

  <div class="net ${isFullySettled ? 'net-ok' : 'net-fwd'}">
    <span>Credit Status</span>
    <span style="color:${isFullySettled ? '#27ae60' : '#2980b9'}">
      ${isFullySettled ? "" + ic("check") + " Fully settled" : _retStatus(d, fmtTkP)}
    </span>
  </div>

  <div class="foot">
    <div class="foot-txt">— Generated by ${escapeHtml(messName)} Manager —</div>
  </div>
</body>
</html>`);
  w.document.close();
  if (isSafari) {
    setTimeout(() => { w.focus(); w.print(); }, 250);
  } else {
    frame.onload = function() { setTimeout(() => { w.focus(); w.print(); }, 250); };
  }
}
