/* ═══════════════════════════════════════════
   NAV ICONS
═══════════════════════════════════════════ */
const IC = {
  dash:    `<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="1" y="1" width="6" height="6" rx="1"/><rect x="9" y="1" width="6" height="6" rx="1"/><rect x="1" y="9" width="6" height="6" rx="1"/><rect x="9" y="9" width="6" height="6" rx="1"/></svg>`,
  profile: `<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="5" r="3"/><path d="M2 14c0-3.3 2.7-6 6-6s6 2.7 6 6"/></svg>`,
  meal:    `<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 2v12M8 2v4M13 2v12M8 6c0 2.5-2 3-2 5"/></svg>`,
  bazar:   `<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 4h12l-1.5 7H3.5L2 4z"/><circle cx="6" cy="13" r="1"/><circle cx="11" cy="13" r="1"/></svg>`,
  util:    `<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 1v3M8 12v3M3.5 3.5l2 2M10.5 10.5l2 2M1 8h3M12 8h3M3.5 12.5l2-2M10.5 5.5l2-2"/></svg>`,
  rent:    `<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="5" width="12" height="9" rx="1"/><path d="M5 5V4a3 3 0 016 0v1"/><path d="M8 9v2"/></svg>`,
  log:     `<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 2h10a1 1 0 011 1v10a1 1 0 01-1 1H3a1 1 0 01-1-1V3a1 1 0 011-1z"/><path d="M5 6h6M5 9h4"/></svg>`,
  members: `<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="6" cy="5" r="2.5"/><path d="M1 13c0-2.8 2.2-5 5-5"/><circle cx="12" cy="7" r="2"/><path d="M9 14c0-1.7 1.3-3 3-3s3 1.3 3 3"/></svg>`,
  announce:`<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M13 5L8 8 3 5M3 4h10a1 1 0 011 1v6a1 1 0 01-1 1H3a1 1 0 01-1-1V5a1 1 0 011-1z"/></svg>`,
  chores:  `<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 8h12M2 4h12M2 12h8"/></svg>`,
  bell:    `<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 1a5 5 0 015 5v3l1.5 2H1.5L3 9V6a5 5 0 015-5zM6.5 13a1.5 1.5 0 003 0"/></svg>`,
  transfer:`<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M11 3l3 3-3 3M2 6h12M5 13l-3-3 3-3M14 10H2"/></svg>`,
  logout:  `<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M6 2H3a1 1 0 00-1 1v10a1 1 0 001 1h3M10 11l3-3-3-3M13 8H6"/></svg>`,
  moon:    `<svg class="nav-icon moon-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M13 10.5A5.5 5.5 0 015.5 3 6 6 0 1013 10.5z"/></svg>`,
  sun:     `<svg class="nav-icon sun-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="3"/><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.5 1.5M11.5 11.5L13 13M13 3l-1.5 1.5M4.5 11.5L3 13"/></svg>`,
  chart:   `<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 12l3-4 3 2 3-5 3 3"/><path d="M2 14h12"/></svg>`,
  export:  `<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 1v8M5 6l3 3 3-3"/><path d="M2 11v2a1 1 0 001 1h10a1 1 0 001-1v-2"/></svg>`,
  audit:   `<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="6"/><path d="M8 5v3l2 2"/></svg>`,
  attend:  `<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="3" width="12" height="11" rx="1"/><path d="M5 1v3M11 1v3M2 7h12M6 11l1.5 1.5L11 9"/></svg>`,
  rules:   `<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 2h8a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V3a1 1 0 011-1z"/><path d="M5 6h6M5 9h4M5 12h3"/></svg>`,
  broadcast:`<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M1 8c0 0 3-5 7-5s7 5 7 5-3 5-7 5-7-5-7-5z"/><circle cx="8" cy="8" r="2"/></svg>`,
  roles:   `<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="5" cy="5" r="2"/><circle cx="11" cy="5" r="2"/><path d="M1 13c0-2.2 1.8-4 4-4"/><path d="M8 13c0-2.2 1.8-4 4-4s4 1.8 4 4"/><path d="M7 9h2"/></svg>`,
  lock:    `<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="7" width="10" height="8" rx="1"/><path d="M5 7V5a3 3 0 016 0v2"/><circle cx="8" cy="11" r="1" fill="currentColor" stroke="none"/></svg>`,
  fund:    `<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="6"/><path d="M8 5v6M6 7h3a1 1 0 010 2H7a1 1 0 000 2h3"/></svg>`,
};

const MANAGER_NAV = [
  { section:"Overview" },
  { page:"dashboard",     label:"Dashboard",       icon:IC.dash },
  { page:"profiles",      label:"Member Profiles", icon:IC.profile },

  { section:"Entry" },
  { page:"meals",         label:"Meal Entry",      icon:IC.meal },
  { page:"bazar",         label:"Bazar Entry",     icon:IC.bazar },
  { page:"utility",       label:"Utility Entry",   icon:IC.util },
  { page:"rent",          label:"Room Rent",       icon:IC.rent },
  { page:"collect",       label:"Collect Payment", icon:IC.bazar },

  { section:"Reports" },
  { page:"log",           label:"Monthly Log",     icon:IC.log },
  { page:"rate-chart",    label:"Analytics",       icon:IC.chart },
  { page:"audit-log",     label:"Audit Log",       icon:IC.audit },
  { page:"mess-rules",    label:"Mess Rules",      icon:IC.rules },
  { page:"month-lock",    label:"Month Close",     icon:IC.lock },
  { page:"mess-fund",     label:"Mess Fund",       icon:IC.fund },

  { section:"Mess" },
  { page:"messages",      label:"Messages",        icon:IC.broadcast },
  { page:"notifications", label:"Member Updates",  short:"Updates", icon:IC.bell },
  { page:"members",       label:"Members",         icon:IC.members },

  { section:"Account" },
  { page:"my-profile",    label:"My Profile",      icon:IC.profile },
];

const MEMBER_NAV = [
  { section:"My Account" },
  { page:"my-dashboard",  label:"My Dashboard",   icon:IC.dash },
  { page:"my-profile",    label:"My Profile",     icon:IC.profile },

  { section:"Mess" },
  { page:"my-meals",      label:"Meal Log",       icon:IC.meal },
  { page:"my-bazar",      label:"Bazar Log",      icon:IC.bazar },
  { page:"my-payments",   label:"Utility & Rent", icon:IC.rent },
  { page:"give-payment",  label:"Give Payment",   icon:IC.fund },
  { page:"my-receipts",   label:"My Receipts",    icon:IC.log },
  { page:"my-month-log",  label:"Monthly Log",    icon:IC.log },
  { page:"my-messages",   label:"Messages",       icon:IC.broadcast },
  { page:"my-rules",      label:"Mess Info",      icon:IC.rules },
];

/* ═══════════════════════════════════════════
   VIEW AS MEMBER
   A manager / sub-manager previews the app exactly as a member sees it, using
   their own member record. It only changes what is shown: the role (and every
   permission check and route guard) stays manager. Kept per browser tab and
   tied to the member id, so another sign-in in the same tab never inherits it.
═══════════════════════════════════════════ */
const VIEW_AS_KEY = "mm_view_as_member";
const IC_EYE  = `<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M1 8s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5z"/><circle cx="8" cy="8" r="2"/></svg>`;
const IC_BACK = `<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M7 3L2 8l5 5M2 8h12"/></svg>`;

function isManagerRole() { return currentUser?.role === "manager" || currentUser?.role === "sub_manager"; }
function isMemberView() {
  if (!isManagerRole() || !currentUser.memberId) return false;
  try { return sessionStorage.getItem(VIEW_AS_KEY) === currentUser.memberId; } catch (_) { return false; }
}
function viewAsMember() {
  if (!isManagerRole()) return;
  if (!members.some(m => m.id === currentUser.memberId)) { toast("Your member profile wasn't found", "error"); return; }
  try { sessionStorage.setItem(VIEW_AS_KEY, currentUser.memberId); } catch (_) { toast("Can't switch views in this browser mode", "error"); return; }
  closeMobileMore();
  Router.resetShell();
  navigate("my-dashboard");
  toast("Viewing as a member — your manager access is unchanged");
}
function backToManagerView() {
  try { sessionStorage.removeItem(VIEW_AS_KEY); } catch (_) {}
  closeMobileMore();
  Router.resetShell();
  navigate("dashboard");
}

/* ═══════════════════════════════════════════
   BUILD NAV
═══════════════════════════════════════════ */
function buildNav() {
  const asMember  = isMemberView();
  const isManager = currentUser.role === "manager" && !asMember;
  const isSubMgr  = currentUser.role === "sub_manager" && !asMember;
  const nav = (isManager || isSubMgr) ? MANAGER_NAV : MEMBER_NAV;

  // Filter out pages sub_manager can't access
  const subMgrBlocked = FULL_MANAGER_ONLY_PAGES;
  const filteredNav = isSubMgr
    ? nav.filter(i => !i.page || !subMgrBlocked.includes(i.page))
    : nav;

  /* Sidebar */
  let sidebarHTML = asMember
    ? '<div class="nav-section">Manager</div>' +
      '<button class="nav-item view-as-item view-as-back" data-on-click="backToManagerView()" data-page="back-to-manager">' + IC_BACK + 'Back to manager view</button>'
    : "";

  for (const i of filteredNav) {
    if (i.section) {
      sidebarHTML += '<div class="nav-section">' + i.section + '</div>';
    } else {
      let badge = "";

      if (i.page === "notifications") {
        badge = '<span class="notif-badge" id="notif-badge" style="display:none">0</span>';
      }

      if (i.page === "my-messages") {
        badge = '<span class="notif-badge" id="announce-notif-badge" style="display:none">0</span>';
      }

      sidebarHTML +=
        '<button class="nav-item" data-on-click="navigate(\'' + i.page + '\')" data-page="' + i.page + '">' +
          i.icon +
          i.label +
          badge +
        '</button>';
    }
  }

  if (isManager || isSubMgr) {
    sidebarHTML += '<div class="nav-section">Preview</div>' +
      '<button class="nav-item view-as-item" data-on-click="viewAsMember()" data-page="view-as-member">' + IC_EYE + 'View as member</button>';
  }

  document.getElementById("sidebar-nav").innerHTML = sidebarHTML;

  /* Mobile bottom nav: only main options + More */
  const managerMainPages = [
    "dashboard",
    "meals",
    "bazar",
    "notifications",
  ];

  const memberMainPages = [
    "my-dashboard",
    "my-meals",
    "my-bazar",
    "my-payments",
  ];

  const mainPages = (isManager || isSubMgr) ? managerMainPages : memberMainPages;

  const mobileMainItems = filteredNav.filter(i =>
    !i.section && mainPages.includes(i.page)
  );

  const mobileMoreItems = filteredNav.filter(i =>
    !i.section && !mainPages.includes(i.page)
  );

  let mobileNavHTML = "";

  for (const i of mobileMainItems) {
    let badge = "";

    if (i.page === "notifications") {
      badge = '<span class="notif-badge mob-inline-badge" id="notif-badge-mobile" style="display:none">0</span>';
    }

    if (i.page === "my-messages") {
      badge = '<span class="notif-badge mob-inline-badge" id="announce-notif-badge-mobile" style="display:none">0</span>';
    }

    mobileNavHTML +=
      '<button class="mob-nav-btn" data-on-click="navigate(\'' + i.page + '\')" data-page="' + i.page + '">' +
        i.icon +
        '<span>' + (i.short || i.label) + '</span>' +
        badge +
      '</button>';
  }

  mobileNavHTML += `
    <button class="mob-nav-btn" data-on-click="toggleMobileMore()" id="mob-more-btn" data-page="more">
      <svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
        <circle cx="3" cy="8" r="1.2" fill="currentColor"/>
        <circle cx="8" cy="8" r="1.2" fill="currentColor"/>
        <circle cx="13" cy="8" r="1.2" fill="currentColor"/>
      </svg>
      <span>More</span>
    </button>`;

  document.getElementById("mobile-nav").innerHTML = mobileNavHTML;

  /* Remove old drawer if exists */
  const existing = document.getElementById("mobile-more-drawer");
  if (existing) existing.remove();

  const existingBg = document.getElementById("mobile-more-bg");
  if (existingBg) existingBg.remove();

  /* More drawer backdrop */
  const backdrop = document.createElement("div");
  backdrop.id = "mobile-more-bg";
  backdrop.onclick = closeMobileMore;
  document.body.appendChild(backdrop);

  /* More drawer items */
  let drawerItemsHTML = asMember
    ? `<button class="mob-drawer-item view-as-item view-as-back" data-on-click="backToManagerView()" data-page="back-to-manager">${IC_BACK}<span>Back to manager view</span></button>`
    : (isManager || isSubMgr)
      ? `<button class="mob-drawer-item view-as-item" data-on-click="viewAsMember()" data-page="view-as-member">${IC_EYE}<span>View as member</span></button>`
      : "";

  for (const i of mobileMoreItems) {
    let badge = "";

    if (i.page === "my-messages") {
      badge = '<span class="notif-badge" id="announce-notif-badge-drawer" style="display:none">0</span>';
    }

    drawerItemsHTML +=
      '<button class="mob-drawer-item" data-on-click="closeMobileMore();navigate(\'' + i.page + '\')" data-page="' + i.page + '">' +
        i.icon +
        '<span>' + i.label + '</span>' +
        badge +
      '</button>';
  }

  if (MM_MODE === "demo") {
    drawerItemsHTML += `
    <button class="mob-drawer-item" data-on-click="closeMobileMore();switchDemoRole()" data-page="demo-switch">
      ${IC.transfer}<span>Switch to ${isManagerRole() ? "a member's account" : "Manager view"}</span>
    </button>
    <button class="mob-drawer-item" data-on-click="closeMobileMore();resetDemo()" data-page="demo-reset">
      ${IC.audit}<span>Reset demo data</span>
    </button>`;
  }

  drawerItemsHTML += `
    <button class="mob-drawer-item" data-on-click="toggleTheme();closeMobileMore()" data-page="theme">
      ${IC.moon}
      ${IC.sun}
      <span class="drawer-theme-label">Light mode</span>
    </button>

    <button class="mob-drawer-item" data-on-click="closeMobileMore();openChangePasswordModal(currentUser?.memberId)" data-page="change-pw">
      <svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="7" width="10" height="7" rx="1.5"/><path d="M5 7V5a3 3 0 016 0v2"/><circle cx="8" cy="11" r="1" fill="currentColor" stroke="none"/></svg>
      <span>Change Password</span>
    </button>

    <button class="mob-drawer-item mob-drawer-signout" data-on-click="doLogout()" data-page="logout">
      ${IC.logout}
      <span>${MM_MODE === "demo" ? "Exit demo" : "Sign out"}</span>
    </button>`;

  const drawer = document.createElement("div");
  drawer.id = "mobile-more-drawer";

  drawer.innerHTML = `
    <div class="mob-drawer-handle"></div>

    <div class="mob-drawer-header">
      <div class="mob-drawer-title">More options</div>
      <button data-on-click="closeMobileMore()" class="mob-drawer-close" aria-label="Close">${ic("x")}</button>
    </div>

    <div class="mob-drawer-user">
      <div class="avatar" style="background:${currentUser._col?.bg || "#d4a8532e"};color:${currentUser._col?.fg || "#d4a853"};width:36px;height:36px;font-size:13px">
        ${avFace(currentUser.memberId, currentUser.name)}
      </div>

      <div>
        <div style="font-weight:600;font-size:14px">${escapeHtml(currentUser.name)}</div>
        <div style="font-size:11px;color:var(--text3)">
          ${isManager ? ic("crown") + " Manager" : isSubMgr ? ic("zap") + " Sub-manager" : "Member"} · @${escapeHtml(currentUser.username)}
        </div>
      </div>
    </div>

    <div class="mob-drawer-grid">
      ${drawerItemsHTML}
    </div>`;

  document.body.appendChild(drawer);

  const logoutBtn = document.getElementById("sidebar-logout");
  if (logoutBtn) logoutBtn.innerHTML = IC.logout + (MM_MODE === "demo" ? "Exit demo" : "Sign out");
  const swapBtn = document.getElementById("demo-switch-label");
  // demo account switch follows the real role, not "View as member"
  if (swapBtn) swapBtn.textContent = isManagerRole() ? "Switch to a member's account" : "Switch to Manager view";

  if (isManager || isSubMgr) refreshNotifBadge();
  else refreshMemberAnnounceBadge();
}

function toggleMobileMore() {
  const drawer = document.getElementById("mobile-more-drawer");
  const bg = document.getElementById("mobile-more-bg");
  const moreBtn = document.getElementById("mob-more-btn");

  if (!drawer || !bg) return;

  if (drawer.classList.contains("open")) {
    closeMobileMore();
  } else {
    cancelClose(bg);
    drawer.classList.add("open");
    bg.classList.add("open");
    moreBtn?.classList.add("active");
  }
}

function closeMobileMore() {
  const drawer = document.getElementById("mobile-more-drawer");
  const bg = document.getElementById("mobile-more-bg");
  const moreBtn = document.getElementById("mob-more-btn");

  if (drawer) drawer.classList.remove("open"); // slides down via its transform transition
  animateClose(bg);

  moreBtn?.classList.remove("active");
}

function removeMobileMoreDrawer() {
  const existing = document.getElementById("mobile-more-drawer");
  if (existing) existing.remove();

  const existingBg = document.getElementById("mobile-more-bg");
  if (existingBg) existingBg.remove();

  document.getElementById("mob-more-btn")?.classList.remove("active");
}

/* ═══════════════════════════════════════════
   BADGES
═══════════════════════════════════════════ */
async function refreshNotifBadge() {
  const count = await getPendingCount();

  const badges = [
    document.getElementById("notif-badge"),
    document.getElementById("notif-badge-mobile"),
  ];

  badges.forEach(badge => {
    if (!badge) return;

    badge.textContent = count;
    badge.style.display = count > 0 ? "inline-flex" : "none";
  });
}

async function refreshMemberAnnounceBadge() {
  const badges = [
    document.getElementById("announce-notif-badge"),
    document.getElementById("announce-notif-badge-mobile"),
    document.getElementById("announce-notif-badge-drawer"),
  ];

  if (!badges.some(Boolean)) return;

  const count = await getUnreadAnnouncementCount();

  badges.forEach(badge => {
    if (!badge) return;

    badge.textContent = count;
    badge.style.display = count > 0 ? "inline-flex" : "none";
  });
}

/* ═══════════════════════════════════════════
   SIDEBAR USER
═══════════════════════════════════════════ */
function updateSidebarUser() {
  if (!currentUser) return;

  const asMember  = isMemberView();
  const isManager = currentUser.role === "manager" && !asMember;
  const isSubMgr  = currentUser.role === "sub_manager" && !asMember;
  const idx = members.findIndex(m => m.id === currentUser.memberId);
  const col = isManager
    ? { bg:"#d4a8532e", fg:"#d4a853" }
    : isSubMgr
      ? { bg:"#5b9bd52e", fg:"#5b9bd5" }
      : avatarCol(idx);

  document.getElementById("sidebar-user").innerHTML = `
    <div class="su-avatar" style="background:${col.bg};color:${col.fg}">
      ${avFace(currentUser.memberId, currentUser.name)}
    </div>

    <div class="su-info">
      <div class="su-name">${escapeHtml(currentUser.name)}</div>
      <div class="su-role">${isManager ? ic("crown") + " Manager" : isSubMgr ? ic("zap") + " Sub-manager" : asMember ? ic("eye") + " Member view" : "Member"}</div>
    </div>`;

  const mob = document.getElementById("mob-user-badge");

  if (mob) {
    mob.style.background = col.bg;
    mob.style.color = col.fg;
    mob.innerHTML = avFace(currentUser.memberId, currentUser.name);
  }
}

/* ═══════════════════════════════════════════
   PAGE ROUTING
═══════════════════════════════════════════ */
// Changing page = changing the URL (#/app/<page>); the router calls showPage().
function navigate(page, param) { Router.openPage(page, param); }

function showPage(page) {
  currentPage = page;

  closeMobileMore();

  document.querySelectorAll(".nav-item").forEach(n => {
    n.classList.toggle("active", n.dataset.page === page);
  });

  document.querySelectorAll(".mob-nav-btn").forEach(b => {
    b.classList.toggle("active", b.dataset.page === page);
  });

  const moreBtn = document.getElementById("mob-more-btn");
  if (moreBtn) moreBtn.classList.remove("mob-more-active");

  const main = document.getElementById("main-content");

  main.innerHTML = typeof pageSkeleton === "function" ? pageSkeleton() : `
    <div class="loading" style="min-height:200px">
      <div class="spinner"></div>
      Loading…
    </div>`;

  return renderPage(page);
}

// Single source of truth for who may open what (also used by the router guard).
// Pages whose actions are full-manager only (FULL_MANAGER_ONLY_FNS) — hidden from sub-managers
// so they never see a form they can't save.
const FULL_MANAGER_ONLY_PAGES = ["members", "transfer", "manager-roles", "mess-rules", "month-lock", "mess-fund"];
const MANAGER_OR_SUB_PAGES = [
  "dashboard", "profiles", "meals", "bazar", "utility", "rent",
  "collect", "log", "notifications",
  "rate-chart", "audit-log",
  "messages", "mess-rules", "month-lock", "mess-fund",
];
function guardPage(page, role) {
  const isManager = role === "manager", isSubMgr = role === "sub_manager";
  if (!isManager && FULL_MANAGER_ONLY_PAGES.includes(page)) return isSubMgr ? "dashboard" : "my-dashboard";
  if (!isManager && !isSubMgr && MANAGER_OR_SUB_PAGES.includes(page)) return "my-dashboard";
  return page;
}
function pageLabel(page) {
  if (page === "receipt") return "Receipt";
  const hit = [...MANAGER_NAV, ...MEMBER_NAV].find(i => i.page === page);
  return hit ? hit.label : "";
}

/* The signed-in member as the database has them now: an archived member is signed
   out, and a rename by the manager reaches their open session. false = signed out. */
function syncCurrentMember() {
  const id = currentUser?.memberId;
  if (!id) return true;
  if (formerMembers.some(m => m.id === id)) {
    toast("Your account has been removed from this mess", "error");
    doLogout();
    return false;
  }
  const me = members.find(m => m.id === id);
  const name = me && MemberKeys.unescape(me.name);
  if (name && name !== currentUser.name) {
    currentUser.name = name;
    saveSession(currentUser, currentMess, _getSessionToken());
  }
  return true;
}

async function renderPage(page) {
  const token = (renderPage._t = (renderPage._t || 0) + 1); // drop out-of-order renders
  members = await dbGetMembers(); buildInitialsMap(members);
  if (token !== renderPage._t) return;
  if (!syncCurrentMember()) return;

  updateSidebarUser();

  const main = document.getElementById("main-content");
  const isManager = currentUser.role === "manager";
  const isSubMgr  = currentUser.role === "sub_manager";

  page = guardPage(page, currentUser.role);

  main.innerHTML = "";

  if (isMemberView()) {
    const bar = document.createElement("div");
    bar.className = "view-as-bar";
    bar.innerHTML = `<span>${ic("eye")} You're viewing as a member — <b>${escapeHtml(currentUser.name)}</b></span>
      <button class="btn btn-sm btn-primary" data-on-click="backToManagerView()">Back to manager view</button>`;
    main.appendChild(bar);
  }

  const div = document.createElement("div");
  div.className = "page-enter";
  div.style.minHeight = "100%";

  main.appendChild(div);

  try {
    switch (page) {
      case "dashboard":      await renderDashboard(div);              break;
      case "profiles":       await renderProfiles(div);               break;
      case "meals":                renderMeals(div);                  break;
      case "bazar":                renderBazar(div);                  break;
      case "utility":        await renderUtility(div);                break;
      case "rent":                 renderRent(div);                   break;
      case "collect":        await renderCollect(div);                break;
      case "log":                  renderLog(div);                    break;
      case "members":              renderMembers(div);                break;
      case "transfer":       await renderTransferRole(div);           break;
      case "notifications":  await renderNotifications(div);          break;

      // ── New manager pages ──
      case "rate-chart":     await renderMealRateChart(div);          break;
      case "audit-log":      await renderAuditLog(div);               break;
      case "month-lock":     await renderMonthLock(div);              break;
      case "messages":       await renderMessages(div, true);          break;


      case "mess-fund":      await renderMessFund(div);               break;
      case "mess-rules":     await renderMessRules(div, true);        break;

      // ── Member pages ──
      case "my-profile":     await renderMyProfile(div);              break;
      case "my-dashboard":   await renderMyDashboard(div);            break;
      case "my-meals":       await renderMyMeals(div);                break;
      case "my-bazar":       await renderMyBazar(div);                break;
      case "my-payments":    await renderMyPayments(div);             break;
      case "give-payment":   await renderGivePayment(div);            break;
      case "my-month-log":         renderMyMonthLog(div);             break;
      case "mess-overview":  await renderMessOverview(div);           break;

      // ── New member pages ──
      case "my-messages":    await renderMessages(div, false);         break;
      case "my-rules":       await renderMessRules(div, false);       break;
      case "my-receipts":    await renderMyReceipts(div);             break;

      // ── Both roles: one receipt by link (#/app/receipt/<id>) ──
      case "receipt":        await renderReceiptPage(div, window.MM_PAGE_PARAM); break;

      default:
        div.innerHTML = '<div class="content"><div class="empty">Page not found</div></div>';
    }
  } catch (e) {
    div.innerHTML = `
      <div class="content">
        <div class="empty">Error loading page: ${escapeHtml(e.message)}</div>
      </div>`;

    console.error(e);
  }
}