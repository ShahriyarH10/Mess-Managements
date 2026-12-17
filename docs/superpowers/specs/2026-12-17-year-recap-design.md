# 2026 year recap: design

**Why:** give members a moment they enjoy and show around, and make MessManager look polished to housemates and to demo visitors.

## What it is
A full-screen story that opens over the member dashboard after login. Tap, swipe or arrow keys move; Skip/Esc closes.

1. Intro: animated "2026", member and mess name
2. Meals: total, day/night split, longest streak, year heatmap
3. Bazar: total, trips, biggest day, share of the mess
4. Money: year's cost split (meals, rent, utilities), cheapest and priciest month
5. Title earned from the data (e.g. Bazar Boss, Night Owl)
6. Next steps: up to three, each a button to the page that does it
7. Finale: confetti, summary image to save or share

## Rules
- "2026 so far" until 31 December; final from 1 January 2027.
- Opens by itself once per member per device, once more when final. A dashboard card reopens it through January.
- Own figures plus mess totals. No ranking of other members.
- The shared image leaves out dues.
- Only months the member lived there count. Very little data: short version.
- Dark and light themes, reduced motion, keyboard and screen reader use.
- Managers can open their personal recap from member view; it never opens by itself for them.
- Managers and sub-managers get a recap of the whole mess on their dashboard (added 18 December): meals served, meal rate, running costs, a mess title and manager tasks. Same opening rules as members. No member is named or ranked; the shared image shows no money. Sub-managers are never sent to pages they cannot open.
- Demo: the seed covers the full year so the recap is complete. This changes demo sample numbers.

## Constraints
No database change. Strict CSP, no new dependencies, real and sandbox sessions stay separate, names escaped.

## Approaches
- **Overlay on the dashboard, figures computed in the browser (picked):** reuses data the app already loads and the existing settlement maths.
- Separate page/route: linkable, but loses the after-login moment and puts the app frame around the story.
- Server-side yearly summary: less download, but needs a migration and would duplicate the settlement maths.

## Left to the builder
Title thresholds, visual styling, file layout, tests.

## Added 18 December
- Music generated in the browser (no files): starts on the first tap inside the recap, mute button and M key, choice remembered, stops on close, pauses in a hidden tab.
- Two more slides each: weekday rhythm, and next year's budget from the last three full months.
- One large plate travels behind the slides; slides move in the direction of travel.
