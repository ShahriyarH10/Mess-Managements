/* ═══════════════════════════════════════════════
   MEMBER — Year recap, the story: a full-screen overlay over the dashboard.
   The player (card, slides, sharing) is shared: managers and sub-managers get the
   whole mess's year from js/manager/mess-recap.js through showRecapOn().
   Figures come from recap-data.js. Opens by itself once per member per device
   for the year so far (December) and once more when the year is final (January);
   a dashboard card reopens it. The personal recap never opens by itself for managers
   (they reach it from member view); the mess recap does.
   ═══════════════════════════════════════════════ */
let _recap = null;            // { kind: "my"|"mess", data, win, name, mess, lines, slides, at }
const _recapSeen = new Set(); // fallback when storage is blocked: at most once per page load

const _recapDate = (ymd) => `${Number(ymd.slice(8, 10))} ${MONTHS[Number(ymd.slice(5, 7)) - 1].slice(0, 3)}`;
const _recapMonth = (key) => MONTHS[Number(key.slice(5, 7)) - 1];
const _recapNum = (n) => Number(n).toLocaleString("en-IN");
const _recapTk = (n) => fmtTk(Math.round(n));
const _recapPlural = (n, one, many) => `${_recapNum(n)} ${Number(n) === 1 ? one : many}`;

/* Same split as the session: the sandbox never writes to localStorage. */
function _recapStore() { return MM_MODE === "demo" ? sessionStorage : localStorage; }
function _recapKey({ win, kind }) { return `mm_recap_${kind === "mess" ? "mess_" : ""}${win.year}${win.final ? "_final" : ""}_${currentUser.memberId}`; }
function _recapWasSeen(r) {
  const k = _recapKey(r);
  if (_recapSeen.has(MM_MODE + k)) return true;
  try { return _recapStore().getItem(k) === "1"; } catch (_) { return false; }
}
function _recapMarkSeen(r) {
  const k = _recapKey(r);
  _recapSeen.add(MM_MODE + k);
  try { _recapStore().setItem(k, "1"); } catch (_) { /* storage blocked: remembered until reload */ }
}

/* Called by renderMyDashboard with the rows it already loaded. */
function mountYearRecap(el, rows) {
  const now = new Date(), win = recapYearFor(now);
  if (!win || !el.isConnected) return;
  const data = buildYearRecap({ ...rows, year: win.year, now });
  if (!data) return;
  // names may be stored HTML-escaped: keep the plain text, escape when rendering
  const r = { kind: "my", data, win, name: _plainName(rows.member.name), mess: _plainName(currentMess?.name) };
  r.lines = _recapCardLines(r);
  r.slides = _recapSlides(r);
  showRecapOn(el, r, {
    page: "my-dashboard", auto: currentUser.role === "member",
    heading: win.final ? `Your ${win.year} at the mess` : `Your ${win.year} so far`,
    summary: [data.meals.total && _recapPlural(data.meals.total, "meal", "meals"), data.bazar.trips && _recapPlural(data.bazar.trips, "bazar day", "bazar days"), data.title && data.title.name],
  });
}

/* Put a recap on a dashboard: the card, plus opening it the first time. */
function showRecapOn(el, r, { page, auto, heading, summary }) {
  const { win } = r;
  _recap = { ...r, at: 0 };
  el.querySelector(".content")?.insertAdjacentHTML("afterbegin", `
    <div class="card rc-card">
      <div class="rc-card-year" aria-hidden="true">${win.year}</div>
      <div class="rc-card-txt">
        <b>${heading}</b>
        <span>${summary.filter(Boolean).join(" · ")}</span>
      </div>
      <button class="btn btn-primary btn-sm" data-on-click="openYearRecap()">Open recap</button>
    </div>`);

  if (auto && !_recapWasSeen(r)) _recapOpenWhenReady(el, page, 0);
}

/* Wait for the loading splash to leave, so the intro isn't played behind it. */
function _recapOpenWhenReady(el, page, tries) {
  if (!el.isConnected || currentPage !== page || document.querySelector(".modal-bg.open")) return;
  if (document.getElementById("boot-splash") && tries < 50) { setTimeout(_recapOpenWhenReady, 100, el, page, tries + 1); return; }
  openYearRecap();
}

/* ── Slides ── */

/* The year as 12 rows of days; a day's strength is how many meals were eaten. */
function _recapLedger({ data }, labels) {
  const max = Math.max(...Object.values(data.meals.byDate), 1);
  let out = "", n = 0;
  for (let m = 0; m < 12; m++) {
    if (labels) out += `<span>${MONTHS[m].slice(0, 3)}</span>`;
    const len = new Date(data.year, m + 1, 0).getDate();
    for (let d = 1; d <= 31; d++) {
      if (d > len) { out += `<i class="rc-none"></i>`; continue; }
      const v = data.meals.byDate[`${data.year}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`] || 0;
      out += v ? `<i class="on" style="--a:${Math.round((0.35 + 0.65 * v / max) * 100)}%;--n:${n}"></i>` : "<i></i>";
      n++;
    }
  }
  return `<div class="rc-ledger${labels ? " rc-labelled" : ""}" aria-hidden="true">${out}</div>`;
}

const _recapFact = (value, text) => `<div class="rc-fact"><b>${value}</b><span>${text}</span></div>`;

/* Opening slide: the rolling year over the lit-up days. */
function _recapIntro(r, heading, text) {
  const { win } = r;
  return `
    ${_recapLedger(r, false)}
    <div class="rc-intro">
      <div class="rc-year" role="text" aria-label="${win.year}">${String(win.year).split("").map((c, i) => `<span aria-hidden="true" style="--i:${i}"><b>${c}</b></span>`).join("")}</div>
      <h2 class="rc-h rc-up">${heading}</h2>
      <p class="rc-p rc-up">${text}</p>
    </div>`;
}

/* [label, amount, css colour variable] bars, widths relative to the total */
function _recapParts(parts, total) {
  return `<div class="rc-parts rc-up">${parts.filter(p => p[1] > 0).map(p => `<div><i style="--w:${Math.max(2, Math.round((p[1] / total) * 100))}%;background:var(${p[2]})"></i><span>${p[0]}</span><b>${_recapTk(p[1])}</b></div>`).join("")}</div>`;
}

/* One column per month; low / high are the months to pick out. */
function _recapMonthBars(months, valueOf, low, high) {
  if (months.length < 2) return "";
  const top = Math.max(...months.map(valueOf), 1);
  return `<div class="rc-months" aria-hidden="true">${months.map((m, i) => `<div class="${m === low ? "low" : m === high ? "high" : ""}"><i style="--h:${Math.round((valueOf(m) / top) * 100)}%;--i:${i}"></i><span>${_recapMonth(m.key).slice(0, 1)}</span></div>`).join("")}</div>`;
}

const RECAP_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/* The week as a plate cut in seven, Saturday first. Slice area (not radius) follows the value. */
function _recapWeekSlide(week, heading) {
  const max = Math.max(...week.avg), C = 100, R = 78;
  const at = (r, a) => `${(C + r * Math.sin(a)).toFixed(1)} ${(C - r * Math.cos(a)).toFixed(1)}`;
  const slices = [6, 0, 1, 2, 3, 4, 5].map((d, i) => {
    const r = Math.max(8, R * Math.sqrt(week.avg[d] / max)), a = (i / 7) * 2 * Math.PI, b = ((i + 1) / 7) * 2 * Math.PI;
    const [tx, ty] = at(R + 13, (a + b) / 2).split(" ");
    return `<path class="${d === week.most ? "top" : ""}" style="--i:${i}" d="M${C} ${C} L${at(r, a + .035)} A${r.toFixed(1)} ${r.toFixed(1)} 0 0 1 ${at(r, b - .035)} Z"/><text x="${tx}" y="${ty}" dy=".35em">${RECAP_DAYS[d].slice(0, 3)}</text>`;
  }).join("");
  return `<div class="rc-week"><svg viewBox="-4 -4 208 208" aria-hidden="true"><circle cx="${C}" cy="${C}" r="${R}"/>${slices}</svg>
      <div class="rc-title rc-week-day">${heading(RECAP_DAYS[week.most])}</div></div>`;
}

function _recapAheadNote(ahead, perMember) {
  const c = ahead.change, months = `${_recapMonth(ahead.from)} to ${_recapMonth(ahead.to)}`;
  return `That is the average of ${months}. ${c === null ? "" : `${perMember ? "Per member, it" : "It"} is ${Math.abs(c) < 3 ? "about the same as" : `${Math.abs(c)}% ${c > 0 ? "higher" : "lower"} than`} in the first three full months.`}`;
}

function _recapTitleSlide(title, label) {
  return `
      <div class="rc-seal">${ic(title.icon)}</div>
      <p class="rc-p rc-up">${label}</p>
      <div class="rc-title">${title.name}</div>
      <h2 class="rc-h rc-up">${title.why}</h2>`;
}

function _recapStepsSlide({ data, win }) {
  return `
      <h2 class="rc-h rc-lead">${win.final ? "Start the new year tidy" : `Before ${win.year} closes`}</h2>
      <div class="rc-steps">${data.steps.map((s, i) => `
        <div class="rc-step" style="--i:${i}"><span class="rc-step-ico">${ic(s.icon)}</span><span>${s.text}</span>
          <button class="btn btn-primary btn-sm" data-on-click="recapGo('${s.page}')">${s.cta}</button></div>`).join("")}</div>`;
}

function _recapFinale(r, note) {
  return `
      <canvas class="rc-canvas" width="1080" height="1350" role="img" aria-label="Summary image: ${escapeHtml(r.name)}, ${r.win.year}. ${r.lines.map(l => escapeHtml(l.join(" "))).join(", ")}"></canvas>
      <div class="rc-share-btns">
        ${_recapCanShare() ? `<button class="btn btn-primary" data-on-click="shareYearRecap()">${ic("send")} Share</button>` : ""}
        <button class="btn ${_recapCanShare() ? "btn-ghost" : "btn-primary"}" data-on-click="saveYearRecap()">${ic("save")} Save image</button>
      </div>
      <p class="rc-p">${note}</p>`;
}

function _recapSlides(r) {
  const { data: d, win } = r, mess = escapeHtml(r.mess);
  const first = escapeHtml(r.name.split(/\s+/)[0] || r.name);
  const slides = [];
  const add = (key, label, html) => slides.push({ key, label, html });
  const fact = _recapFact;

  add("intro", `${win.year} recap`, _recapIntro(r,
    `${first}, this was your year${mess ? ` at ${mess}` : ""}${win.final ? "." : ", so far."}`,
    d.meals.total ? "Every lit square behind these words is a day you ate here." : "Here is what the mess book says."));

  if (d.meals.total) {
    const split = d.meals.day + d.meals.night, dayPct = split ? Math.round((d.meals.day / split) * 100) : 0;
    add("meals", "Your meals", `
      <div class="rc-big" data-countup>${_recapNum(d.meals.total)}</div>
      <h2 class="rc-h rc-up">meals on ${_recapPlural(d.meals.days, "day", "days")}</h2>
      ${_recapLedger(r, true)}
      <div class="rc-facts rc-up">
        ${d.meals.streak.days > 1 ? fact(`${d.meals.streak.days} days`, `longest streak, ${_recapDate(d.meals.streak.from)} to ${_recapDate(d.meals.streak.to)}`) : ""}
        ${d.meals.hasSplit ? fact(`${dayPct}% day`, `${100 - dayPct}% night`) : ""}
      </div>`);
  }

  if (d.rhythm.week) add("rhythm", "Your week", `
      ${_recapWeekSlide(d.rhythm.week, w => `${w} is your day`)}
      <div class="rc-facts rc-up">
        ${fact(String(d.rhythm.week.avg[d.rhythm.week.most]), `meals on an average ${RECAP_DAYS[d.rhythm.week.most]}, ${d.rhythm.week.avg[d.rhythm.week.least]} on a ${RECAP_DAYS[d.rhythm.week.least]}`)}
        ${d.rhythm.vsMess !== null ? fact(Math.abs(d.rhythm.vsMess) < 3 ? "Right on" : `${Math.abs(d.rhythm.vsMess)}% ${d.rhythm.vsMess > 0 ? "more" : "fewer"}`, Math.abs(d.rhythm.vsMess) < 3 ? "the mess average for meals" : "meals than the mess average") : ""}
        ${d.rhythm.away > 1 ? fact(`${d.rhythm.away} days`, "longest time away") : ""}
      </div>`);

  if (d.bazar.total) add("bazar", "Your bazar", `
      <div class="rc-big" data-countup>${_recapTk(d.bazar.total)}</div>
      <h2 class="rc-h rc-up">of bazar for the mess</h2>
      <div class="rc-share rc-up" aria-hidden="true"><i style="--w:${Math.min(100, d.bazar.share)}%"></i></div>
      <p class="rc-p rc-up">${d.bazar.share >= 1 ? `That is ${d.bazar.share}% of everything the mess spent on bazar while you lived here.` : "Every bit of it went on the table."}</p>
      <div class="rc-facts rc-up">
        ${fact(_recapPlural(d.bazar.trips, "day", "days"), "you paid for bazar")}
        ${fact(_recapTk(d.bazar.biggest.amount), `biggest day, ${_recapDate(d.bazar.biggest.date)}`)}
      </div>`);

  if (d.cost.total) {
    const c = d.cost;
    add("money", "Your costs", `
      <div class="rc-big" data-countup>${_recapTk(c.total)}</div>
      <h2 class="rc-h rc-up">was your cost of living here${win.final ? "" : " so far"}</h2>
      ${_recapParts([["Meals", c.meals, "--c-meal"], ["Rent", c.rent, "--c-rent"], ["Utilities", c.util, "--c-util"]], c.total)}
      ${_recapMonthBars(c.months, m => m.total, c.cheapest, c.priciest)}
      <p class="rc-p rc-up">${c.cheapest ? `${_recapMonth(c.cheapest.key)} was your cheapest full month at ${_recapTk(c.cheapest.total)}. ${_recapMonth(c.priciest.key)} was the priciest at ${_recapTk(c.priciest.total)}. ` : ""}${c.perMeal ? `A meal cost you ${fmtTk(c.perMeal)} on average.` : ""}</p>`);
  }

  if (d.ahead) add("ahead", "Next year", `
      <div class="rc-big" data-countup>${_recapTk(d.ahead.monthly)}</div>
      <h2 class="rc-h rc-up">a month is what to plan for in ${d.year + 1}</h2>
      <p class="rc-p rc-up">${_recapAheadNote(d.ahead, false)}</p>
      <div class="rc-facts rc-up">
        ${fact(_recapTk(d.ahead.yearly), "for the whole year")}
        ${d.bazar.total && Math.abs(d.mealBalance) >= 1 ? fact(_recapTk(Math.abs(d.mealBalance)), d.mealBalance > 0 ? "of bazar beyond what you ate" : "of meals your bazar didn't cover") : ""}
      </div>`);

  if (d.title) add("title", "Your title", _recapTitleSlide(d.title, `Your ${win.year} title`));
  add("steps", "What to do next", _recapStepsSlide(r));
  add("finale", "Share your year", _recapFinale(r, "The image shows no dues or living costs."));
  return slides;
}

/* ── Open, move, close ── */

function openYearRecap() {
  if (!_recap || document.getElementById("recap")) return;
  _recapMarkSeen(_recap);
  _recap.at = 0;
  const bg = document.createElement("div");
  bg.id = "recap";
  bg.setAttribute("role", "dialog"); bg.setAttribute("aria-modal", "true"); bg.setAttribute("aria-label", `${_recap.win.year} recap`);
  bg.innerHTML = `
    <div class="rc-plate" aria-hidden="true"><svg viewBox="0 0 200 200"><circle cx="100" cy="100" r="98"/><circle cx="100" cy="100" r="72"/><circle class="rc-rim" cx="100" cy="100" r="85"/><circle class="rc-rim" cx="100" cy="100" r="60"/></svg></div>
    <div class="rc-top">
      <div class="rc-progress" aria-hidden="true">${_recap.slides.map(() => "<i></i>").join("")}</div>
      <button class="rc-close rc-sound" data-on-click="toggleRecapSound()"></button>
      <button class="rc-close" data-on-click="closeYearRecap()">Skip</button>
    </div>
    <div class="rc-stage"></div>
    <div class="rc-nav">
      <button class="btn btn-ghost rc-back" data-on-click="recapStep(-1)">Back</button>
      <button class="btn btn-primary rc-next" data-on-click="recapStep(1)">Next</button>
    </div>
    <div class="sr-only" aria-live="polite"></div>`;
  document.body.appendChild(bg);
  document.body.style.overflow = "hidden";
  bg.classList.add("open");
  _recapSwipe(bg.querySelector(".rc-stage"));
  document.addEventListener("keydown", _recapKeys);
  window.addEventListener("hashchange", closeYearRecap);
  _recapSoundBtn();
  RecapSound.slide("intro", true);
  _recapShow();
  focusDialog(bg, ".rc-next");
}

function closeYearRecap() {
  const bg = document.getElementById("recap");
  if (!bg) return;
  document.removeEventListener("keydown", _recapKeys);
  window.removeEventListener("hashchange", closeYearRecap);
  document.body.style.overflow = "";
  RecapSound.stop();
  animateClose(bg);
  releaseDialog(bg);
  bg.id = "";                                  // a reopen during the fade gets its own element
  bg.classList.add("rc-leaving");
  setTimeout(() => bg.remove(), CLOSE_MS);
}

function recapGo(page) { closeYearRecap(); navigate(page); }

function recapStep(delta) {
  if (!_recap || !document.getElementById("recap")) return;
  const next = _recap.at + delta;
  if (next >= _recap.slides.length) return closeYearRecap();
  if (next < 0) return;
  _recap.at = next;
  RecapSound.start();                          // first tap or key press starts the music
  RecapSound.slide(_recap.slides[next].key, delta > 0);
  _recapShow(delta);
}

function toggleRecapSound() { RecapSound.toggle(); _recapSoundBtn(); }
function _recapSoundBtn() {
  const b = document.querySelector("#recap .rc-sound"), on = RecapSound.isOn();
  if (!b) return;
  b.innerHTML = ic(on ? "sound" : "soundOff");
  b.setAttribute("aria-label", on ? "Turn music off" : "Turn music on");
  b.title = on ? "Music on (M)" : "Music off (M)";
}

function _recapShow(delta = 0) {
  const bg = document.getElementById("recap"), { slides, at } = _recap, s = slides[at], last = at === slides.length - 1;
  bg.dataset.slide = s.key;
  const stage = bg.querySelector(".rc-stage");
  stage.innerHTML = `<section class="rc-slide rc-s-${s.key}${delta < 0 ? " rc-from-left" : delta > 0 ? " rc-from-right" : ""}" aria-label="${s.label}">${s.html}</section>`;
  stage.scrollTop = 0;
  bg.querySelectorAll(".rc-progress i").forEach((b, i) => b.classList.toggle("on", i <= at));
  const back = bg.querySelector(".rc-back"), next = bg.querySelector(".rc-next");
  if (at === 0 && document.activeElement === back) next.focus();
  back.style.visibility = at === 0 ? "hidden" : "";
  next.textContent = at === 0 ? "Start" : last ? "Done" : "Next";
  bg.querySelector(".rc-close:not(.rc-sound)").textContent = last ? "Close" : "Skip";
  bg.querySelector("[aria-live]").textContent = `${at + 1} of ${slides.length}: ${s.label}`;
  if (s.key === "title") setTimeout(_recapBurst, 350, s.key, 80);
  if (last) { _recapDraw(stage.querySelector("canvas"), _recap); setTimeout(_recapBurst, 250, s.key, 160); }
}

function _recapBurst(key, n) {
  const bg = document.getElementById("recap");
  if (bg && bg.dataset.slide === key) window.MMFx?.confetti(innerWidth / 2, innerHeight * 0.45, n);
}

function _recapKeys(e) {
  if (e.key === "Escape") { e.preventDefault(); closeYearRecap(); }
  else if (e.key === "ArrowRight") { e.preventDefault(); if (_recap.at < _recap.slides.length - 1) recapStep(1); }
  else if (e.key === "m" || e.key === "M") toggleRecapSound();
  else if (e.key === "ArrowLeft") { e.preventDefault(); recapStep(-1); }
}

/* Swipe or tap: left third goes back, the rest forward. The last slide only closes by its buttons. */
function _recapSwipe(stage) {
  let x0 = null, y0 = 0;
  stage.addEventListener("pointerdown", e => { x0 = e.isPrimary && !e.target.closest("button,canvas") ? e.clientX : null; y0 = e.clientY; });
  stage.addEventListener("pointercancel", () => { x0 = null; });
  stage.addEventListener("pointerup", e => {
    if (x0 === null) return;
    const dx = e.clientX - x0, dy = e.clientY - y0; x0 = null;
    let dir = 0;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) dir = dx < 0 ? 1 : -1;
    else if (Math.abs(dx) < 10 && Math.abs(dy) < 10) dir = e.clientX < innerWidth / 3 ? -1 : 1;
    if (dir > 0 && _recap.at === _recap.slides.length - 1) return;
    if (dir) recapStep(dir);
  });
}

/* ── Summary image (drawn on a canvas; no dues, no living costs) ── */

function _recapCardLines({ data: d }) {
  return [
    d.meals.total && [_recapNum(d.meals.total), "meals"],
    d.meals.streak.days > 1 && [_recapNum(d.meals.streak.days), "days in a row"],
    d.bazar.trips && [_recapNum(d.bazar.trips), d.bazar.trips === 1 ? "bazar day" : "bazar days"],
  ].filter(Boolean);
}

async function _recapDraw(cv, r) {
  if (!cv) return;
  try { await Promise.all([document.fonts.load("80px 'DM Serif Display'"), document.fonts.load("40px 'DM Sans'")]); } catch (_) { /* system fonts */ }
  const g = cv.getContext("2d"), W = 1080, P = 84, { data: d, win } = r;
  const serif = (px) => `${px}px 'DM Serif Display', serif`, sans = (px, w = 400) => `${w} ${px}px 'DM Sans', sans-serif`;
  const fit = (text, font, px, max) => { do { g.font = font(px); } while (g.measureText(text).width > max && (px -= 2) > 20); };
  g.fillStyle = "#14110c"; g.fillRect(0, 0, W, 1350);
  g.textBaseline = "alphabetic"; g.textAlign = "left";

  g.fillStyle = "#d4a853"; g.font = serif(300); g.fillText(String(win.year), P - 12, 310);
  g.fillStyle = "#f0ede8"; fit(r.name, serif, 72, W - P * 2); g.fillText(r.name, P, 420);
  g.fillStyle = "#a8a29a"; fit(r.mess, sans, 36, W - P * 2); g.fillText(r.mess, P, 474);

  // the year, one row per month
  const step = (W - P * 2) / 31, max = Math.max(...Object.values(d.meals.byDate), 1);
  for (let m = 0; m < 12; m++) for (let day = 1, n = new Date(d.year, m + 1, 0).getDate(); day <= n; day++) {
    const v = d.meals.byDate[`${d.year}-${String(m + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`] || 0;
    g.globalAlpha = v ? 0.35 + 0.65 * v / max : 1;
    g.fillStyle = v ? "#d4a853" : "#272219";
    g.fillRect(P + (day - 1) * step, 540 + m * step, step - 6, step - 6);
  }
  g.globalAlpha = 1;

  const lines = r.lines, col = (W - P * 2) / Math.max(lines.length, 1);
  lines.forEach(([n, label], i) => {
    g.fillStyle = "#f0ede8"; fit(n, serif, 92, col - 24); g.fillText(n, P + i * col, 1035);
    g.fillStyle = "#a8a29a"; g.font = sans(32); g.fillText(label, P + i * col, 1082);
  });
  if (d.title) { g.fillStyle = "#d4a853"; fit(d.title.name, serif, 84, W - P * 2); g.fillText(d.title.name, P, 1216); }
  g.fillStyle = "#a8a29a"; g.font = sans(28);
  g.fillText(win.final ? "MessManager" : "MessManager · year so far", P, 1280);
}

function _recapFile() {
  const cv = document.querySelector("#recap canvas");
  return new Promise((ok, no) => cv ? cv.toBlob(b => b ? ok(new File([b], `mess-recap-${_recap.win.year}.png`, { type: "image/png" })) : no(new Error("No image")), "image/png") : no(new Error("No image")));
}
function _recapCanShare() {
  try { return !!navigator.canShare && navigator.canShare({ files: [new File([""], "a.png", { type: "image/png" })] }); } catch (_) { return false; }
}
async function shareYearRecap() {
  try { await navigator.share({ files: [await _recapFile()], title: _recap.kind === "mess" ? `${_recap.name} ${_recap.win.year}` : `My ${_recap.win.year} at the mess` }); }
  catch (e) { if (e.name !== "AbortError") toast("Couldn't share the image. Try Save image instead.", "error"); }
}
async function saveYearRecap() {
  try {
    const file = await _recapFile(), a = document.createElement("a");
    a.href = URL.createObjectURL(file); a.download = file.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    toast("Image saved");
  } catch (_) { toast("Couldn't save the image", "error"); }
}
