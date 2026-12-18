# MessManager — Folder Structure

```
mess-manager/
│
├── index.html                    ← shell: strict CSP, landing, auth + demo screens, app shell
├── _headers / vercel.json        ← real security + cache headers for Netlify/Cloudflare / Vercel
├── STRUCTURE.md
├── assets/                       ← favicon, self-hosted fonts
├── vendor/supabase.min.js        ← vendored SDK, loaded only in live builds
├── tests/                        ← browser smoke test (smoke.html + smoke.js)
├── scripts/export-receipt-dataset.mjs ← exports opt-in receipt photos + labels as a fine-tuning dataset (Node)
├── docs/screenshots/             ← images used by the README
│
├── css/
│   ├── 01-variables.css          ← CSS tokens, dark/light theme, reset
│   ├── 02-landing.css            ← Landing page styles
│   ├── 03-auth.css               ← Login & create-mess screens
│   ├── 04-layout.css             ← App shell, sidebar, mobile nav, drawer
│   ├── 05-components.css         ← Cards, buttons, inputs, tables, badges, modals, toast
│   ├── 06-animations-responsive.css  ← Keyframes + all @media breakpoints
│   ├── 08-motion.css         ← Spinner, skeletons, splash, progress bar, entrance choreography
│   ├── 10-recap.css          ← Year recap card + full-screen story
│   └── 09-fx.css             ← Expressive layer: aurora, 3D tilt, ripples, cascades, modal/toast physics, landing parallax
│
└── js/
    │
    ├── core/                     ← Shared by both manager and member
    │   ├── env.js                ← liveLogin / liveSignup feature flags
    │   ├── loader.js             ← on-demand script loading + prefetch
    │   ├── motion.js             ← route progress bar, boot splash, skeletons, button loading, scroll reveal
    │   ├── fx.js                 ← count-up numbers, ripples, tilt/spotlight, confetti, theme-switch reveal, stagger indices
    │   ├── events.js             ← CSP-safe handler for inline on* attributes
    │   ├── router.js             ← hash router, guards, demo controls
    │   ├── boot.js               ← Router.start()
    │   ├── config.js             ← Supabase client, global state, constants (MONTHS, PALETTE)
    │   ├── member-keys.js        ← stores member records by member id; pages keep using names
    │   ├── helpers.js            ← Utils (fmtTk, round2, today…), theme, session, modal, toast
    │   ├── icons.js              ← ic(name): the app-wide inline-SVG icon set (no emoji)
    │   ├── bazar-scan.js         ← Scan receipt button + review modal (both roles; loaded with the shared group)
    │   ├── db.js                 ← All Supabase query functions (meals, bazar, rent, util, members…)
    │   ├── auth.js               ← Login, create mess (via mm-auth), logout, bootApp
    │   └── nav.js                ← Nav icons, sidebar build, mobile drawer, page routing
    │
    ├── demo/                     ← In-memory Supabase stand-in + seed data (loaded on demand)
    │   ├── mock-client.js
    │   └── seed.js
    │
    ├── manager/                  ← Only loaded/used when role === "manager"
    │   ├── mess-recap.js         ← Year recap of the whole mess (figures + slides; plays in member/recap.js)
    │   ├── dashboard.js          ← Dashboard: stats, today's meals, bazar leaders, rent status
    │   ├── profiles.js           ← Member profiles: cards, detail modal, stats helpers,
    │   │                            getMemberStats, getPrevMonthMealBalance, getUtilityBalance,
    │   │                            buildWhatIOweHTML (shared helper used by member too)
    │   ├── meals.js              ← Meal entry: per-member day/night inputs, save, load by date
    │   ├── bazar.js              ← Bazar entry: per-member amounts, save, load by date
    │   ├── utility.js            ← Utility bills: elec/wifi/gas (prepaid), khala/other (postpaid),
    │   │                            payment tracking per member
    │   ├── log.js                ← Room rent entry + Monthly settlement log (prepaid/postpaid split)
    │   ├── announcements.js      ← Messages: post, pin, expire and delete notices (broadcasts)
    │   ├── notifications.js      ← View/approve/reject member requests (meal, bazar, bill payment)
    │   ├── payment-requests.js   ← Confirm/reject members' Give Payment requests (listed on the Collect page)
    │   ├── collect.js            ← Collect page: table, month load, collect-payment save
    │   ├── collect-reverse.js    ← Reverse a receipt; find/remove duplicate receipts
    │   ├── collect-returns.js    ← Return Amount table (change/credit given back) + change receipts
    │   ├── collect-credit.js     ← Credit receipt modal/copy/print
    │   └── members.js            ← Add/edit/delete members, transfer role, settings page
    │   └── advance.js            ← House advance: replace a member, move house, undo
    │
    └── member/                   ← Only loaded/used when role === "member"
        ├── dashboard.js          ← My Dashboard: settlement stats, today's meals, What I Owe
        │                            My Profile: stats, history, mess share, recent months
        ├── recap-data.js         ← Year recap figures (pure, unit-tested): recapYearFor, buildYearRecap
        ├── recap-sound.js        ← Year recap music, generated with Web Audio (no audio files)
        ├── recap.js              ← Year recap story: dashboard card, full-screen slides, share image
        ├── pages.js              ← My Meals (request), My Bazar (request), My Payments,
        │                            Mess Overview, submit helpers (submitMealRequest etc.)
        ├── give-payment.js       ← Give Payment page + receipt builders/modal (also used by the manager)
        ├── collect-receipt.js    ← Collect-style receipt modal/copy/print (shared; used by Collect + Give Payment)
        └── receipts.js           ← My Receipts page + receipt link page (#/app/receipt/<id>, both roles)
```

## Script load order in index.html

> Updated: core scripts are now `defer`red and page modules are loaded on demand per role by `js/core/loader.js` (`SCRIPT_GROUPS`). The list below shows the logical dependency order.

```html
<!-- Core (always loaded) -->
<script src="js/core/config.js"></script>    ← declares: sb, currentUser, MONTHS
<script src="js/core/helpers.js"></script>   ← declares: fmtTk, toast, sanitize, toggleTheme
<script src="js/core/db.js"></script>        ← declares: dbGetAll, dbSaveMember, etc.
<script src="js/core/auth.js"></script>      ← declares: doLogin, bootApp, doLogout
<script src="js/core/nav.js"></script>       ← declares: buildNav, navigate, renderPage

<!-- Manager pages -->
<script src="js/manager/dashboard.js"></script>
<script src="js/manager/profiles.js"></script>      ← also declares buildWhatIOweHTML (used by member)
<script src="js/manager/meals.js"></script>
<script src="js/manager/bazar.js"></script>
<script src="js/manager/utility.js"></script>
<script src="js/manager/log.js"></script>
<script src="js/manager/announcements.js"></script>
<script src="js/manager/notifications.js"></script>
<script src="js/manager/members.js"></script>       ← also declares renderSettings

<!-- Member pages -->
<script src="js/member/dashboard.js"></script>      ← renderMyDashboard, renderMyProfile
<script src="js/member/pages.js"></script>          ← renderMyMeals, renderMyBazar, renderMyPayments
```

## Who renders what

| Page key        | Function              | File                        |
|-----------------|-----------------------|-----------------------------|
| `dashboard`     | renderDashboard       | manager/dashboard.js        |
| `profiles`      | renderProfiles        | manager/profiles.js         |
| `meals`         | renderMeals           | manager/meals.js            |
| `bazar`         | renderBazar           | manager/bazar.js            |
| `utility`       | renderUtility         | manager/utility.js          |
| `rent` / `log`  | renderRent/renderLog  | manager/log.js              |
| `notifications` | renderNotifications   | manager/notifications.js    |
| `members`       | renderMembers         | manager/members.js          |
| `transfer`      | renderTransferRole    | manager/members.js          |
| `settings`      | renderSettings        | manager/members.js          |
| `my-dashboard`  | renderMyDashboard     | member/dashboard.js         |
| `my-profile`    | renderMyProfile       | member/dashboard.js         |
| `my-meals`      | renderMyMeals         | member/pages.js             |
| `my-bazar`      | renderMyBazar         | member/pages.js             |
| `my-payments`   | renderMyPayments      | member/pages.js             |
| `give-payment`  | renderGivePayment     | member/give-payment.js      |
| `mess-overview` | renderMessOverview    | member/pages.js             |
