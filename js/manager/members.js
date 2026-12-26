/* ═══════════════════════════════════════════════
   MANAGER — Members: tabbed (Members | Roles | Transfer)
   ═══════════════════════════════════════════════ */

function renderMembers(el) {
  el.innerHTML = `
  <div class="topbar">
    <div><div class="page-title">Members</div><div class="page-sub">Manage accounts, roles, and transfers</div></div>
    <div class="topbar-actions">
      <div class="an-seg">
        <button id="mem-tab-members" class="an-seg-btn on" data-on-click="switchMembersTab('members')">${ic("users")} Members</button>
        <button id="mem-tab-roles" class="an-seg-btn" data-on-click="switchMembersTab('roles')">${ic("zap")} Roles</button>
        <button id="mem-tab-transfer" class="an-seg-btn" data-on-click="switchMembersTab('transfer')">${ic("crown")} Transfer</button>
      </div>
      <button class="btn btn-primary btn-sm" id="mem-add-btn" data-on-click="openAddMemberModal()">+ Add member</button>
    </div>
  </div>
  <div class="content">
    <!-- Members tab -->
    <div id="mem-pane-members">
      <div class="info-banner"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>Members sign in with their username & password. ${ic("crown")} = current manager.</div>
      <div class="card"><div class="card-title">Members (${members.length})</div><div class="tbl-wrap" id="mem-table"></div></div>
      <div id="mem-adv-returns"></div>
      <div id="mem-former"></div>
    </div>
    <!-- Roles tab -->
    <div id="mem-pane-roles" style="display:none">
      <div class="card" style="margin-bottom:14px">
        <div class="card-title">Role Permissions</div>
        <div class="tbl-wrap"><table>
          <thead><tr><th>Permission</th><th>Manager</th><th>Sub-manager</th><th>Member</th></tr></thead>
          <tbody>
            ${[
              ["Enter meals & bazar",      "" + ic("checkCircle", "ic-green") + "","" + ic("checkCircle", "ic-green") + "","" + ic("xCircle", "ic-red") + ""],
              ["Enter rent & utility",      "" + ic("checkCircle", "ic-green") + "","" + ic("checkCircle", "ic-green") + "","" + ic("xCircle", "ic-red") + ""],
              ["View all member profiles",  "" + ic("checkCircle", "ic-green") + "","" + ic("checkCircle", "ic-green") + "","" + ic("xCircle", "ic-red") + ""],
              ["Post messages",             "" + ic("checkCircle", "ic-green") + "","" + ic("checkCircle", "ic-green") + "","" + ic("xCircle", "ic-red") + ""],
              ["Collect payment",           "" + ic("checkCircle", "ic-green") + "","" + ic("checkCircle", "ic-green") + "","" + ic("xCircle", "ic-red") + ""],
              ["Add / remove members",      "" + ic("checkCircle", "ic-green") + "","" + ic("xCircle", "ic-red") + "","" + ic("xCircle", "ic-red") + ""],
              ["Change member passwords",   "" + ic("checkCircle", "ic-green") + "","" + ic("xCircle", "ic-red") + "","" + ic("xCircle", "ic-red") + ""],
              ["Transfer manager role",     "" + ic("checkCircle", "ic-green") + "","" + ic("xCircle", "ic-red") + "","" + ic("xCircle", "ic-red") + ""],
              ["Promote sub-managers",      "" + ic("checkCircle", "ic-green") + "","" + ic("xCircle", "ic-red") + "","" + ic("xCircle", "ic-red") + ""],
            ].map(([perm, mgr, sub, mem]) =>
              `<tr><td>${perm}</td><td style="color:var(--green)">${mgr}</td><td style="color:var(--blue)">${sub}</td><td style="color:var(--text3)">${mem}</td></tr>`
            ).join("")}
          </tbody>
        </table></div>
      </div>
      <div class="card" id="roles-member-list">
        <div class="card-title">Manage roles</div>
        <div class="loading"><div class="spinner"></div>Loading…</div>
      </div>
    </div>
    <!-- Transfer tab -->
    <div id="mem-pane-transfer" style="display:none">
      <div class="card" style="max-width:520px">
        <div style="background:var(--red-bg);border:1px solid rgba(224,82,82,.25);border-radius:var(--radius-sm);padding:14px 16px;margin-bottom:20px;font-size:13px;color:var(--red)">${ic("alert", "ic-amber")} Once you transfer the role, you will lose manager access immediately.</div>
        <div class="card-title">Transfer manager role to</div>
        <div id="transfer-list-inner" style="display:flex;flex-direction:column;gap:8px;margin-bottom:20px"></div>
        <button class="btn btn-danger" style="width:100%;justify-content:center" data-on-click="doTransferRole()">${ic("crown")} Transfer manager role</button>
      </div>
    </div>
  </div>`;

  renderMembersTable(); if (typeof loadAdvanceReturns === "function") loadAdvanceReturns();
  _renderTransferList();
  renderRolesList();
}

function switchMembersTab(tab) {
  ['members','roles','transfer'].forEach(t => {
    document.getElementById('mem-pane-' + t).style.display = t === tab ? '' : 'none';
    const btn = document.getElementById('mem-tab-' + t);
    btn?.classList.toggle('on', t === tab);
  });
  const addBtn = document.getElementById('mem-add-btn');
  if (addBtn) addBtn.style.display = tab === 'members' ? '' : 'none';
}

/* Archived members: can't sign in, hidden from every list, all records kept.
   Restoring brings them back with their full history. */
function renderFormerMembers() {
  const wrap = document.getElementById("mem-former"); if (!wrap) return;
  if (!formerMembers.length) { wrap.innerHTML = ""; return; }
  wrap.innerHTML = `<div class="card" style="margin-top:14px">
    <div class="card-title">Former members (${formerMembers.length})</div>
    <div style="font-size:12px;color:var(--text3);margin:-4px 0 10px">Archived members can't sign in. Their meals, bazar, payments and receipts are kept — use <b>View history</b> to see the months they stayed. Only restore someone who actually moves back in: restoring counts them in every month's bill split again.</div>
    <div class="tbl-wrap"><table><thead><tr><th>Name</th><th>Username</th><th>Room</th><th>Left on</th><th></th></tr></thead>
    <tbody>${formerMembers.map(m => `<tr>
      <td><b>${m.name}</b></td>
      <td style="font-family:monospace;color:var(--text3)">@${m.username}</td>
      <td>${m.room || "—"}</td>
      <td style="color:var(--text2)">${m.left_at || "—"}</td>
      <td style="white-space:nowrap"><button class="btn btn-ghost btn-sm" data-mid="${m.id}" data-on-click="viewFormerHistory(this.dataset.mid)">${ic("clock")} View history</button>
        <button class="btn btn-ghost btn-sm" data-mid="${m.id}" data-on-click="restoreMember(this.dataset.mid)">${ic("undo")} Restore</button></td>
    </tr>`).join("")}</tbody></table></div>
  </div>`;
}

async function restoreMember(id) {
  if (!requireManager("restoreMember")) return;
  const m = formerMembers.find(x => x.id === id); if (!m) return;
  const name = _decodeName(m.name);            // showConfirm escapes its text itself
  showConfirm({
    title: `Restore ${name}?`,
    body: `${name} will be able to sign in again with their old username and password, and shows up in meals, bazar and settlements from now on. Their earlier records come back with them.`,
    confirmLabel: "Restore member",
    danger: false,
    onConfirm: async () => {
      try {
        await dbRestoreMember(id);
        await logAudit("update", "member", m.name, `Member "${m.name}" restored`);
        members = await dbGetMembers(); buildInitialsMap(members);
        toast(name + " restored", "success");
        renderMembersTable(); renderRolesList(); _renderTransferList();
      } catch (e) { toast("Error: " + e.message, "error"); }
    },
  });
}

function renderMembersTable() {
  renderFormerMembers();
  const wrap = document.getElementById("mem-table"); if (!wrap) return;
  if (!members.length) { wrap.innerHTML = '<div class="empty">No members yet. Click + Add member.</div>'; return; }
  wrap.innerHTML = `<table><thead><tr><th>#</th><th>Name</th><th>Username</th><th>Role</th><th>Room</th><th>Phone</th><th>Advance</th><th></th></tr></thead>
  <tbody>${members.map((m, i) => {
    const col = avatarCol(i); const isMgr = m.role === "manager";
    return `<tr>
      <td><button class="avatar mm-tbl-av" style="background:${col.bg};color:${col.fg}" data-on-click="openEditMemberModal('${m.id}')" title="${isPhoto(m.photo) ? "Change photo" : "Add a photo"}">${avFace(m.id, m.name)}${isPhoto(m.photo) ? "" : `<span class="mm-cam">${ic("camera")}</span>`}</button></td>
      <td><b>${m.name}</b>${String(m.joined || "").slice(0, 10) > today() ? `<div style="font-size:11px;color:var(--text3)">Joins ${escapeHtml(String(m.joined).slice(0, 10).split("-").reverse().join("/"))}</div>` : ""}</td>
      <td style="font-family:monospace;color:var(--text3)">@${m.username}</td>
      <td>${isMgr ? `<span class="badge badge-gold">${ic("crown")} Manager</span>` : m.role === 'sub_manager' ? `<span class="badge badge-blue">${ic("zap")} Sub</span>` : `<span class="badge">Member</span>`}</td>
      <td>${m.room || "—"}</td>
      <td style="color:var(--text2)">${m.phone || "—"}</td>
      <td>${Number(m.advance) ? `${fmtTk(Number(m.advance))} <button class="btn btn-ghost btn-sm" data-mid="${m.id}" data-on-click="openReturnAdvance(this.dataset.mid)" title="Record advance handed back">${ic("undo")} Return</button>` : "—"}</td>
      <td><div style="display:flex;gap:4px">
        <button class="btn btn-ghost btn-sm" data-on-click="openEditMemberModal('${m.id}')">Edit</button>
        <button class="btn btn-ghost btn-sm" data-mid="${m.id}" data-on-click="openManagerResetPasswordModal(this.dataset.mid)" title="Reset password">${ic("key")}</button>
        ${isMgr ? `<button class="btn btn-ghost btn-sm" disabled style="opacity:.4">Remove</button>` : `<button class="btn btn-ghost btn-sm" data-on-click="openReplaceFlow('${m.id}')">Replace</button>
        <button class="btn btn-danger btn-sm" data-on-click="openLeavingFlow('${m.id}')">Remove</button>`}
      </div></td>
    </tr>`;
  }).join("")}</tbody></table>`;
}

/* ── Roles tab ── */
function renderRolesList() {
  const wrap = document.getElementById("roles-member-list");
  if (!wrap) return;
  const others = members.filter(m => m.id !== currentUser.memberId);
  wrap.innerHTML = `<div class="card-title">Members</div>` + (others.length ? others.map(m => {
    const col = avatarCol(members.indexOf(m));
    const isSubMgr = m.role === "sub_manager";
    const isMgr = m.role === "manager";
    return `<div style="display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--border)">
      <div class="avatar" style="background:${col.bg};color:${col.fg};width:34px;height:34px;font-size:11px;flex-shrink:0">${avFace(m.id, m.name)}</div>
      <div style="flex:1;min-width:0">
        <div style="font-weight:600">${safeText(m.name)}</div>
        <div style="font-size:11px;color:var(--text3)">@${safeText(m.username)}</div>
      </div>
      <div style="display:flex;align-items:center;gap:6px;flex-shrink:0">
        ${isMgr ? `<span class="badge badge-gold">${ic("crown")} Manager</span>` :
          isSubMgr ? `<span class="badge badge-blue">${ic("zap")} Sub-manager</span>
                      <button class="btn btn-ghost btn-sm" data-on-click="setSubManager('${m.id}', false)">Demote</button>` :
          `<span class="badge">Member</span>
           <button class="btn btn-ghost btn-sm" data-on-click="setSubManager('${m.id}', true)">Promote</button>`}
      </div>
    </div>`;
  }).join("") : '<div class="empty">No other members yet.</div>');
}

async function setSubManager(memberId, promote) {
  if (!requireManager("setSubManager")) return;
  const m = members.find(x => x.id === memberId); if (!m) return;
  showConfirm({
    title: promote ? `Promote ${m.name} to sub-manager?` : `Demote ${m.name}?`,
    body: promote
      ? `${m.name} will be able to enter meals, bazar, utility, and collect payments.`
      : `${m.name} will become a regular member.`,
    confirmLabel: promote ? "Promote" : "Demote",
    danger: false,
    onConfirm: async () => {
      try {
        await getClient().from("members").update({ role: promote ? "sub_manager" : "member" }).eq("id", memberId).eq("mess_id", messId());
        await logAudit("update", "member", m.name, `${m.name} ${promote ? "promoted to sub-manager" : "demoted to member"}`);
        toast(promote ? `${m.name} promoted` : `${m.name} demoted`, "success");
        members = await dbGetMembers(); buildInitialsMap(members);
        renderRolesList(); renderMembersTable();
      } catch(e) { toast("Error: " + e.message, "error"); }
    }
  });
}

/* ── Transfer tab ── */
function _renderTransferList() {
  const wrap = document.getElementById("transfer-list-inner"); if (!wrap) return;
  const others = members.filter(m => m.id !== currentUser.memberId);
  if (!others.length) { wrap.innerHTML = '<div class="empty">No other members to transfer to.</div>'; return; }
  wrap.innerHTML = others.map(m => {
    const col = avatarCol(members.indexOf(m));
    return `<label style="display:flex;align-items:center;gap:12px;padding:12px;background:var(--bg3);border:2px solid var(--border);border-radius:var(--radius-sm);cursor:pointer;transition:border-color .15s" class="transfer-option">
      <input type="radio" name="transfer-target" value="${m.id}" style="accent-color:var(--accent)"/>
      <div class="avatar" style="background:${col.bg};color:${col.fg}">${avFace(m.id, m.name)}</div>
      <div><div style="font-weight:600">${m.name}</div><div style="font-size:12px;color:var(--text3)">@${m.username}</div></div>
    </label>`;
  }).join("");
  document.querySelectorAll(".transfer-option").forEach(label => {
    label.querySelector("input").addEventListener("change", () => {
      document.querySelectorAll(".transfer-option").forEach(l => l.style.borderColor = "var(--border)");
      label.style.borderColor = "var(--accent)";
    });
  });
}

async function renderTransferRole(el) { renderMembers(el); switchMembersTab('transfer'); }

async function doTransferRole() {
  if (!requireManager("doTransferRole")) return;
  const selected = document.querySelector('input[name="transfer-target"]:checked');
  if (!selected) { toast("Select a member to transfer to"); return; }
  const target = members.find(m => m.id === selected.value); if (!target) return;
  showConfirm({
    title: 'Transfer manager role?',
    body: `Transfer management to ${_decodeName(target.name)}? You'll lose manager access and be signed out.`,
    confirmLabel: 'Transfer role',
    danger: true,
    onConfirm: async () => {
      try {
        // new manager first, so a failure can't leave the mess without one
        const { error: e2 } = await getClient().from('members').update({ role: 'manager' }).eq('id', target.id).eq("mess_id", messId()); if (e2) throw e2;
        const { error: e1 } = await getClient().from('members').update({ role: 'member' }).eq('id', currentUser.memberId).eq("mess_id", messId()); if (e1) throw e1;
        await logAudit("update", "member", target.name, `Manager role transferred to ${target.name}`);
        toast(_decodeName(target.name) + ' is now the manager — please sign in again', 'success');
        // the session token still says "manager": sign out so both get fresh tokens
        if (MM_MODE === "live") { setTimeout(doLogout, 1200); return; }
        currentUser.role = 'member'; saveSession(currentUser, currentMess, _getSessionToken());
        members = await dbGetMembers(); buildInitialsMap(members); buildNav(); updateSidebarUser(); navigate('my-dashboard');
      } catch(e) { toast('Transfer failed: ' + e.message, 'error'); }
    }
  });
}

/* ── Member form helpers ── */
function memberModalHTML(m) {
  window._mmPhoto = { value: m && isPhoto(m.photo) ? m.photo : null, changed: false };
  const idx = m ? members.findIndex(x => x.id === m.id) : members.length;
  const col = avatarCol(Math.max(0, idx));
  return `
  <div class="mm-photo">
    <div class="mm-photo-prev" id="mm-photo-prev" style="background:${col.bg};color:${col.fg}">${m ? avFace(m.id, m.name) : "" + ic("camera") + ""}</div>
    <div class="mm-photo-ctl">
      <div class="mm-photo-title">Profile photo</div>
      <div class="mm-photo-btns">
        <label class="btn btn-ghost btn-sm mm-upload">${ic("camera")} ${m && isPhoto(m.photo) ? "Change" : "Upload"} photo<input type="file" accept="image/*" id="mm-photo-file" data-on-change="pickMemberPhoto(this)"/></label>
        <button class="btn btn-ghost btn-sm" id="mm-photo-rm" data-on-click="removeMemberPhoto()" ${m && isPhoto(m.photo) ? "" : "hidden"}>Remove</button>
      </div>
      <div class="mm-photo-hint">Cropped to a square and resized — any JPG or PNG works.</div>
    </div>
  </div>
  <div class="field"><label>Full name *</label><input type="text" class="input" id="mm-name" value="${safeText(m?.name||"")}" placeholder="e.g. Rakib Hasan"/></div>
  <div class="grid-2">
    <div class="field"><label>Username *</label><input type="text" class="input" id="mm-user" value="${safeText(m?.username||"")}" placeholder="e.g. rakib"/></div>
    <div class="field"><label>Password ${m ? "(leave blank to keep)" : "*"}</label><input type="password" class="input" id="mm-pass" value="" placeholder="${m ? "Leave blank to keep" : "min 6 chars"}"/></div>
  </div>
  <div class="field"><label>Room</label><input type="text" class="input" id="mm-room" value="${safeText(m?.room||"")}" placeholder="Room 3A"/></div>
  <div class="grid-2">
    <div class="field"><label>Phone</label><input type="text" class="input" id="mm-phone" value="${safeText(m?.phone||"")}" placeholder="017xxxxxxxx"/></div>
    <div class="field"><label>Joined date</label><input type="date" class="input" id="mm-joined" value="${m ? (m.joined||"") : today()}"/></div>
  </div>
  <div style="font-size:11px;color:var(--text3);margin:-6px 0 10px">Joined date = first day they live here. They share bills (khala, other, utilities) only from that month on — e.g. set 1 Jan for someone moving in for January.</div>
  <div class="field"><label>Advance paid to landlord</label><input type="number" class="input" id="mm-advance" min="0" value="${m ? Number(m.advance || 0) : ""}" placeholder="0"/></div>
  <div class="field"><label>Meal default — Day</label><input type="number" class="input" id="mm-meal-day" min="0" max="4" step="0.5" value="${m?.meal_default_day ?? 1}" placeholder="1"/></div>`;
}

function openAddMemberModal() {
  document.getElementById("modal-content").innerHTML = `<div class="modal-title">Add member</div><div class="modal-sub">Create account for a new roommate</div>${memberModalHTML(null)}<div class="modal-footer"><button class="btn btn-ghost" data-on-click="closeModal()">Cancel</button><button class="btn btn-primary" data-on-click="addMember()">Add member</button></div>`;
  openModal();
}
function openEditMemberModal(id) {
  const m = members.find(x => x.id === id); if (!m) return;
  document.getElementById("modal-content").innerHTML = `<div class="modal-title">Edit ${safeText(m.name)}</div><div class="modal-sub">Update account details</div>${memberModalHTML(m)}<div class="modal-footer"><button class="btn btn-ghost" data-on-click="closeModal()">Cancel</button><button class="btn btn-primary" data-on-click="updateMember('${m.id}')">Save changes</button></div>`;
  openModal();
}
function getMemberFormData(existingRole) {
  return {
    name:     cleanText(document.getElementById("mm-name")?.value),
    username: cleanText(document.getElementById("mm-user")?.value),
    password: document.getElementById("mm-pass")?.value || "",
    role:     existingRole || "member",
    room:     cleanText(document.getElementById("mm-room")?.value),
    phone:    cleanText(document.getElementById("mm-phone")?.value),
    joined:   document.getElementById("mm-joined")?.value || null,
    meal_default_day: parseFloat(document.getElementById("mm-meal-day")?.value ?? 1),
    advance:  round2(Math.max(0, parseFloat(document.getElementById("mm-advance")?.value) || 0)),
    // undefined = unchanged (not sent); null = removed
    photo:    window._mmPhoto?.changed ? window._mmPhoto.value : undefined,
  };
}

/* Names are the key for every meal/bazar/rent/utility record, so they must be unique
   (case- and space-insensitive) or two members would share one history. */
const _sameName = (a, b) => String(a || "").trim().replace(/\s+/g, " ").toLowerCase() === String(b || "").trim().replace(/\s+/g, " ").toLowerCase();
function _decodeName(s) { const t = document.createElement("textarea"); t.innerHTML = s ?? ""; return t.value; }

async function addMember() {
  if (!requireManager("addMember")) return;
  const d = getMemberFormData("member");
  if (!d.name) { toast("Name required", "error"); return; }
  if (!d.username) { toast("Username required", "error"); return; }
  if (!d.password) { toast("Password required", "error"); return; }
  if (d.password.length < 8) { toast("Password must be at least 8 characters", "error"); return; }
  if (members.find(m => _sameName(_decodeName(m.name), d.name))) { toast(`There's already a member called "${d.name}" — add a surname or initial`, "error"); return; }
  if (members.find(m => _sameName(_decodeName(m.username), d.username))) { toast("Username taken", "error"); return; }
  // Former members keep their name and username, so a rejoining member is restored, not re-added
  const former = formerMembers.find(m => _sameName(_decodeName(m.name), d.name) || _sameName(_decodeName(m.username), d.username));
  if (former) { toast(`"${_decodeName(former.name)}" (@${_decodeName(former.username)}) is a former member — restore them under Former members, or use a different name and username`, "error"); return; }
  try {
    if (!d.advance) delete d.advance;
    d.password = await hashPassword(d.password);
    await dbSaveMember(d); await logAudit("create", "member", d.name, `Member "${d.name}" added`);
    members = await dbGetMembers(); buildInitialsMap(members); closeModal(); toast(d.name + " added", "success"); renderMembersTable(); renderRolesList();
  } catch(e) { toast("Error: " + e.message, "error"); }
}
async function updateMember(id) {
  if (!requireManager("updateMember")) return;
  const existing = members.find(m => m.id === id);
  if (!existing) return;
  const d = { ...getMemberFormData(existing.role || "member"), id };
  const oldName = _decodeName(existing.name);
  if (!d.name) { toast("Name required", "error"); return; }
  if (members.find(m => m.id !== id && _sameName(_decodeName(m.name), d.name))) { toast(`There's already a member called "${d.name}"`, "error"); return; }
  if (members.find(m => m.id !== id && _sameName(_decodeName(m.username), d.username))) { toast("Username taken", "error"); return; }
  if (formerMembers.find(m => _sameName(_decodeName(m.name), d.name))) { toast(`A former member is called "${d.name}" — use a different name`, "error"); return; }
  if (formerMembers.find(m => _sameName(_decodeName(m.username), d.username))) { toast("Username belongs to a former member", "error"); return; }
  if (d.password && d.password.length < 8) { toast("Password must be at least 8 characters", "error"); return; }
  const renamed = oldName !== d.name;
  const oldAdvance = Number(existing.advance || 0);
  const advanceNote = d.advance !== oldAdvance ? ` — advance ${auditTk(oldAdvance)} → ${auditTk(d.advance)}` : "";
  if (!advanceNote) delete d.advance;
  try {
    if (d.password) { d.password = await hashPassword(d.password); } else { delete d.password; }
    // Move the member's history to the new name first; undo if saving the member fails
    if (renamed) await dbRenameMemberData(oldName, d.name);
    try { await dbSaveMember(d); }
    catch (e) { if (renamed) await dbRenameMemberData(d.name, oldName).catch(() => {}); throw e; }
    await logAudit("update", "member", d.name, renamed ? `Member "${oldName}" renamed to "${d.name}"` : `Member "${d.name}" updated${advanceNote}`);
    if (renamed && id === currentUser.memberId) { currentUser.name = d.name; saveSession(currentUser, currentMess, _getSessionToken()); }
    members = await dbGetMembers(); buildInitialsMap(members); closeModal();
    toast(renamed ? `Renamed — ${d.name}'s history moved with them` : "Updated", "success");
    renderMembersTable(); renderRolesList(); updateSidebarUser();
  } catch(e) { toast("Error: " + e.message, "error"); }
}

/* ── Profile photo picker (Add / Edit member) ── */
async function pickMemberPhoto(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  const prev = document.getElementById("mm-photo-prev");
  if (prev) prev.classList.add("mm-busy");
  try {
    const data = await compressMemberPhoto(file);
    window._mmPhoto = { value: data, changed: true };
    if (prev) { prev.innerHTML = `<img class="av-img" src="${data}" alt=""/>`; prev.classList.remove("mm-pop"); void prev.offsetWidth; prev.classList.add("mm-pop"); }
    document.getElementById("mm-photo-rm")?.removeAttribute("hidden");
  } catch (e) {
    toast(e.message, "error");
  } finally {
    if (prev) prev.classList.remove("mm-busy");
    input.value = "";                 // picking the same file again still fires change
  }
}
function removeMemberPhoto() {
  window._mmPhoto = { value: null, changed: true };
  const prev = document.getElementById("mm-photo-prev");
  const initials = (document.getElementById("mm-name")?.value || "").split(" ").map(w => w[0] || "").join("").slice(0, 2).toUpperCase();
  if (prev) { if (initials) prev.textContent = initials; else prev.innerHTML = ic("camera"); }
  document.getElementById("mm-photo-rm")?.setAttribute("hidden", "");
}

/* ── Member leaving flow: final settlement, then archive (never delete) ── */
async function openLeavingFlow(id) {
  if (!requireManager("openLeavingFlow")) return;
  const m = members.find(x => x.id === id); if (!m) return;
  const { month, year } = thisMonth();
  const key = monthKey(year, month);
  const prevInfo = previousMonth(month, year);

  const [allMeals, allBazar, rentRec, utilRes, prevUtilRes] = await Promise.all([
    dbGetAll("meals"), dbGetAll("bazar"), dbGetMonth("rent", key),
    getClient().from("utility_payments").select("*").eq("mess_id", messId()).eq("month_key", key).maybeSingle(),
    getClient().from("utility_payments").select("*").eq("mess_id", messId()).eq("month_key", prevInfo.key).maybeSingle(),
  ]);

  const calc = calcMemberSettlement(m, allMeals, allBazar, rentRec, utilRes.data, prevUtilRes.data, key);
  const net = calc.netPayable;
  const netColor = net > 0 ? "var(--red)" : net < 0 ? "var(--green)" : "var(--text3)";
  const netLabel = net > 0 ? `Owes ${fmtTk(net)}` : net < 0 ? `Mess owes them ${fmtTk(Math.abs(net))}` : "Fully settled " + ic("check") + "";

  document.getElementById("modal-content").innerHTML = `
    <div class="modal-title">Remove ${safeText(m.name)}</div>
    <div class="modal-sub">Final settlement check — they'll be archived, and all their records kept</div>

    <div style="background:var(--bg3);border:1px solid var(--border);border-radius:var(--radius-sm);padding:14px;margin-bottom:16px">
      <div style="font-size:11px;color:var(--text3);text-transform:uppercase;letter-spacing:.5px;margin-bottom:8px">Current settlement — ${MONTHS[month]} ${year}</div>
      <div style="display:flex;gap:16px;flex-wrap:wrap">
        <div><div style="font-size:10px;color:var(--text3)">Meal cost</div><div style="font-weight:700;color:var(--red)">${fmtTk(calc.mealCost)}</div></div>
        <div><div style="font-size:10px;color:var(--text3)">Rent</div><div style="font-weight:700;color:var(--red)">${fmtTk(calc.roomRent)}</div></div>
        <div><div style="font-size:10px;color:var(--text3)">Utility</div><div style="font-weight:700;color:var(--red)">${fmtTk(round2(calc.prepaidUtility + calc.postpaidUtility))}</div></div>
        <div><div style="font-size:10px;color:var(--text3)">Bazar credit</div><div style="font-weight:700;color:var(--green)">-${fmtTk(calc.memberBazar)}</div></div>
      </div>
      <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border);display:flex;align-items:center;justify-content:space-between">
        <span style="font-size:13px;font-weight:600">Net balance</span>
        <span style="font-size:18px;font-weight:800;color:${netColor}">${netLabel}</span>
      </div>
    </div>

    ${net !== 0 ? `
    <div style="background:var(--accent-bg);border:1px solid rgba(212,168,83,.25);border-radius:var(--radius-sm);padding:10px 14px;margin-bottom:14px;font-size:12px;color:var(--accent-text)">
      ${ic("alert", "ic-amber")} This member has an outstanding balance. Settle it before removing, or proceed anyway — the balance stays on record if they're restored later.
    </div>` : `
    <div style="background:var(--green-bg);border:1px solid rgba(76,175,130,.25);border-radius:var(--radius-sm);padding:10px 14px;margin-bottom:14px;font-size:12px;color:var(--green)">
      ${ic("check")} Balance is clear — safe to remove.
    </div>`}

    ${Number(m.advance) > 0 ? `<div style="font-size:12px;color:var(--accent-text);margin-bottom:12px">${ic("alert", "ic-amber")} Their advance of ${fmtTk(Number(m.advance))} will not be used. If someone is taking their place, use Replace instead.</div>` : ""}
    <div class="field">
      <label>Last day living here</label>
      <input type="date" class="input" id="leave-date" value="${today()}"/>
      <div style="font-size:11px;color:var(--text3);margin-top:4px">They stop sharing bills after this month. Their last month's meals and khala/other share still show up in next month's settlement (Monthly Log and Collect Payment, marked "left"), so you can collect it then.</div>
    </div>

    <div class="modal-footer">
      <button class="btn btn-ghost" data-on-click="closeModal()">Cancel</button>
      <button class="btn btn-danger" data-on-click="archiveMember('${m.id}')">${net !== 0 ? "Remove anyway" : "Remove member"}</button>
    </div>`;
  openModal();
}

async function archiveMember(id) {
  if (!requireManager("archiveMember")) return;
  const m = members.find(x => x.id === id); if (!m) return;
  if (m.role === "manager") { toast("Transfer the manager role before removing this member", "error"); return; }
  const leftAt = document.getElementById("leave-date")?.value || today();
  if (m.joined && leftAt < String(m.joined).slice(0, 10)) { toast("Last day can't be before their joined date", "error"); return; }
  closeModal();
  const name = _decodeName(m.name);            // showConfirm escapes its text itself
  showConfirm({
    title: 'Confirm removal',
    body: `Remove ${name} from the mess? They won't be able to sign in and won't appear in meals, bazar or settlements any more. Nothing is deleted — their meals, bazar, payments and receipts are kept, and you can restore them under Former members.`,
    confirmLabel: 'Remove member',
    danger: true,
    onConfirm: async () => {
      try {
        await dbArchiveMember(id, leftAt);
        await logAudit("update", "member", m.name, `Member "${m.name}" removed (archived — records kept), last day ${leftAt}`);
        members = await dbGetMembers(); buildInitialsMap(members); toast(hasLeft({ left_at: leftAt }) ? name + ' removed — records kept' : name + ' will leave on ' + leftAt); renderMembersTable(); renderRolesList(); _renderTransferList();
      } catch(e) { toast('Error: ' + e.message, 'error'); }
    }
  });
}

/* ── Password modals (shared manager + member) ── */
function openManagerResetPasswordModal(memberId) {
  if (!requireManager("openManagerResetPasswordModal")) return;
  if (memberId === currentUser?.memberId) { openChangePasswordModal(); return; }
  const member = members.find(m => m.id === memberId);
  if (!member) { toast("Member not found", "error"); return; }
  document.getElementById("modal-content").innerHTML = `
    <div class="modal-title">${ic("key")} Reset Password — ${safeText(member.name)}</div>
    <div class="modal-sub">Set a new password for this member.</div>
    <div class="field"><label>New password *</label><input type="password" class="input" id="mrp-new" placeholder="Min 8 characters" autocomplete="new-password"/></div>
    <div class="field"><label>Confirm new password *</label><input type="password" class="input" id="mrp-confirm" placeholder="Repeat new password" autocomplete="new-password"/></div>
    <div id="mrp-error" style="display:none;color:var(--red);font-size:13px;margin-bottom:8px"></div>
    <div class="modal-footer">
      <button class="btn btn-ghost" data-on-click="closeModal()">Cancel</button>
      <button class="btn btn-primary" data-member-id="${escapeHtml(memberId)}" data-on-click="doManagerResetPassword(this.dataset.memberId)">Set new password</button>
    </div>`;
  openModal();
}

async function doManagerResetPassword(memberId) {
  if (!requireManager("doManagerResetPassword")) return;
  // Only the id travels through the click handler; the name is looked up here.
  const memberName = members.find(m => m.id === memberId)?.name;
  if (!memberName) { toast("Member not found", "error"); return; }
  // Your own password needs the current one (Change password), never this shortcut.
  if (memberId === currentUser?.memberId) { toast("Use Change password for your own account", "error"); return; }
  const newPw = document.getElementById("mrp-new")?.value;
  const confirmPw = document.getElementById("mrp-confirm")?.value;
  const errEl = document.getElementById("mrp-error");
  const showErr = (msg) => { errEl.style.display = "block"; errEl.textContent = msg; };
  errEl.style.display = "none";
  if (!newPw || newPw.length < 8) return showErr("Password must be at least 8 characters.");
  if (newPw !== confirmPw) return showErr("Passwords do not match.");
  try {
    const newHash = await hashPassword(newPw);
    const { error } = await getClient().from("members").update({ password: newHash }).eq("id", memberId).eq("mess_id", messId());
    if (error) throw error;
    await logAudit("update", "member", auditName(memberName), `Reset the password of ${auditName(memberName)}`);
    closeModal(); toast(`Password reset for ${memberName}`, "success");
  } catch(e) { showErr("Error: " + e.message); }
}
