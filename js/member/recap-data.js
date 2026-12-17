/* ═══════════════════════════════════════════════
   MEMBER — Year recap, the figures (no DOM; tests/unit/recap.test.mjs)

   Costs are by calendar month: January's meals at January's meal rate plus
   January's rent and bills. (The dashboard's settlement instead pairs last
   month's meals with this month's rent, so a single month differs; nothing here
   is a bill.) Uses the shared settlement helpers for every rate and share.
   ═══════════════════════════════════════════════ */

/* December shows the year so far, January the finished year; closed otherwise. */
function recapYearFor(d) {
  if (d.getMonth() === 11) return { year: d.getFullYear(), final: false };
  if (d.getMonth() === 0)  return { year: d.getFullYear() - 1, final: true };
  return null;
}

const _recapYmd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const _recapDayNo = (ymd) => Math.round(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / 86400000);

/* Longest run of consecutive days in a sorted list of dates. */
function _recapStreak(dates) {
  let best = { days: 0, from: null, to: null }, from = null, prev = null;
  dates.forEach(d => {
    if (prev === null || _recapDayNo(d) !== _recapDayNo(prev) + 1) from = d;
    const len = _recapDayNo(d) - _recapDayNo(from) + 1;
    if (len > best.days) best = { days: len, from, to: d };
    prev = d;
  });
  return best;
}

/* rows: [{ date, value }], one per recorded day. Average per weekday (0 = Sunday);
   null under four weeks of records, when a weekday pattern would be chance. */
function _recapWeek(rows) {
  if (rows.length < 28) return null;
  const sum = Array(7).fill(0), n = Array(7).fill(0);
  rows.forEach(r => { const d = (_recapDayNo(r.date) + 4) % 7; sum[d] += r.value; n[d]++; });   // 1 Jan 1970 was a Thursday
  if (n.some(x => !x)) return null;
  const avg = sum.map((s, i) => round2(s / n[i]));
  const most = avg.indexOf(Math.max(...avg)), least = avg.indexOf(Math.min(...avg));
  return avg[most] > avg[least] ? { avg, most, least } : null;
}

/* Next year's budget from the last three full months (needs all three). */
function _recapAhead(months) {
  const whole = months.filter(m => m.whole && m.total > 0);
  if (whole.length < 3) return null;
  const mean = (a) => a.reduce((s, m) => s + m.total, 0) / a.length;
  const base = whole.slice(-3), monthly = round2(mean(base));
  return {
    monthly, yearly: round2(monthly * 12), from: base[0].key, to: base[2].key,
    change: whole.length >= 6 ? Math.round((monthly / mean(whole.slice(0, 3)) - 1) * 100) : null,
  };
}

/* net: what the member owes right now (dashboard's netWithPrevDue; negative = gets money back).
   Returns null when the member has nothing recorded in that year. */
function buildYearRecap({ member, allMeals, allBazar, allRent, allUtil, year, now, net = 0 }) {
  const todayStr = _recapYmd(now), y = String(year);
  const inYear = (r) => { const d = String(r.date || ""); return d.startsWith(y + "-") && d <= todayStr; };
  const mealRows = (allMeals || []).filter(inYear), bazarRows = (allBazar || []).filter(inYear);

  /* ── meals ── */
  const byDate = {};
  let total = 0, day = 0, night = 0;
  mealRows.forEach(r => {
    const n = mealMemberTotal(r.meals || {}, member.name);
    if (!(n > 0)) return;
    const p = mealPartsFromObj(r.meals || {}, member.name);
    byDate[r.date] = round2((byDate[r.date] || 0) + n);
    total += n; day += p.day; night += p.night;
  });
  const dates = Object.keys(byDate).sort();
  const streak = _recapStreak(dates);
  const meals = { total: round2(total), day: round2(day), night: round2(night), hasSplit: day + night > 0, days: dates.length, streak, byDate };

  /* ── bazar + costs, month by month while the member lived here ── */
  const rentBy = {}, utilBy = {};
  (allRent || []).forEach(r => { if (r) rentBy[r.month_key] = r; });
  (allUtil || []).forEach(u => { if (u) utilBy[u.month_key] = u; });
  const curKey = todayStr.slice(0, 7);
  const months = [];
  let messBazar = 0, heads = 0;
  for (let m = 0; m < 12; m++) {
    const key = monthKey(year, m);
    if (key > curKey || !memberActiveInMonth(member, key)) continue;
    const t = calcSettlementTotals(mealRows, bazarRows, key);
    const mealCost = round2((t.memberMeals[member.name] || 0) * t.mealRate);
    const rent = round2(Number(rentEntryFor(rentBy[key]?.entries, member)?.rent || 0));
    const util = round2(utilTotalFromBills(utilBy[key]?.bills || {}) / shareCount(key));
    messBazar += t.totalBazar;
    if (t.totalBazar > 0) heads += shareCount(key) * t.totalBazar;   // weighted by spending
    // only whole months can be called cheapest / priciest
    const whole = key < curKey && !(String(member.joined || "") > key + "-01") && !(member.left_at && String(member.left_at).slice(0, 7) === key);
    months.push({ key, meals: mealCost, rent, util, total: round2(mealCost + rent + util), whole });
  }
  const sum = (k) => round2(months.reduce((s, x) => s + x[k], 0));
  const cost = { meals: sum("meals"), rent: sum("rent"), util: sum("util"), total: sum("total"), months, cheapest: null, priciest: null };
  const ranked = months.filter(x => x.whole && x.total > 0).sort((a, b) => a.total - b.total);
  if (ranked.length > 1 && ranked[0].total < ranked[ranked.length - 1].total) {
    cost.cheapest = ranked[0]; cost.priciest = ranked[ranked.length - 1];
  }
  cost.perMeal = meals.total > 0 ? round2(cost.meals / meals.total) : 0;

  const mine = bazarRows.map(r => ({ date: r.date, amount: Number((r.bazar || {})[member.name] || 0) })).filter(b => b.amount > 0);
  const bazarTotal = round2(mine.reduce((s, b) => s + b.amount, 0));
  const bazar = {
    total: bazarTotal, trips: mine.length,
    biggest: mine.reduce((top, b) => (!top || b.amount > top.amount ? b : top), null),
    share: messBazar > 0 ? Math.round((bazarTotal / messBazar) * 100) : 0,
  };

  if (!meals.total && !bazar.total && !cost.total) return null;

  const here = (m, date) => !(String(m.joined || "") > date) && !(m.left_at && String(m.left_at).slice(0, 10) < date);
  const logged = mealRows.filter(r => mealRowTotal(r.meals) > 0 && here(member, r.date)).sort((a, b) => (a.date < b.date ? -1 : 1));
  const loggedDays = logged.length;

  /* ── rhythm: weekdays, time away, and pace against the mess average ── */
  let away = 0, run = 0, others = 0, seats = 0;
  logged.forEach(r => {
    run = byDate[r.date] ? 0 : run + 1;
    away = Math.max(away, run);
    others += mealRowTotal(r.meals);
    seats += members.concat(formerMembers || []).filter(m => here(m, r.date)).length;
  });
  const messPace = seats ? others / seats : 0, myPace = loggedDays ? total / loggedDays : 0;
  const rhythm = {
    week: _recapWeek(logged.map(r => ({ date: r.date, value: byDate[r.date] || 0 }))),
    away, vsMess: loggedDays >= 28 && messPace ? Math.round((myPace / messPace - 1) * 100) : null,
  };
  const avgHeads = messBazar > 0 ? heads / messBazar : 1;
  return {
    year, meals, bazar, cost, rhythm, ahead: _recapAhead(months),
    mealBalance: round2(bazar.total - cost.meals),
    title: _recapTitle(meals, bazar, loggedDays, avgHeads),
    steps: _recapSteps({ member, net, allBazar, todayStr }),
  };
}

/* A title the numbers back up. First match wins; a week of meals is the minimum. */
function _recapTitle(meals, bazar, loggedDays, avgHeads) {
  if (meals.days < 7) return null;
  const split = meals.day + meals.night, nightPct = split ? Math.round((meals.night / split) * 100) : 50;
  const present = loggedDays ? Math.round((meals.days / loggedDays) * 100) : 0;
  if (bazar.trips >= 3 && bazar.share >= (125 / avgHeads)) return { name: "Bazar Boss", icon: "cart", why: `You paid for ${bazar.share}% of the mess's bazar, more than an even share.` };
  if (nightPct >= 60)           return { name: "Night Owl", icon: "moon", why: `${nightPct}% of your meals were at night.` };
  if (nightPct <= 40)           return { name: "Daylight Diner", icon: "sun", why: `${100 - nightPct}% of your meals were in the daytime.` };
  if (meals.streak.days >= 30)  return { name: "Streak Keeper", icon: "flame", why: `You ate at the mess ${meals.streak.days} days in a row.` };
  if (present >= 80)            return { name: "Table Regular", icon: "meal", why: `You were at the table on ${present}% of days.` };
  if (present <= 50)            return { name: "Free Spirit", icon: "compass", why: `You ate at the mess on ${present}% of days, and somewhere else on the rest.` };
  return { name: "Steady Plate", icon: "home", why: `${meals.days} days at the mess table, day and night in balance.` };
}

/* Up to three things the member can do now, most useful first. */
function _recapSteps({ member, net, allBazar, todayStr }) {
  const steps = [];
  if (net > 0.01) steps.push({ page: "give-payment", icon: "cash", text: `You have ${fmtTk(round2(net))} due.`, cta: "Pay now" });
  else if (net < -0.01) steps.push({ page: "my-month-log", icon: "cash", text: `The mess owes you ${fmtTk(round2(-net))}.`, cta: "See the log" });

  // only nudge about bazar in a mess that keeps bazar records
  const past = (allBazar || []).filter(r => r.date && r.date <= todayStr);
  if (past.length) {
    const last = past.filter(r => Number((r.bazar || {})[member.name] || 0) > 0).map(r => r.date).sort().pop();
    const since = last ? _recapDayNo(todayStr) - _recapDayNo(last) : null;
    if (since === null) steps.push({ page: "my-bazar", icon: "cart", text: "You haven't logged any bazar yet.", cta: "Add bazar" });
    else if (since >= 21) steps.push({ page: "my-bazar", icon: "cart", text: `Your last bazar was ${Math.floor(since / 7)} weeks ago.`, cta: "Add bazar" });
  }
  steps.push({ page: "my-meals", icon: "meal", text: "Check that your meal days are right.", cta: "Review meals" });
  steps.push({ page: "my-receipts", icon: "receipt", text: "Keep copies of this year's receipts.", cta: "Open receipts" });
  return steps.slice(0, 3);
}
