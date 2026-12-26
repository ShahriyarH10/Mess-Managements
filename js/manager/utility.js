/* ═══════════════════════════════════════════════
   MANAGER — Utility: bills entry, payment tracking
   ═══════════════════════════════════════════════ */
/* ═══════════════════════════════════════════
   ROOM RENT
═══════════════════════════════════════════ */
function renderRent(el) {
  const n = new Date();
  const curY = n.getFullYear();
  const yearOpts = Array.from({length:8},(_,i)=>curY-3+i)
    .map(y=>`<option${y===curY?" selected":""}>${y}</option>`).join("");
  el.innerHTML=`<div class="topbar">
    <div><div class="page-title">Room Rent</div><div class="page-sub">Set each member's rent and correct paid totals — record cash in Collect Payment to give a receipt</div></div>
    <div class="topbar-actions"><div class="ut-pick">
      <select class="input" id="rent-month" aria-label="Month" data-on-change="loadRentMonth()">${MONTHS.map((m,i)=>`<option value="${i}"${i===n.getMonth()?" selected":""}>${m}</option>`).join("")}</select>
      <select class="input" id="rent-year" aria-label="Year" data-on-change="loadRentMonth()">${yearOpts}</select>
    </div></div>
  </div>
  <div class="content dk">
    <div class="card">
      <div id="rent-stats" class="ut-summary"></div>
      <div class="ut-rows" id="rent-rows"><div class="loading"><div class="spinner"></div>Loading…</div></div>
      <div id="rent-advance"></div>
      <div class="ent-foot" style="padding:14px 0 0;border-top:0">
        <button class="btn btn-ghost" data-on-click="openMoveHouse()">${ic("home")} Move house</button>
        <button class="btn btn-ghost" data-on-click="markAllRentPaid()">${ic("check")} Mark all paid</button>
        <button class="btn btn-primary" data-on-click="saveRent()">${ic("save")} Save rent</button>
      </div>
    </div>
    <div class="card"><div class="dk-card-title"><span>${ic("clipboard")} Rent history</span></div><div id="rent-history"></div></div>
  </div>`;
  loadRentMonth(); loadRentHistory();
}

let _rentReplacement = 0; // new members' advances going into the shown month's rent

async function loadRentMonth() {
  members = await dbGetMembers(); buildInitialsMap(members);
  const month=parseInt(document.getElementById("rent-month")?.value||0);
  const year=parseInt(document.getElementById("rent-year")?.value||new Date().getFullYear());
  const key=monthKey(year,month);
  const {data:rec}=await getClient().from("rent").select("*").eq("mess_id",messId()).eq("month_key",key).maybeSingle();
  const earlier=await dbRentBefore(key);
  const wrap=document.getElementById("rent-rows"); if(!wrap) return;
  _rentReplacement=round2((rec?.entries||[]).reduce((s,e)=>s+Number(e.replacement_advance||0),0));
  wrap.innerHTML=`<div class="ut-row rent-row ut-row-head"><span>Member</span><span>Rent</span><span>Paid</span><span>Status</span><span>Note</span></div>`+members.filter(m=>memberActiveInMonth(m,key)).map((m,i)=>{
    const e=rentEntryFor(rec?.entries, m)||{};
    const due=rentShown(e, m, earlier);
    const used=Number(e.advance_used||0), net=rentDueOf({ rent: due, advance_used: used });
    const paid=Number(e.paid||0);
    const status=payStatus(e.status);
    const notes=e.notes||"";
    const col=avatarCol(i);
    return `<div class="ut-row rent-row" id="rr-${m.id}" data-status="${status}">
      <div class="dk-who"><span class="dk-av" style="background:${col.bg};color:${col.fg}">${avFace(m.id, m.name)}</span>${safeText(m.name)}${m.room ? `<span class="dk-mini" style="margin-left:4px">· ${safeText(m.room)}</span>` : ""}${used ? `<span class="dk-mini" style="margin-left:4px">· Covered by advance ${fmtTk(used)}</span>` : ""}</div>
      <div class="ml-amt ut-paid rent-due" data-cap="rent"><span>৳</span><input type="number" class="input input-sm" id="rd-${m.id}" aria-label="${safeText(m.name)}: rent" min="0" value="${due}" data-used="${used}" data-on-input="updRentDue('${m.id}')" title="Rent for this month"/></div>
      <div class="ml-amt ut-paid" data-cap="paid"><span>৳</span><input type="number" class="input input-sm" id="rp-${m.id}" aria-label="${safeText(m.name)}: paid" min="0" value="${paid}" data-due="${net}" data-on-input="updRentAutoStatus('${m.id}')" title="Amount paid"/></div>
      <select class="input input-sm ut-status" id="rs-${m.id}" aria-label="${safeText(m.name)}: status" data-on-change="rentStatusChanged('${m.id}')">
        <option value="paid"    ${status==="paid"   ?"selected":""}>Paid</option>
        <option value="partial" ${status==="partial"?"selected":""}>Partial</option>
        <option value="unpaid"  ${status==="unpaid" ?"selected":""}>Not paid</option>
      </select>
      <input type="text" class="input input-sm ut-note" id="rn-${m.id}" aria-label="${safeText(m.name)}: note" placeholder="Note" value="${escapeHtml(notes)}"/>
    </div>`;
  }).join("");
  const covered=document.getElementById("rent-advance"); if(covered) covered.innerHTML=advanceCoverList(rec?.entries);
  updRentSum();
}

/* What is still owed on a row: the Rent box minus what the advance covered. */
function _rowRentDue(input) {
  return rentDueOf({ rent: parseFloat(input.value || 0), advance_used: Number(input.dataset.used || 0) });
}

function updRentDue(memberId) {
  const dueInput=document.getElementById("rd-"+memberId);
  const paidInput=document.getElementById("rp-"+memberId);
  if(!dueInput||!paidInput) return;
  paidInput.dataset.due=_rowRentDue(dueInput);
  updRentAutoStatus(memberId);
}

/* Auto-update status when paid amount changes */
function updRentAutoStatus(memberId) {
  const dueInput  = document.getElementById("rd-"+memberId);
  const paidInput = document.getElementById("rp-"+memberId);
  const statSel   = document.getElementById("rs-"+memberId);
  if (!dueInput || !paidInput || !statSel) { updRentSum(); return; }
  const due  = _rowRentDue(dueInput);
  const paid = parseFloat(paidInput.value || 0);
  if (paid <= 0 && !(due === 0 && Number(dueInput.dataset.used || 0) > 0)) statSel.value = "unpaid";
  else if (paid >= due) statSel.value = "paid";
  else                  statSel.value = "partial";
  rentStatusChanged(memberId);
  updRentSum();
}

/* Tint the member row by its status (CSS: .ut-row[data-status]). */
function rentStatusChanged(memberId) {
  const row = document.getElementById("rr-" + memberId), sel = document.getElementById("rs-" + memberId);
  if (row && sel) row.dataset.status = sel.value;
}

function updRentSum() {
  let due=0, paid=0;
  members.forEach(m=>{
    const di=document.getElementById("rd-"+m.id);
    const pi=document.getElementById("rp-"+m.id);
    if(!di||!pi) return;
    due+=_rowRentDue(di);
    paid+=parseFloat(pi.value||0);
  });
  const el=document.getElementById("rent-stats"); if(!el) return;
  const replacement=_rentReplacement;
  const out=round2(due-paid), rate=due>0?Math.min(100,Math.round((paid/due)*100)):0;
  const month=parseInt(document.getElementById("rent-month")?.value||0);
  el.innerHTML=`
    <div class="dk-card-title" style="margin-bottom:10px"><span>${ic("home")} ${MONTHS[month]} rent</span><span class="dk-legend"><b style="color:var(--text)">${rate}%</b>&nbsp;collected</span></div>
    <div class="ent-pills">
      <span class="ent-pill">Total due <b>${fmtTk(due)}</b></span>
      <span class="ent-pill ent-g">Collected <b>${fmtTk(paid)}</b></span>
      <span class="ent-pill">Outstanding <b style="color:${out>0?"var(--red)":"var(--green)"}">${out>0?fmtTk(out):ic("check")+" None"}</b></span>
    </div>
    ${replacement ? `<div class="dk-mini">Replacement advance ${fmtTk(replacement)} is paid to the landlord with this month's rent</div>` : ""}
    <div class="dk-bar ut-progress"><i style="width:${rate}%;background:${rate>=100?"var(--green)":"var(--warn)"}"></i></div>`;
}

function markAllRentPaid() {
  members.forEach(m=>{
    const rd=document.getElementById("rd-"+m.id);
    const rp=document.getElementById("rp-"+m.id);
    const rs=document.getElementById("rs-"+m.id);
    if(rd&&rp&&rs){ const due=_rowRentDue(rd); rp.value=due; rp.dataset.due=due; rs.value="paid"; rentStatusChanged(m.id); }
  });
  updRentSum();
}

function saveRent() { return runOnce("rent", "saveRent()", _saveRent); }
async function _saveRent() {
  if (!requireManager('saveRent')) return;
  if (hasNegativeAmount(members.flatMap(m => ["rd-" + m.id, "rp-" + m.id]))) return;
  const month=parseInt(document.getElementById("rent-month")?.value||0);
  const year=parseInt(document.getElementById("rent-year")?.value||new Date().getFullYear());
  const key=monthKey(year,month);
  if (await isMonthLocked(key)) { toast(monthLabelFromKey(key) + " is locked — unlock it first", "error"); return; }
  // only who lived here that month (joined / left dates) — see memberActiveInMonth
  const shown=members.filter(m=>memberActiveInMonth(m,key));
  const listed=shown.map(m=>({
    member_id: m.id,
    name:   m.name,
    rent:   parseFloat(document.getElementById("rd-"+m.id)?.value||0),
    paid:   parseFloat(document.getElementById("rp-"+m.id)?.value||0),
    status: document.getElementById("rs-"+m.id)?.value||"unpaid",
    notes:  cleanText(document.getElementById("rn-"+m.id)?.value||""),
  }));
  try{
    const stored = await mustRead(getClient().from("rent").select("entries").eq("mess_id", messId()).eq("month_key", key).maybeSingle());
    const low = listed.map((row, i) => mergeRentRow(rentEntryFor(stored?.entries, shown[i]), row)).find(coverExceedsRent);
    if (low) { toast(`${_decodeName(low.name)}'s rent can't be lower than the ${fmtTk(low.advance_used)} covered by advance — press Undo first`, "error"); return; }
    // Room Rent is where totals are corrected — it records no receipts (cash goes
    // through Collect Payment, which does). Read only to keep former members' entries.
    const before = await mustRead(getClient().from("rent").select("entries").eq("mess_id", messId()).eq("month_key", key).maybeSingle());
    // the form lists current members only: keep everyone else's entries (former members) as they are
    const others = (before?.entries || []).filter(e => !shown.some(m => rentEntryFor([e], m)));
    const entries = [...listed.map((row, i) => mergeRentRow(rentEntryFor(before?.entries, shown[i]), row)), ...others];
    await dbUpsertRent(month,year,key,entries);
    const diffs = [];
    shown.forEach(m => {
      const a = rentEntryFor(before?.entries, m) || {}, b = rentEntryFor(listed, m) || {}, n = auditName(m.name);
      diffs.push(...auditDiffs([[`${n} rent`, auditTk(a.rent), auditTk(b.rent)], [`${n} paid`, auditTk(a.paid), auditTk(b.paid)]]));
    });
    if (diffs.length) await logAudit(before ? "update" : "create", "rent", key, auditLine(`Room Rent ${monthLabelFromKey(key)}`, diffs), { changes: diffs });
    toast("Rent saved","success");
    loadRentHistory();
  }catch(e){ toast("Error: "+e.message,"error"); }
}

async function loadRentHistory() {
  const wrap = document.getElementById("rent-history");
  if (!wrap) return;
  wrap.innerHTML = '<div class="loading"><div class="spinner"></div>Loading…</div>';
  const { data: all } = await getClient().from("rent").select("*").eq("mess_id", messId()).order("month_key", { ascending: false });
  if (!all?.length) { wrap.innerHTML = '<div class="empty">No rent records yet</div>'; return; }

  wrap.innerHTML = all.slice(0, 12).map(r => {
    const es    = r.entries || [];
    const due   = es.reduce((s, e) => s + rentDueOf(e), 0);
    const paid  = es.reduce((s, e) => s + Number(e.paid || 0), 0);
    const rate  = due > 0 ? Math.min(100, Math.round((paid / due) * 100)) : 0;
    const done  = es.filter(e => e.status === "paid").length;
    const left  = es.filter(e => e.status !== "paid").map(e => safeText(String(e.name || "").split(" ")[0]));
    const st    = done === es.length && es.length ? "ok" : paid > 0 ? "mid" : "bad";
    return `<div class="rh-row">
      <div class="rh-month"><b>${monthLabelFromKey(r.month_key)}</b><span>${done}/${es.length} paid</span></div>
      <div class="rh-bar"><div class="dk-bar"><i style="width:${rate}%;background:${st === "ok" ? "var(--green)" : st === "mid" ? "var(--warn)" : "var(--red)"}"></i></div>
        <span class="rh-left">${left.length ? "Pending: " + left.slice(0, 4).join(", ") + (left.length > 4 ? ` +${left.length - 4}` : "") : "All cleared"}</span></div>
      <div class="rh-amt"><b style="color:var(--green)">${fmtTk(paid)}</b><span>of ${fmtTk(due)}</span></div>
      <span class="dk-chip ${st}">${rate}%</span>
    </div>`;
  }).join("");
}
