/* ═══════════════════════════════════════════════
   MANAGER — Year recap of the whole mess, for the manager and sub-managers.
   Figures first (no DOM; tests/unit/mess-recap.test.mjs), then the slides.
   The player itself (card, navigation, sharing) is js/member/recap.js.
   Shows mess totals only: no member is named or ranked.
   ═══════════════════════════════════════════════ */

/* dues: { count, total } owed right now · pending: member requests waiting ·
   fullManager: false for sub-managers, who can't open Month Close.
   Returns null when nothing was recorded that year. */
function buildMessRecap({ allMeals, allBazar, allRent, allUtil, year, now, dues = { count: 0, total: 0 }, pending = 0, fullManager = true }) {
  const todayStr = _recapYmd(now), y = String(year), curKey = todayStr.slice(0, 7);
  const inYear = (r) => { const d = String(r.date || ""); return d.startsWith(y + "-") && d <= todayStr; };
  const mealRows = (allMeals || []).filter(inYear), bazarRows = (allBazar || []).filter(inYear);
  const everyone = members.concat(formerMembers || []);

  /* ── meals ── */
  const byDate = {};
  let total = 0, plates = 0, seats = 0;
  mealRows.forEach(r => {
    const n = mealRowTotal(r.meals);
    if (!(n > 0)) return;
    byDate[r.date] = round2((byDate[r.date] || 0) + n);
    total += n;
    everyone.forEach(m => {
      if (String(m.joined || "") > r.date || (m.left_at && String(m.left_at).slice(0, 10) < r.date)) return;
      seats++;
      if (mealMemberTotal(r.meals, m.name) > 0) plates++;
    });
  });
  const dates = Object.keys(byDate).sort();
  const busiest = dates.reduce((top, d) => (!top || byDate[d] > top.meals ? { date: d, meals: byDate[d] } : top), null);
  const meals = {
    total: round2(total), days: dates.length, byDate, busiest, streak: _recapStreak(dates),
    perDay: dates.length ? round2(total / dates.length) : 0,
    present: seats ? Math.round((plates / seats) * 100) : 0,
  };

  /* ── month by month: what the mess spent, and its meal rate ── */
  const rentBy = {}, utilBy = {};
  (allRent || []).forEach(r => { if (r) rentBy[r.month_key] = r; });
  (allUtil || []).forEach(u => { if (u) utilBy[u.month_key] = u; });
  const months = [];
  for (let m = 0; m < 12; m++) {
    const key = monthKey(year, m);
    if (key > curKey) break;
    const t = calcSettlementTotals(mealRows, bazarRows, key);
    const rent = round2((rentBy[key]?.entries || []).reduce((s, e) => s + Number(e?.rent || 0), 0));
    const util = round2(utilTotalFromBills(utilBy[key]?.bills || {}));
    const sum = round2(t.totalBazar + rent + util);
    if (!sum && !t.totalMeals) continue;                 // before the mess kept records
    months.push({ key, meals: t.totalBazar, rent, util, total: sum, rate: t.mealRate, whole: key < curKey });
  }
  if (!months.length) return null;
  const add = (k) => round2(months.reduce((s, x) => s + x[k], 0));
  const pick = (k) => {
    const list = months.filter(x => x.whole && x[k] > 0).sort((a, b) => a[k] - b[k]);
    return list.length > 1 && list[0][k] < list[list.length - 1][k] ? { low: list[0], high: list[list.length - 1] } : { low: null, high: null };
  };
  const cost = { meals: add("meals"), rent: add("rent"), util: add("util"), total: add("total"), months, ...pick("total") };
  const bazarDays = new Set(bazarRows.filter(r => Object.values(r.bazar || {}).some(v => Number(v) > 0)).map(r => r.date)).size;
  const bazar = { total: cost.meals, trips: bazarDays, rate: total > 0 ? round2(cost.meals / total) : 0, ...pick("rate") };

  const lived = everyone.filter(m => months.some(x => memberActiveInMonth(m, x.key)));
  const people = {
    count: lived.length,
    joined: lived.filter(m => String(m.joined || "").startsWith(y)).length,
    left: lived.filter(m => String(m.left_at || "").startsWith(y)).length,
  };

  /* ── rhythm and next year ── */
  let day = 0, night = 0;
  mealRows.forEach(r => Object.entries(r.meals || {}).forEach(([k, v]) => {
    if (k.endsWith("_day")) day += Number(v) || 0; else if (k.endsWith("_night")) night += Number(v) || 0;
  }));
  const rhythm = {
    week: _recapWeek(dates.map(d => ({ date: d, value: byDate[d] }))),
    dayPct: day + night > 0 ? Math.round((day / (day + night)) * 100) : null,
  };
  const ahead = _recapAhead(months);
  if (ahead) {
    // compared per member: a mess that grew isn't a mess that got expensive
    const whole = months.filter(m => m.whole && m.total > 0);
    const each = (list) => list.reduce((s, m) => s + m.total / shareCount(m.key), 0) / list.length;
    ahead.perMember = round2(each(whole.slice(-3)));
    if (whole.length >= 6) ahead.change = Math.round((each(whole.slice(-3)) / each(whole.slice(0, 3)) - 1) * 100);
  }
  const bills = UTIL_ALL_KEYS.map(k => {
    const list = months.map(m => ({ key: m.key, amount: Number(utilBy[m.key]?.bills?.[k] || 0) }));
    return { kind: k, total: round2(list.reduce((s, x) => s + x.amount, 0)), peak: list.reduce((a, b) => (b.amount > a.amount ? b : a)) };
  }).sort((a, b) => b.total - a.total);
  const topBill = bills[0] && bills[0].total > 0 ? bills[0] : null;

  return { year, meals, bazar, cost, people, rhythm, ahead, topBill, title: _messTitle(meals, months), steps: _messSteps({ dues, pending, fullManager, allUtil, curKey }) };
}

/* What the mess is known for this year. First match wins. */
function _messTitle(meals, months) {
  if (meals.days < 14) return null;
  const rates = months.filter(m => m.whole && m.rate > 0).map(m => m.rate);
  if (rates.length >= 6) {
    const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
    const before = avg(rates.slice(0, 3)), after = avg(rates.slice(-3));
    if (after <= before * 0.9) return { name: "Smart Kitchen", icon: "chart", why: `The meal rate fell from ${_recapTaka(before)} in the first months to ${_recapTaka(after)} in the latest ones.` };
  }
  if (meals.present >= 85)      return { name: "Full House", icon: "users", why: `On a normal day, ${meals.present}% of members ate at home.` };
  if (meals.streak.days >= 60)  return { name: "Open Kitchen", icon: "flame", why: `The kitchen served ${meals.streak.days} days without a break.` };
  return { name: "Home Base", icon: "home", why: `${meals.days} days of shared meals under one roof.` };
}
const _recapTaka = (n) => fmtTk(Math.round(n));

function _messSteps({ dues, pending, fullManager, allUtil, curKey }) {
  const steps = [];
  if (pending > 0) steps.push({ page: "notifications", icon: "bell", text: pending === 1 ? "1 member request is waiting." : `${pending} member requests are waiting.`, cta: "Review" });
  if (dues.count > 0) steps.push({ page: "collect", icon: "cash", text: `${dues.count === 1 ? "1 member has" : `${dues.count} members have`} ${fmtTk(round2(dues.total))} due.`, cta: "Collect" });
  // last month is still being settled this month, so only older ones count as left open
  const lastKey = previousMonthFromKey(curKey).key;
  const open = (allUtil || []).filter(u => u && u.month_key < lastKey && !u.bills?.locked).length;
  if (fullManager && open) steps.push({ page: "month-lock", icon: "lock", text: open === 1 ? "1 older month is still open." : `${open} older months are still open.`, cta: "Close months" });
  steps.push({ page: "rate-chart", icon: "chart", text: "See what moved the meal rate this year.", cta: "Analytics" });
  steps.push({ page: "log", icon: "receipt", text: "Check this month's settlement.", cta: "Open log" });
  return steps.slice(0, 3);
}

/* ── Slides ── */
const MESS_BILLS = { elec: "electricity", gas: "gas", wifi: "WiFi", khala: "khala", other: "other bills" };

/* Called by renderDashboard. Loads the year's rent and bills only while the recap is on. */
async function mountMessRecap(el, { allMeals, allBazar }) {
  const now = new Date(), win = recapYearFor(now);
  if (!win) return;
  try {
    const [allRent, allUtil, pending] = await Promise.all([dbGetAll("rent"), dbGetAll("utility_payments"), getPendingCount()]);
    if (!el.isConnected) return;
    const { month, year } = thisMonth(), key = monthKey(year, month);
    const find = (list, k) => list.find(r => r.month_key === k) || null;
    const dues = { count: 0, total: 0 };
    settlementRoster(key).forEach(m => {
      const own = calcMemberSettlement(m, allMeals, allBazar, find(allRent, key), find(allUtil, key), find(allUtil, previousMonthFromKey(key).key), key).netPayable;
      const net = round2(own + calcPrevDueForMember(m, allMeals, allBazar, allRent, allUtil, key));
      if (net > 0.01) { dues.count++; dues.total += net; }
    });
    const data = buildMessRecap({ allMeals, allBazar, allRent, allUtil, year: win.year, now, dues, pending, fullManager: currentUser.role === "manager" });
    if (!data) return;

    const r = { kind: "mess", data, win, name: _plainName(currentMess?.name) || "Our mess", mess: _plainName(currentMess?.location), user: _plainName(currentUser.name) };
    r.lines = [
      data.meals.total && [_recapNum(data.meals.total), "meals served"],
      [_recapNum(data.people.count), data.people.count === 1 ? "member" : "members"],
      data.bazar.trips && [_recapNum(data.bazar.trips), "bazar days"],
    ].filter(Boolean);
    r.slides = _messSlides(r);
    showRecapOn(el, r, {
      page: "dashboard", auto: true,
      heading: win.final ? `The mess in ${win.year}` : `The mess in ${win.year} so far`,
      summary: [data.meals.total && _recapPlural(data.meals.total, "meal served", "meals served"), _recapPlural(data.people.count, "member", "members"), data.title && data.title.name],
    });
  } catch (e) { console.warn("[recap]", e); }   // a missing recap must never break the dashboard
}

function _messSlides(r) {
  const { data: d, win } = r, first = escapeHtml(r.user.split(/\s+/)[0] || r.user), mess = escapeHtml(r.name);
  const slides = [], add = (key, label, html) => slides.push({ key, label, html });
  const soFar = win.final ? "" : " so far";

  add("intro", `${win.year} mess recap`, _recapIntro(r,
    `${first}, here is what ${mess} did this year${win.final ? "." : ", so far."}`,
    d.meals.total ? "Every lit square behind these words is a day the kitchen served." : "Here is what the mess book says."));

  if (d.meals.total) add("meals", "Meals served", `
      <div class="rc-big" data-countup>${_recapNum(d.meals.total)}</div>
      <h2 class="rc-h rc-up">meals served to ${_recapPlural(d.people.count, "member", "members")}</h2>
      ${_recapLedger(r, true)}
      <div class="rc-facts rc-up">
        ${_recapFact(_recapNum(Math.round(d.meals.perDay)), "meals on an average day")}
        ${_recapFact(_recapNum(d.meals.busiest.meals), `busiest day, ${_recapDate(d.meals.busiest.date)}`)}
        ${d.people.joined || d.people.left ? _recapFact([d.people.joined && `${d.people.joined} in`, d.people.left && `${d.people.left} out`].filter(Boolean).join(", "), "moved this year") : ""}
      </div>`);

  if (d.rhythm.week) add("rhythm", "The mess's week", `
      ${_recapWeekSlide(d.rhythm.week, w => `${w}s are the busiest`)}
      <div class="rc-facts rc-up">
        ${_recapFact(String(d.rhythm.week.avg[d.rhythm.week.most]), `meals on an average ${RECAP_DAYS[d.rhythm.week.most]}`)}
        ${_recapFact(String(d.rhythm.week.avg[d.rhythm.week.least]), `on a ${RECAP_DAYS[d.rhythm.week.least]}, the quietest day`)}
        ${d.rhythm.dayPct !== null ? _recapFact(`${d.rhythm.dayPct}% day`, `${100 - d.rhythm.dayPct}% night`) : ""}
      </div>
      <p class="rc-p rc-up">Plan the big bazar for the day before ${RECAP_DAYS[d.rhythm.week.most]}.</p>`);

  if (d.bazar.total && d.bazar.rate) add("bazar", "Meal rate", `
      <div class="rc-big" data-countup>${fmtTk(d.bazar.rate)}</div>
      <h2 class="rc-h rc-up">a meal, on average</h2>
      ${_recapMonthBars(d.cost.months, m => m.rate, d.bazar.low, d.bazar.high)}
      ${d.bazar.low ? `<p class="rc-p rc-up">${_recapMonth(d.bazar.low.key)} had the lowest rate at ${fmtTk(d.bazar.low.rate)}, ${_recapMonth(d.bazar.high.key)} the highest at ${fmtTk(d.bazar.high.rate)}.</p>` : ""}
      <div class="rc-facts rc-up">
        ${_recapFact(_recapTk(d.bazar.total), "spent on bazar")}
        ${_recapFact(_recapPlural(d.bazar.trips, "day", "days"), "with a bazar")}
      </div>`);

  if (d.cost.total) add("money", "Running costs", `
      <div class="rc-big" data-countup>${_recapTk(d.cost.total)}</div>
      <h2 class="rc-h rc-up">to run the mess${soFar}</h2>
      ${_recapParts([["Bazar", d.cost.meals, "--c-bazar"], ["Rent", d.cost.rent, "--c-rent"], ["Utilities", d.cost.util, "--c-util"]], d.cost.total)}
      ${_recapMonthBars(d.cost.months, m => m.total, d.cost.low, d.cost.high)}
      ${d.cost.low ? `<p class="rc-p rc-up">${_recapMonth(d.cost.low.key)} was the cheapest full month at ${_recapTk(d.cost.low.total)}. ${_recapMonth(d.cost.high.key)} was the priciest at ${_recapTk(d.cost.high.total)}.</p>` : ""}`);

  if (d.ahead) add("ahead", "Next year", `
      <div class="rc-big" data-countup>${_recapTk(d.ahead.monthly)}</div>
      <h2 class="rc-h rc-up">a month is what to plan for in ${d.year + 1}</h2>
      <p class="rc-p rc-up">${_recapAheadNote(d.ahead, true)}</p>
      <div class="rc-facts rc-up">
        ${_recapFact(_recapTk(d.ahead.perMember), "per member, per month")}
        ${_recapFact(_recapTk(d.ahead.yearly), "for the whole year")}
        ${d.topBill ? _recapFact(_recapTk(d.topBill.total), `on ${MESS_BILLS[d.topBill.kind] || "bills"}, the biggest bill; highest in ${_recapMonth(d.topBill.peak.key)}`) : ""}
      </div>`);

  if (d.title) add("title", "The mess title", _recapTitleSlide(d.title, `The mess's ${win.year} title`));
  add("steps", "What to do next", _recapStepsSlide(r));
  add("finale", "Share the mess's year", _recapFinale(r, "The image shows no money and names no member."));
  return slides;
}
