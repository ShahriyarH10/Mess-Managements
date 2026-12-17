# Year recap implementation plan

**Goal:** full-screen yearly recap for members, complete in the demo too.
**Spec:** docs/superpowers/specs/2026-12-17-year-recap-design.md
**Architecture:** pure figures in `js/member/recap-data.js`, story UI in `js/member/recap.js` + `css/10-recap.css`, opened from `renderMyDashboard` with the rows it already loaded. Demo seed grows to a full year.

## Global constraints
Strict CSP (no inline script, no blob images), no dependencies, `data-on-*` handlers registered in `events.js`, names escaped, live state in localStorage and demo state in sessionStorage.

## Tasks
- [x] **1. Figures.** `recapYearFor(date) -> {year, final} | null`; `buildYearRecap({member, allMeals, allBazar, allRent, allUtil, year, now, net}) -> recap | null`. Test: `tests/unit/recap.test.mjs`.
- [x] **2. Demo year.** `js/demo/seed.js` covers January on; older months fully settled so current dues do not move. Test: `tests/unit/demo-seed.test.mjs`.
- [x] **3. Story UI.** `mountYearRecap(el, data)`, `openYearRecap()`, `closeYearRecap()`, `recapStep(delta)`, `recapGo(page)`, `shareYearRecap()`, `saveYearRecap()`. Register in `loader.js`, `events.js`, `index.html`.
- [x] **4. Verify.** Unit tests, handler check, smoke test additions, browser check in both themes, phone width and reduced motion. Update STRUCTURE.md and README.md.

## Review focus
1. Member with no 2026 data: no popup and no card.
2. Joined or left mid-year: other months excluded from costs and comparisons.
3. Future-dated meal rows: ignored.
4. The unfinished month: never named cheapest or priciest.
5. Names with `&`, `'` or `<`: shown correctly, never as markup.
