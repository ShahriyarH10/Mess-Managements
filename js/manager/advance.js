/* ═══════════════════════════════════════════════
   MANAGER — House advance: replace a member, move house
   members.advance = what the landlord still holds for a member.
   Using it moves an amount onto that month's rent entry:
     advance_used    what it covered
     advance_before  the member's advance before that (makes retry and undo safe)
     replaced_by / replacement_advance  set when someone takes their place
     advance_reduced set once Move house has lowered the member's advance
     house_advance   on the new house's first month: the advance recorded for that house
   The writes are not one transaction, so every step can be run again.
═══════════════════════════════════════════════ */

/* One member's figures for a month, whether or not the advance was already applied. */
function coverRow(member, entry) {
  const done = Number(entry?.advance_used || 0) > 0;
  const before = round2(Number((done ? entry.advance_before : member.advance) || 0));
  const applied = applyAdvance(entry, before);
  const used = done ? round2(Number(entry.advance_used)) : applied.used;
  return {
    member, entry: applied.entry, before, used, left: round2(before - used),
    rent: Number(entry?.rent || 0), paid: Number(entry?.paid || 0),
    pays: round2(Math.max(0, rentDueOf(applied.entry) - Number(entry?.paid || 0))),
  };
}

function planReplacement({ leaver, lastMonth, rent, paid, advance, entry }) {
  const row = coverRow(leaver, entry || { rent, paid });
  if (row.before <= 0) throw new Error("The leaving member has no advance saved. Enter it under Edit first.");
  if (round2(advance) !== row.before) throw new Error(`The new advance must be the same as the leaving member's (${row.before})`);
  const [y, m] = lastMonth.split("-").map(Number);
  return {
    joined: monthKey(m === 12 ? y + 1 : y, m % 12) + "-01",
    leftAt: `${lastMonth}-${new Date(y, m, 0).getDate()}`,
    used: row.used, leaverPays: row.pays,
    houseReceives: round2(row.before + row.paid + row.pays),
  };
}

/* Undo puts advance_before back, so the member's advance must still be what the
   cover left (not a newer one). The flag marks an undo that stopped half way. */
function canUndoCover(member, entry) {
  return !!entry?.advance_restoring
    || round2(Number(member.advance || 0)) === round2(Number(entry?.advance_before || 0) - Number(entry?.advance_used || 0));
}

/* The new house's advance was already recorded in one of these months. */
const _hasHouseAdvance = (m, months) => (months || []).some(r => rentEntryFor(r.entries, m)?.house_advance != null);

/* later: rent of the months after this one. A member whose old advance is already
   dealt with counts as having none, so a second run can't take the new house's. */
function planMove(list, entries, later) {
  return list.map(m => {
    const entry = rentEntryFor(entries, m);
    return coverRow(entry?.advance_reduced || _hasHouseAdvance(m, later) ? { ...m, advance: 0 } : m, entry);
  });
}

/* Money still held from the house before `key`: it must be used or returned, not replaced. */
function isOldAdvance(m, key, since) {
  return Number(m.advance || 0) > 0 && !_hasHouseAdvance(m, since)
    && !(m.joined && String(m.joined).slice(0, 10) >= key + "-01");
}

function _nextKey(key) {
  const [y, m] = key.split("-").map(Number);
  return monthKey(m === 12 ? y + 1 : y, m % 12);
}

function _prevKey(key) {
  const [y, m] = key.split("-").map(Number);
  return m === 1 ? monthKey(y - 1, 11) : monthKey(y, m - 2);
}

/* ── Shared reads / writes ── */
async function _rentEntries(key) {
  const rec = await mustRead(getClient().from("rent").select("entries").eq("mess_id", messId()).eq("month_key", key).maybeSingle());
  return (rec?.entries || []).map(e => ({ ...e }));
}

const _saveEntries = (key, entries) => dbUpsertRent(Number(key.slice(5)) - 1, Number(key.slice(0, 4)), key, entries);

async function _reduceAdvance(row) {
  // only if not reduced yet, so a retry never overwrites a newer advance
  if (row.used > 0 && Number(row.member.advance || 0) === row.before) await dbSetAdvance(row.member.id, row.left);
}

async function _reloadMembers() { members = await dbGetMembers(); buildInitialsMap(members); }

function _monthFields(prefix, onChange, label = "Last month", key = "") {
  const now = thisMonth();
  const month = key ? Number(key.slice(5)) - 1 : now.month, year = key ? Number(key.slice(0, 4)) : now.year;
  const on = onChange ? ` data-on-change="${onChange}"` : "";
  return `<div class="grid-2">
    <div class="field"><label>${label}</label><select class="input" id="${prefix}-month"${on}>${MONTHS.map((n, i) => `<option value="${i}"${i === month ? " selected" : ""}>${n}</option>`).join("")}</select></div>
    <div class="field"><label>Year</label><select class="input" id="${prefix}-year"${on}>${[year - 1, year, year + 1].map(y => `<option${y === year ? " selected" : ""}>${y}</option>`).join("")}</select></div>
  </div>`;
}

const _pickedMonth = (prefix) => monthKey(
  Number(document.getElementById(prefix + "-year").value),
  Number(document.getElementById(prefix + "-month").value));

const _val = (id) => document.getElementById(id)?.value || "";

/* ── Replace a member ── */
async function openReplaceFlow(id) {
  if (!requireManager("openReplaceFlow")) return;
  const m = members.find(x => x.id === id); if (!m) return;
  document.getElementById("modal-content").innerHTML = `
    <div class="modal-title">Replace ${escapeHtml(m.name)}</div>
    <div class="modal-sub">Their advance covers their last month's rent. The new member's advance fills their place in that month.</div>
    ${_monthFields("rx", `loadReplaceRent('${m.id}')`)}
    <div class="field"><label>${escapeHtml(m.name)}'s rent that month</label><input type="number" class="input" id="rx-rent" min="0"/></div>
    <div class="field"><label>New member's full name *</label><input type="text" class="input" id="rx-name"/></div>
    <div class="grid-2">
      <div class="field"><label>Username *</label><input type="text" class="input" id="rx-user"/></div>
      <div class="field"><label>Password *</label><input type="password" class="input" id="rx-pass" placeholder="Min 8 characters" autocomplete="new-password"/></div>
    </div>
    <div class="grid-2">
      <div class="field"><label>Room</label><input type="text" class="input" id="rx-room" value="${escapeHtml(m.room || "")}"/></div>
      <div class="field"><label>Phone</label><input type="text" class="input" id="rx-phone"/></div>
    </div>
    <div class="field"><label>New member's advance</label><input type="number" class="input" id="rx-advance" readonly/></div>
    <div class="modal-footer">
      <button class="btn btn-ghost" data-on-click="closeModal()">Cancel</button>
      <button class="btn btn-primary" data-on-click="previewReplace('${m.id}')">Preview</button>
    </div>`;
  openModal();
  await loadReplaceRent(id);
}

async function loadReplaceRent(id) {
  const m = members.find(x => x.id === id); if (!m) return;
  const key = _pickedMonth("rx");
  const entry = rentEntryFor(await _rentEntries(key), m);
  const earlier = await dbRentBefore(key);
  document.getElementById("rx-rent").value = rentShown(entry, m, earlier) || "";
  document.getElementById("rx-advance").value = coverRow(m, entry || {}).before;
}

async function previewReplace(id) {
  if (!requireManager("previewReplace")) return;
  const leaver = members.find(x => x.id === id); if (!leaver) return;
  if (leaver.role === "manager") { toast("Transfer the manager role before replacing this member", "error"); return; }
  const key = _pickedMonth("rx");
  const rent = round2(parseFloat(_val("rx-rent")) || 0);
  const d = {
    name: cleanText(_val("rx-name")), username: cleanText(_val("rx-user")), password: _val("rx-pass"),
    role: "member", room: cleanText(_val("rx-room")), phone: cleanText(_val("rx-phone")),
    advance: round2(parseFloat(_val("rx-advance")) || 0),
  };
  if (rent <= 0) { toast("Enter the rent for that month", "error"); return; }
  if (!d.name || !d.username) { toast("Name and username required", "error"); return; }
  if (d.password.length < 8) { toast("Password must be at least 8 characters", "error"); return; }
  if (await isMonthLocked(key)) { toast(monthLabelFromKey(key) + " is locked — unlock it first", "error"); return; }

  const entry = rentEntryFor(await _rentEntries(key), leaver);
  const current = { ...(entry || {}), rent, paid: Number(entry?.paid || 0) };
  let plan;
  try { plan = planReplacement({ leaver, lastMonth: key, advance: d.advance, entry: current }); }
  catch (e) { toast(e.message, "error"); return; }
  d.joined = plan.joined;

  // A retry after a failed save finds the new member already there
  const all = members.concat(formerMembers || []);
  const added = all.find(x => _sameName(_decodeName(x.username), d.username) && String(x.joined || "").slice(0, 10) === plan.joined && _sameName(_decodeName(x.name), d.name));
  if (!added && all.some(x => _sameName(_decodeName(x.name), d.name) || _sameName(_decodeName(x.username), d.username))) {
    toast("That name or username is already taken", "error"); return;
  }

  const name = _decodeName(leaver.name);
  const unused = round2(coverRow(leaver, current).left);
  closeModal();
  showConfirm({
    title: `Replace ${name}?`,
    body: `${monthLabelFromKey(key)}: ${name} pays ${fmtTk(plan.leaverPays)} rent (${fmtTk(plan.used)} covered by advance). `
      + `${d.name} pays ${fmtTk(d.advance)} advance, used as rent for this place. `
      + (unused > 0 ? `${fmtTk(unused)} of ${name}'s advance stays unused. ` : "")
      + `${name}'s last day is ${plan.leftAt}; ${d.name} starts ${plan.joined}.`,
    confirmLabel: "Replace member",
    danger: false,
    onConfirm: () => runOnce("replace", null, () => _saveReplacement(id, key, rent, d, plan, added)),
  });
}

async function _saveReplacement(leaverId, key, rent, d, plan, added) {
  try {
    const leaver = members.find(x => x.id === leaverId);
    if (!added) {
      await dbSaveMember({ ...d, password: await hashPassword(d.password) });
      await _reloadMembers();
      added = members.find(x => _sameName(_decodeName(x.username), d.username));
    }
    const entries = await _rentEntries(key);
    let entry = rentEntryFor(entries, leaver);
    if (!entry) {
      entry = { member_id: leaver.id, name: leaver.name, rent, paid: 0, status: "unpaid", notes: "" };
      entries.push(entry);
    }
    entry.rent = rent;
    const row = coverRow(leaver, entry);
    Object.assign(entry, row.entry, { replaced_by: added.id, replacement_advance: d.advance });
    await _saveEntries(key, entries);
    await _reduceAdvance(row);
    await dbArchiveMember(leaverId, plan.leftAt);
    await logAudit("update", "member", leaver.name,
      `${auditName(leaver.name)} replaced by ${d.name}: ${auditTk(row.used)} rent covered by advance in ${monthLabelFromKey(key)}, last day ${plan.leftAt}`);
    await _reloadMembers();
    toast(`${d.name} added`, "success");
    renderMembersTable(); renderRolesList(); _renderTransferList();
  } catch (e) { toast("Not finished: " + e.message + " — run Replace again with the same details", "error"); }
}

/* ── Covered rows on the Room Rent page, with undo ── */
function advanceCoverList(entries) {
  return (entries || []).filter(e => Number(e.advance_used || 0) > 0 && e.member_id).map(e => `
    <div class="dk-mini" style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:6px">
      <span>${escapeHtml(memberById(e.member_id)?.name ? _decodeName(memberById(e.member_id).name) : e.name || "Member")} · Covered by advance ${fmtTk(e.advance_used)}</span>
      <button class="btn btn-ghost btn-sm" data-mid="${escapeHtml(String(e.member_id))}" data-on-click="undoAdvanceCover(this.dataset.mid)">${ic("undo")} Undo</button>
    </div>`).join("");
}

/* After an undo the member holds the old house's advance again, so Move house must be able to use it. */
async function _clearHouseAdvance(m, key) {
  for (const r of await dbRentSince(_nextKey(key))) {
    if (rentEntryFor(r.entries, m)?.house_advance == null) continue;
    await _saveEntries(r.month_key, r.entries.map(e => {
      if (!rentEntryFor([e], m)) return e;
      const next = { ...e }; delete next.house_advance; return next;
    }));
  }
}

async function undoAdvanceCover(memberId) {
  if (!requireManager("undoAdvanceCover")) return;
  const key = monthKey(Number(_val("rent-year")), Number(_val("rent-month")));
  if (await isMonthLocked(key)) { toast(monthLabelFromKey(key) + " is locked — unlock it first", "error"); return; }
  const m = memberById(memberId); if (!m) return;
  const entry = rentEntryFor(await _rentEntries(key), m); if (!entry) return;
  await _reloadMembers();
  if (!canUndoCover(memberById(memberId), entry)) {
    toast(`${_decodeName(m.name)}'s advance was changed after this — set it back to ${fmtTk(round2(Number(entry.advance_before || 0) - Number(entry.advance_used || 0)))} under Edit, then Undo`, "error");
    return;
  }
  const name = _decodeName(m.name), before = round2(Number(entry.advance_before || 0));
  showConfirm({
    title: `Undo advance for ${name}?`,
    body: `${name} owes ${monthLabelFromKey(key)} rent again, and their advance goes back to ${fmtTk(before)}.`
      + (entry.replaced_by ? ` Their last day is cleared. Remove the new member yourself if they are not coming.` : ""),
    confirmLabel: "Undo",
    danger: true,
    onConfirm: async () => {
      try {
        const entries = await _rentEntries(key);
        const e = rentEntryFor(entries, m);
        if (!e) throw new Error("That rent entry is gone — reload the page");
        e.advance_restoring = true;
        await _saveEntries(key, entries);
        await _clearHouseAdvance(m, key);
        await dbSetAdvance(m.id, before);
        if (e.replaced_by) await dbRestoreMember(m.id);
        const undone = undoAdvance(e).entry;
        await _saveEntries(key, entries.map(x => x === e ? undone : x));
        await logAudit("update", "rent", key, `Advance cover undone for ${name}, ${monthLabelFromKey(key)}`);
        await _reloadMembers();
        toast("Undone", "success");
        loadRentMonth(); loadRentHistory();
      } catch (err) { toast("Error: " + err.message, "error"); }
    },
  });
}

/* ── Move house: one button, two steps ──
   Step 1 uses the old advances for the last month's rent; step 2 (openNewHouse) records the new rent
   and advance. Step 1 is skipped when no old advance is waiting to be used. */
async function openMoveHouse() {
  if (!requireManager("openMoveHouse")) return;
  try {
    await _reloadMembers();
    const key = await _newHouseMonth(), last = _prevKey(key);
    const months = await dbRentSince(last);
    if (oldAdvanceWaiting(members, key, months)) openMoveLastMonth(last);
    else await openNewHouse(key);
  } catch (e) { toast("Error: " + e.message, "error"); }
}

/* Old advances are held and step 1 has not finished (it writes its advance_reduced marks last, all together).
   What it left over, e.g. for someone who had already paid, is not waiting: it gets returned. */
function oldAdvanceWaiting(list, key, months) {
  const last = months.find(r => r.month_key === _prevKey(key))?.entries;
  const since = months.filter(r => r.month_key >= key);
  return !(last || []).some(e => e.advance_reduced) && list.some(m => isOldAdvance(m, key, since));
}

function openMoveLastMonth(key) {
  if (!requireManager("openMoveLastMonth")) return;
  document.getElementById("modal-content").innerHTML = `
    <div class="modal-title">Move house: last month here</div>
    <div class="modal-sub">Everyone's advance covers their rent for the last month in this house. Save that month's rent first. Next you enter the new house's rent and advance.</div>
    ${_monthFields("mv", "", "Last month", key)}
    <div class="modal-footer">
      <button class="btn btn-ghost" data-on-click="closeModal()">Cancel</button>
      <button class="btn btn-primary" data-on-click="previewMove()">Preview</button>
    </div>`;
  openModal();
}

async function previewMove() {
  if (!requireManager("previewMove")) return;
  const key = _pickedMonth("mv");
  if (await isMonthLocked(key)) { toast(monthLabelFromKey(key) + " is locked — unlock it first", "error"); return; }
  await _reloadMembers();
  const here = members.filter(m => memberActiveInMonth(m, key));
  const entries = await _rentEntries(key);
  const missing = here.filter(m => !Number(rentEntryFor(entries, m)?.rent || 0));
  if (missing.length) { toast(`Save ${monthLabelFromKey(key)} rent first — missing: ${missing.map(m => _decodeName(m.name)).join(", ")}`, "error"); return; }
  const rows = planMove(here, entries, await dbRentSince(_nextKey(key)));
  closeModal();
  showConfirm({
    title: `Move house after ${monthLabelFromKey(key)}?`,
    body: rows.map(r => `${_decodeName(r.member.name)}: advance covers ${fmtTk(r.used)}, pays ${fmtTk(r.pays)}`).join(" · "),
    confirmLabel: "Use advances",
    danger: false,
    onConfirm: () => runOnce("move", null, () => _saveMove(key)),
  });
}

async function _saveMove(key) {
  try {
    const entries = await _rentEntries(key);
    const rows = planMove(members.filter(m => memberActiveInMonth(m, key)), entries, await dbRentSince(_nextKey(key)));
    const next = entries.map(e => rows.find(r => rentEntryFor([e], r.member))?.entry || e);
    await _saveEntries(key, next);
    for (const r of rows) await _reduceAdvance(r);
    await _saveEntries(key, next.map(e => Number(e.advance_used || 0) > 0 && !e.replaced_by && rows.some(r => rentEntryFor([e], r.member)) ? { ...e, advance_reduced: true } : e));
    await logAudit("update", "rent", key, `Moving house: advances used for ${monthLabelFromKey(key)} rent`);
    await _reloadMembers();
    loadRentMonth(); loadRentHistory();
    await openNewHouse(_nextKey(key));
  } catch (e) { toast("Not finished: " + e.message + " — run Move house again", "error"); }
}

/* The amount typed in a box, or null when it is blank. */
function _typedAmount(id) {
  const v = parseFloat(_val(id));
  return Number.isFinite(v) ? round2(v) : null;
}

let _nh = { key: "", old: new Set(), list: [] }; // the open new rent and advance form

/* Notes and totals. The note is a reminder only: money handed back is recorded under Members → Return. */
function updateNewHouseNotes() {
  let rents = 0, advances = 0;
  _nh.list.forEach(m => {
    const out = document.getElementById("nh-note-" + m.id); if (!out) return;
    const rent = _typedAmount("nh-rent-" + m.id), adv = _nh.old.has(m.id) ? null : _typedAmount("nh-adv-" + m.id);
    rents += rent || 0; advances += adv || 0;
    if (_nh.old.has(m.id)) return;
    const extra = round2((adv || 0) - (rent || 0));
    out.textContent = rent != null && extra > 0 ? `${fmtTk(extra)} more than rent` : "";
  });
  const total = document.getElementById("nh-total");
  if (total) total.textContent = `Total rent ${fmtTk(round2(rents))} · Total new advance ${fmtTk(round2(advances))}`;
}

/* First month in the new house: where its advance is recorded, else the month after the last Move house. */
async function _newHouseMonth() {
  const { month, year } = thisMonth();
  const from = month < 2 ? monthKey(year - 1, month + 10) : monthKey(year, month - 2);
  const months = (await dbRentSince(from)).slice().reverse();
  const saved = months.find(r => (r.entries || []).some(e => e.house_advance != null));
  if (saved) return saved.month_key;
  const moved = months.find(r => (r.entries || []).some(e => Number(e.advance_used || 0) > 0 && !e.replaced_by));
  return _nextKey(moved ? moved.month_key : monthKey(year, month));
}

/* Another first month: show what is saved for it, keeping anything typed so far. */
async function reloadNewHouse() {
  const typed = {};
  _nh.list.forEach(m => ["nh-rent-", "nh-adv-"].forEach(p => {
    const box = document.getElementById(p + m.id);
    if (box && !box.disabled && box.value !== box.defaultValue) typed[p + m.id] = box.value;
  }));
  try {
    await openNewHouse(_pickedMonth("nh"));
    Object.entries(typed).forEach(([id, v]) => { const box = document.getElementById(id); if (box && !box.disabled) box.value = v; });
    updateNewHouseNotes();
  } catch (e) { toast("Error: " + e.message, "error"); }
}

async function openNewHouse(key) {
  const since = await dbRentSince(key);
  const entries = since.find(r => r.month_key === key)?.entries;
  const list = members.filter(m => memberActiveInMonth(m, key));
  const old = new Set(list.filter(m => isOldAdvance(m, key, since)).map(m => m.id));
  _nh = { key, old, list };
  document.getElementById("modal-content").innerHTML = `
    <div class="modal-title">Move house: new rent and advance</div>
    <div class="modal-sub">Rent from the first month there, and the new advance held for each person. A blank box changes nothing. To hand back extra advance, use Return on the Members page.</div>
    ${_monthFields("nh", "reloadNewHouse()", "First month", key)}
    ${list.map(x => `<div style="margin-bottom:10px">
      <div class="grid-2">
        <div class="field"><label>${escapeHtml(x.name)}: rent</label><input type="number" class="input" id="nh-rent-${x.id}" min="0" value="${rentEntryFor(entries, x)?.rent ?? ""}" data-on-input="updateNewHouseNotes()"/></div>
        <div class="field"><label>New advance</label><input type="number" class="input" id="nh-adv-${x.id}" min="0" value="${old.has(x.id) ? "" : Number(x.advance || 0) || ""}"${old.has(x.id) ? " disabled" : ""} data-on-input="updateNewHouseNotes()"/></div>
      </div>
      <div id="nh-note-${x.id}" style="font-size:12px;min-height:16px;color:${old.has(x.id) ? "var(--red)" : "var(--text2)"}">${old.has(x.id) ? `${fmtTk(Number(x.advance))} is left from the old house. Return it on the Members page before entering a new advance.` : ""}</div>
    </div>`).join("")}
    <div id="nh-total" style="font-weight:600;margin-top:4px"></div>
    <div class="modal-footer">
      <button class="btn btn-ghost" data-on-click="closeModal()">Later</button>
      ${old.size ? `<button class="btn btn-ghost" data-on-click="openMoveLastMonth('${_prevKey(key)}')">Use old advance</button>` : ""}
      <button class="btn btn-primary" data-on-click="saveNewHouse('${key}')">Save</button>
    </div>`;
  openModal();
  updateNewHouseNotes();
}

/* Writes only the typed amounts, so saving the same form again is harmless. */
function saveNewHouse(key) { return runOnce("newhouse", null, () => _saveNewHouse(key)); }
async function _saveNewHouse(key) {
  if (!requireManager("saveNewHouse")) return;
  const typed = members.map(m => ({ id: m.id, rent: _typedAmount("nh-rent-" + m.id), advance: _typedAmount("nh-adv-" + m.id) }));
  if (typed.some(r => r.rent < 0 || r.advance < 0)) { toast("Amounts can't be below 0", "error"); return; }
  if (await isMonthLocked(key)) { toast(monthLabelFromKey(key) + " is locked — unlock it first", "error"); return; }
  try {
    await _reloadMembers();
    const since = await dbRentSince(key);
    const rows = typed.map(r => ({ ...r, m: members.find(x => x.id === r.id) })).filter(r => r.m);
    const blocked = rows.filter(r => r.advance != null && isOldAdvance(r.m, key, since));
    if (blocked.length) {
      toast(`Use or return the old advance first: ${blocked.map(r => _decodeName(r.m.name)).join(", ")}`, "error"); return;
    }
    const entries = await _rentEntries(key), changes = [];
    for (const { m, rent, advance } of rows) {
      if (rent == null && !(advance > 0)) continue;
      let e = rentEntryFor(entries, m);
      if (!e) { e = { member_id: m.id, name: m.name, paid: 0, status: "unpaid", notes: "" }; entries.push(e); }
      if (rent != null && rent !== e.rent) { e.rent = rent; e.status = _rentStatusOf(e); }
      if (coverExceedsRent(e)) {
        toast(`${_decodeName(m.name)}'s rent can't be lower than the ${fmtTk(e.advance_used)} covered by advance`, "error"); return;
      }
      if (advance > 0) e.house_advance = advance;
    }
    // the marks go first: a retry must not take a new advance for an old one
    await _saveEntries(key, entries);
    for (const { m, advance } of rows) {
      const old = round2(Number(m.advance || 0));
      if (advance == null || advance === old) continue;
      await dbSetAdvance(m.id, advance);
      changes.push(`${auditName(m.name)} ${auditTk(old)} → ${auditTk(advance)}`);
    }
    await logAudit("update", "rent", key, `New house: rent saved from ${monthLabelFromKey(key)}` + (changes.length ? `; advance ${changes.join(", ")}` : ""));
    await _reloadMembers();
    closeModal(); toast("Saved", "success");
    loadRentMonth(); loadRentHistory();
  } catch (e) { toast("Not finished: " + e.message + " — press Save again", "error"); }
}

/* ── Hand back part of a member's advance (surplus, or an overpaid deposit) ── */
function openReturnAdvance(memberId) {
  if (!requireManager("openReturnAdvance")) return;
  const m = members.find(x => String(x.id) === String(memberId));
  const adv = round2(Number(m?.advance || 0));
  if (!m || adv <= 0) { toast("This member has no advance saved", "error"); return; }
  document.getElementById("modal-content").innerHTML = `
    <div class="modal-title">Return advance</div>
    <div class="modal-sub">${escapeHtml(_decodeName(m.name))} has ${fmtTk(adv)} saved as advance. Enter the cash you hand back.</div>
    <div class="field"><label>Amount handed back</label><input type="number" class="input" id="ra-amt" min="0" max="${adv}" data-saved="${adv}" data-on-input="updateReturnLeft()"/>
      <div id="ra-left" style="font-size:12px;min-height:16px;margin-top:4px;color:var(--text2)"></div></div>
    <div class="field"><label>Note (optional)</label><input type="text" class="input" id="ra-note" placeholder="e.g. extra over the landlord's advance"/></div>
    <div class="modal-footer">
      <button class="btn btn-ghost" data-on-click="closeModal()">Cancel</button>
      <button class="btn btn-primary" data-mid="${escapeHtml(String(m.id))}" data-on-click="saveReturnAdvance(this.dataset.mid)">${ic("check")} Record return</button>
    </div>`;
  openModal();
}

function updateReturnLeft() {
  const saved = Number(document.getElementById("ra-amt").dataset.saved), amt = _typedAmount("ra-amt");
  const out = document.getElementById("ra-left"), over = amt > saved;
  out.textContent = !(amt > 0) ? "" : over ? `That is more than the ${fmtTk(saved)} saved` : `${fmtTk(round2(saved - amt))} will remain`;
  out.style.color = over ? "var(--red)" : "var(--text2)";
}

async function saveReturnAdvance(memberId) {
  if (!requireManager("saveReturnAdvance")) return;
  const m = members.find(x => String(x.id) === String(memberId));
  const amt = round2(parseFloat(document.getElementById("ra-amt")?.value) || 0);
  const note = cleanText(document.getElementById("ra-note")?.value || "");
  const before = round2(Number(m?.advance || 0));
  if (!m) return;
  if (amt <= 0) { toast("Enter an amount above 0", "error"); return; }
  if (amt > before) { toast(`Can't return more than the ${fmtTk(before)} saved`, "error"); return; }
  await runOnce("retadv-" + m.id, null, async () => {
    try {
      await dbSetAdvance(m.id, round2(before - amt));
      await logAudit("update", "member", m.name,
        `Advance returned to ${auditName(m.name)}: ${auditTk(amt)} (advance ${auditTk(before)} → ${auditTk(before - amt)})${note ? " — " + note : ""}`,
        { kind: "advance_return", name: _decodeName(m.name), amt, before, after: round2(before - amt), note, at: new Date().toISOString() });
      await _reloadMembers();
      renderMembersTable(); loadAdvanceReturns();
      showAdvanceReceipt({ name: _decodeName(m.name), amt, before, after: round2(before - amt), note, at: new Date() });
    } catch (e) { toast("Error: " + e.message, "error"); }
  });
}


/* ── Advance return receipt ── */
function _advReceiptNo(d) {
  const t = d.at, z = n => String(n).padStart(2, "0");
  return `ADV-${t.getFullYear()}${z(t.getMonth() + 1)}${z(t.getDate())}-${z(t.getHours())}${z(t.getMinutes())}`;
}
function _advReceiptRows(d) {
  const when = d.at.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true });
  return [
    ["Receipt", _advReceiptNo(d)], ["Mess", currentMess?.name || "Mess"], ["Member", d.name], ["Date", when],
    ["Advance before", fmtTk(d.before)], ["Handed back", fmtTk(d.amt)], ["Advance remaining", fmtTk(d.after)],
    ...(d.note ? [["Note", d.note]] : []),
  ];
}

function showAdvanceReceipt(d) {
  window._lastAdvReceipt = d;
  window._lastAdvReceiptText = "ADVANCE RETURN RECEIPT\n─────────────────────\n" + _advReceiptRows(d).map(([k, v]) => `${k}: ${v}`).join("\n");
  const messName = currentMess?.name || "Mess";
  const when = d.at.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true });
  const mem = members.find(x => _decodeName(x.name) === d.name);
  const phoneRaw = String(mem?.phone || "").replace(/[^\d]/g, "");
  const phone = phoneRaw.length === 11 && phoneRaw.startsWith("0") ? "880" + phoneRaw.slice(1) : phoneRaw;
  const waUrl = `https://wa.me/${phone || ""}?text=${encodeURIComponent(window._lastAdvReceiptText)}`;
  const row = (icon, label, sub, val, color) => `<div class="adv-row"><div class="adv-row-left"><span class="adv-row-ico">${ic(icon)}</span><div><div class="adv-row-lbl">${label}</div><div class="adv-row-sub">${sub}</div></div></div><span class="adv-row-val" style="color:${color}">${fmtTk(val)}</span></div>`;
  document.getElementById("modal-content").innerHTML = `
  <style>
    #adv-modal{font-family:var(--font);max-width:420px;margin:0 auto;}
    .adv-head{text-align:center;padding:4px 0 16px;border-bottom:2px dashed var(--border2);margin-bottom:16px;}
    .adv-head-icon{font-size:30px;line-height:1;margin-bottom:6px;}
    .adv-head-name{font-family:var(--font-serif);font-size:21px;font-weight:700;color:var(--text);}
    .adv-head-sub{font-size:10px;color:var(--text3);letter-spacing:.8px;text-transform:uppercase;margin-top:3px;}
    .adv-badge{display:inline-block;margin-top:8px;padding:3px 10px;border-radius:20px;font-size:10px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;background:var(--green-bg);color:var(--green);border:1px solid rgba(76,175,130,.3);}
    .adv-meta{display:grid;grid-template-columns:1fr 1fr;gap:6px 12px;background:var(--bg3);border-radius:8px;padding:10px 14px;margin-bottom:14px;}
    .adv-ml{display:flex;flex-direction:column;gap:1px;}
    .adv-ml span:first-child{font-size:9px;text-transform:uppercase;letter-spacing:.6px;color:var(--text3);}
    .adv-ml span:last-child{font-size:12px;font-weight:600;color:var(--text);}
    .adv-hero{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;background:var(--green-bg);border:2px solid var(--green);border-radius:10px;margin-bottom:14px;}
    .adv-hero-lbl{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.8px;color:var(--green);}
    .adv-hero-sub{font-size:11px;color:var(--text3);margin-top:2px;}
    .adv-hero-amt{font-size:26px;font-weight:800;color:var(--green);}
    .adv-sec{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.9px;color:var(--text3);display:flex;align-items:center;gap:8px;margin:14px 0 7px;}
    .adv-sec::after{content:'';flex:1;height:1px;background:var(--border2);}
    .adv-row{display:flex;justify-content:space-between;align-items:center;padding:10px 13px;background:var(--bg3);border-radius:7px;margin-bottom:6px;}
    .adv-row-left{display:flex;align-items:center;gap:10px;}
    .adv-row-ico{font-size:18px;line-height:1;}
    .adv-row-lbl{font-size:13px;font-weight:600;color:var(--text);}
    .adv-row-sub{font-size:10px;color:var(--text3);margin-top:1px;}
    .adv-row-val{font-size:15px;font-weight:800;}
    .adv-note{font-size:12px;color:var(--text2);padding:8px 13px;background:var(--bg3);border-radius:7px;margin-top:6px;}
    .adv-foot{text-align:center;padding:12px 0 2px;border-top:2px dashed var(--border2);margin-top:14px;font-size:10px;color:var(--text3);letter-spacing:.4px;}
    .adv-btns{display:flex;gap:7px;flex-wrap:wrap;margin-top:14px;}
    .adv-btns .btn{flex:1;min-width:90px;justify-content:center;}
  </style>
  <div id="adv-modal">
    <div class="adv-head">
      <div class="adv-head-icon">${ic("cash")}</div>
      <div class="adv-head-name">${escapeHtml(messName)}</div>
      <div class="adv-head-sub">Advance Return Receipt</div>
      <span class="adv-badge">${ic("check")} Returned</span>
    </div>
    <div class="adv-meta">
      <div class="adv-ml"><span>Receipt No.</span><span style="font-family:monospace;font-size:11px">${escapeHtml(_advReceiptNo(d))}</span></div>
      <div class="adv-ml"><span>Date &amp; Time</span><span style="font-size:11px">${escapeHtml(when)}</span></div>
      <div class="adv-ml" style="margin-top:5px"><span>Member</span><span>${escapeHtml(d.name)}</span></div>
    </div>
    <div class="adv-hero">
      <div><div class="adv-hero-lbl">Advance Handed Back</div><div class="adv-hero-sub">Cash returned to the member</div></div>
      <div class="adv-hero-amt">${fmtTk(d.amt)}</div>
    </div>
    <div class="adv-sec">Breakdown</div>
    ${row("wallet", "Advance before", "Held before this return", d.before, "var(--text)")}
    ${row("cash", "Handed back", `Given to ${escapeHtml(d.name)}`, d.amt, "var(--green)")}
    ${row("home", "Advance remaining", "Still held for the member", d.after, "var(--blue)")}
    ${d.note ? `<div class="adv-note">${ic("lightbulb")} ${escapeHtml(d.note)}</div>` : ""}
    <div class="adv-foot">— Generated by ${escapeHtml(messName)} Manager —</div>
    <div class="adv-btns">
      <button class="btn btn-primary btn-sm" data-on-click="copyAdvanceReceipt(this)">${ic("clipboard")} Copy</button>
      <a class="btn btn-sm" href="${waUrl}" target="_blank" rel="noopener" style="background:#25D366;border:1px solid #1fb759;color:#fff;display:flex;align-items:center;justify-content:center;gap:4px;text-decoration:none;border-radius:var(--radius-sm)">${ic("message")} WhatsApp</a>
      <button class="btn btn-ghost btn-sm" data-on-click="printAdvanceReceipt()">${ic("print")} Print</button>
      <button class="btn btn-ghost btn-sm" data-on-click="closeModal()" style="margin-left:auto">${ic("x")} Close</button>
    </div>
  </div>`;
  document.querySelector(".modal")?.classList.remove("modal-wide");
  openModal();
}

async function copyAdvanceReceipt(btn) {
  const text = window._lastAdvReceiptText || "";
  try { await navigator.clipboard.writeText(text); toast("Receipt copied", "success"); }
  catch (_) {
    const ta = document.createElement("textarea");
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); toast("Receipt copied", "success"); } catch (e) { toast("Copy failed", "error"); }
    ta.remove();
  }
}

function printAdvanceReceipt() {
  const d = window._lastAdvReceipt;
  if (!d) { toast("No receipt data", "error"); return; }
  document.getElementById("_adv-print-frame")?.remove();
  const frame = document.createElement("iframe");
  frame.id = "_adv-print-frame";
  frame.style.cssText = "position:fixed;top:-9999px;left:-9999px;width:0;height:0;border:none;";
  document.body.appendChild(frame);
  const w = frame.contentWindow;
  const messName = currentMess?.name || "Mess";
  const when = d.at.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true });
  const tk = v => "৳" + Number(v).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const row = (label, sub, val, color) => `<div class="row"><div><div class="lbl">${label}</div><div class="sub">${sub}</div></div><span class="val" style="color:${color}">${tk(val)}</span></div>`;
  w.document.open();
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Advance Return Receipt — ${escapeHtml(d.name)}</title>
  <style>*{box-sizing:border-box;margin:0;padding:0;}body{font-family:'Segoe UI',Arial,sans-serif;background:#fff;color:#222;padding:28px 24px;max-width:440px;margin:0 auto;}
  .head{text-align:center;padding-bottom:16px;border-bottom:2px dashed #ccc;margin-bottom:16px;}.name{font-size:22px;font-weight:700;}.hsub{font-size:10px;color:#888;text-transform:uppercase;letter-spacing:.8px;margin-top:3px;}
  .badge{display:inline-block;margin-top:8px;padding:3px 12px;border-radius:20px;font-size:10px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;background:#e8f8f0;color:#27ae60;border:1px solid #b2dfce;}
  .meta{display:grid;grid-template-columns:1fr 1fr;gap:6px 14px;background:#f7f7f7;border-radius:8px;padding:10px 14px;margin-bottom:14px;border:1px solid #eee;}.ml{display:flex;flex-direction:column;gap:1px;}.ml-lbl{font-size:9px;text-transform:uppercase;letter-spacing:.6px;color:#999;}.ml-val{font-size:12px;font-weight:600;}
  .hero{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;background:#e8f8f0;border:2px solid #27ae60;border-radius:10px;margin-bottom:14px;}.hero-lbl{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.8px;color:#27ae60;}.hero-sub{font-size:11px;color:#999;margin-top:2px;}.hero-amt{font-size:26px;font-weight:800;color:#27ae60;}
  .sec{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.9px;color:#aaa;display:flex;align-items:center;gap:8px;margin:14px 0 7px;}.sec::after{content:'';flex:1;height:1px;background:#ddd;}
  .row{display:flex;justify-content:space-between;align-items:center;padding:10px 13px;background:#f7f7f7;border-radius:7px;margin-bottom:6px;}.lbl{font-size:13px;font-weight:600;}.sub{font-size:10px;color:#888;margin-top:1px;}.val{font-size:15px;font-weight:800;}
  .note{font-size:12px;color:#555;padding:8px 13px;background:#f7f7f7;border-radius:7px;margin-top:6px;}
  .foot{text-align:center;padding:12px 0 2px;border-top:2px dashed #ccc;margin-top:16px;font-size:10px;color:#aaa;letter-spacing:.4px;}
  @media print{body{padding:16px 14px;}@page{margin:10mm;size:A5;}}</style></head><body>
  <div class="head"><div class="name">${escapeHtml(messName)}</div><div class="hsub">Advance Return Receipt</div><span class="badge">Returned</span></div>
  <div class="meta">
    <div class="ml"><span class="ml-lbl">Receipt No.</span><span class="ml-val" style="font-family:monospace;font-size:11px">${escapeHtml(_advReceiptNo(d))}</span></div>
    <div class="ml"><span class="ml-lbl">Date &amp; Time</span><span class="ml-val" style="font-size:11px">${escapeHtml(when)}</span></div>
    <div class="ml" style="margin-top:5px"><span class="ml-lbl">Member</span><span class="ml-val">${escapeHtml(d.name)}</span></div>
  </div>
  <div class="hero"><div><div class="hero-lbl">Advance Handed Back</div><div class="hero-sub">Cash returned to the member</div></div><div class="hero-amt">${tk(d.amt)}</div></div>
  <div class="sec">Breakdown</div>
  ${row("Advance before", "Held before this return", d.before, "#222")}
  ${row("Handed back", `Given to ${escapeHtml(d.name)}`, d.amt, "#27ae60")}
  ${row("Advance remaining", "Still held for the member", d.after, "#2980b9")}
  ${d.note ? `<div class="note">${escapeHtml(d.note)}</div>` : ""}
  <div class="foot">— Generated by ${escapeHtml(messName)} Manager —</div></body></html>`);
  w.document.close();
  frame.onload = () => setTimeout(() => { w.focus(); w.print(); }, 250);
}

/* ── Past advance returns: stored in the audit log's details, reopen any receipt ── */
async function loadAdvanceReturns() {
  const wrap = document.getElementById("mem-adv-returns");
  if (!wrap) return;
  try {
    const { data } = await getClient().from("audit_log").select("*")
      .eq("mess_id", messId()).eq("entity", "member")
      .order("created_at", { ascending: false }).limit(300);
    const list = (data || []).map(r => r.details).filter(d => d && d.kind === "advance_return").slice(0, 30);
    window._advReturns = list;
    if (!list.length) { wrap.innerHTML = ""; return; }
    wrap.innerHTML = `<div class="card" style="margin-top:14px"><div class="card-title">Advance returns</div>
      ${list.map((d, i) => `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 0;border-top:1px solid var(--border);font-size:13px">
        <span><b>${escapeHtml(d.name)}</b> · ${escapeHtml(fmtTk(d.amt))} <span style="color:var(--text3)">· ${escapeHtml(new Date(d.at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }))}</span></span>
        <button class="btn btn-ghost btn-sm" data-idx="${i}" data-on-click="openAdvanceReceipt(this.dataset.idx)">${ic("receipt")} Receipt</button></div>`).join("")}</div>`;
  } catch (_) { wrap.innerHTML = ""; }
}

function openAdvanceReceipt(idx) {
  const d = (window._advReturns || [])[Number(idx)];
  if (d) showAdvanceReceipt({ ...d, at: new Date(d.at) });
}
