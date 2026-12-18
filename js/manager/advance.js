/* ═══════════════════════════════════════════════
   MANAGER — House advance: replace a member, move house
   members.advance = what the landlord still holds for a member.
   Using it moves an amount onto that month's rent entry:
     advance_used    what it covered
     advance_before  the member's advance before that (makes retry and undo safe)
     replaced_by / replacement_advance  set when someone takes their place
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

function planMove(list, entries) {
  return list.map(m => coverRow(m, rentEntryFor(entries, m)));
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

function _monthFields(prefix, onChange) {
  const { month, year } = thisMonth();
  const on = onChange ? ` data-on-change="${onChange}"` : "";
  return `<div class="grid-2">
    <div class="field"><label>Last month</label><select class="input" id="${prefix}-month"${on}>${MONTHS.map((n, i) => `<option value="${i}"${i === month ? " selected" : ""}>${n}</option>`).join("")}</select></div>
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

/* ── Move house ── */
function openMoveHouse() {
  if (!requireManager("openMoveHouse")) return;
  document.getElementById("modal-content").innerHTML = `
    <div class="modal-title">Move house</div>
    <div class="modal-sub">Everyone's advance covers their rent for the last month in this house. Save that month's rent first.</div>
    ${_monthFields("mv")}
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
  const rows = planMove(here, entries);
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
    const rows = planMove(members.filter(m => memberActiveInMonth(m, key)), entries);
    const next = entries.map(e => rows.find(r => rentEntryFor([e], r.member))?.entry || e);
    await _saveEntries(key, next);
    for (const r of rows) await _reduceAdvance(r);
    await logAudit("update", "rent", key, `Moving house: advances used for ${monthLabelFromKey(key)} rent`);
    await _reloadMembers();
    loadRentMonth(); loadRentHistory();
    openNewHouse(key);
  } catch (e) { toast("Not finished: " + e.message + " — run Move house again", "error"); }
}

function openNewHouse(lastKey) {
  const [y, m] = lastKey.split("-").map(Number);
  const key = monthKey(m === 12 ? y + 1 : y, m % 12);
  document.getElementById("modal-content").innerHTML = `
    <div class="modal-title">New house</div>
    <div class="modal-sub">Rent from ${monthLabelFromKey(key)} and the advance each person paid. A blank box changes nothing.</div>
    ${members.map(x => `<div class="grid-2">
      <div class="field"><label>${escapeHtml(x.name)} — rent</label><input type="number" class="input" id="nh-rent-${x.id}" min="0"/></div>
      <div class="field"><label>Advance</label><input type="number" class="input" id="nh-adv-${x.id}" min="0"/></div>
    </div>`).join("")}
    <div class="modal-footer">
      <button class="btn btn-ghost" data-on-click="closeModal()">Later</button>
      <button class="btn btn-primary" data-on-click="saveNewHouse('${key}')">Save</button>
    </div>`;
  openModal();
}

async function saveNewHouse(key) {
  if (!requireManager("saveNewHouse")) return;
  if (await isMonthLocked(key)) { toast(monthLabelFromKey(key) + " is locked — unlock it first", "error"); return; }
  try {
    const entries = await _rentEntries(key);
    for (const m of members) {
      const rent = parseFloat(_val("nh-rent-" + m.id)), adv = parseFloat(_val("nh-adv-" + m.id));
      if (rent >= 0) {
        let e = rentEntryFor(entries, m);
        if (!e) { e = { member_id: m.id, name: m.name, paid: 0, status: "unpaid", notes: "" }; entries.push(e); }
        e.rent = round2(rent);
      }
      if (adv >= 0) await dbSetAdvance(m.id, adv);
    }
    await _saveEntries(key, entries);
    await logAudit("update", "rent", key, `New house: rent and advances saved from ${monthLabelFromKey(key)}`);
    await _reloadMembers();
    closeModal(); toast("Saved", "success");
    loadRentMonth(); loadRentHistory();
  } catch (e) { toast("Error: " + e.message, "error"); }
}
