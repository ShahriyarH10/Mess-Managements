# MessManager v6 🏠

A production-ready mess management web app for shared housing (mess/hostel) in Bangladesh. Handles meals, bazar, rent, utility bills, member settlements, and monthly accounting — all from a single-page web app backed by Supabase.

---

## 🖼️ Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/01-landing.png" alt="Landing page with a single 'Try the live demo' call to action"/><br/><sub><b>Landing</b> — one call to action: the live demo</sub></td>
    <td width="50%"><img src="docs/screenshots/02-dashboard.png" alt="Manager dashboard: totals, meal rate, rent and utility collection, meal heat-map"/><br/><sub><b>Manager dashboard</b> — meal rate, bazar, rent &amp; utility collection, activity heat-map</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/03-meal-entry.png" alt="Daily meal entry grid"/><br/><sub><b>Meal entry</b> — day/night meals per member, on/off absences</sub></td>
    <td><img src="docs/screenshots/04-collect-payment.png" alt="Collect payment page with automatic allocation"/><br/><sub><b>Collect payment</b> — cash is split automatically: previous due → rent → utility → meal</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/05-monthly-settlement.png" alt="Monthly settlement report with per-member breakdown"/><br/><sub><b>Monthly settlement</b> — prepaid vs. postpaid, credits, carried-forward dues</sub></td>
    <td><img src="docs/screenshots/06-meal-rate-chart.png" alt="Meal rate chart"/><br/><sub><b>Meal-rate chart</b> — trend across months</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/07-member-mobile.png" width="260" alt="Member dashboard on a phone"/><br/><sub><b>Member view (mobile)</b> — what I owe, announcements, bottom navigation</sub></td>
    <td><img src="docs/screenshots/08-light-mode.png" alt="Dashboard in light mode"/><br/><sub><b>Light mode</b> — themes via CSS variables</sub></td>
  </tr>
</table>

> Screenshots are taken from the built-in sandbox demo (fictional data).

---

## 🎯 One site, two separate worlds

| | **Real app** (Supabase) | **Sandbox demo** (in-memory) |
|---|---|---|
| Sign in | `#/login` | `#/demo/login` — or one click: `#/demo` |
| Create a mess | `#/create` — a real mess | `#/demo/create` — a sandbox mess |
| The app | `#/app/<page>` | `#/demo/app/<page>` |
| Database | yes | **never** |
| Session | `localStorage`, 30 days | `sessionStorage`, until the tab closes |
| Landing | `#/` | `#/demo` → straight into the sample mess |

The two worlds share the page code but nothing else: separate URL namespaces, separate sessions, separate backend clients. A sandbox session can't open `#/app/…`, a real session can't open `#/demo/app/…`, and signing out of one leaves the other untouched.

The sandbox is an in-memory, PostgREST-style client (`js/demo/`) seeded with a fictional Dhaka mess (a full year of meals, bazar, rent and bills, plus announcements, requests, audit log). It behaves like the real app end to end: create a sandbox mess → you're its manager → add members (PBKDF2-hashed passwords) → **Switch to Member view** (or sign out and sign in as them at `#/demo/login`; the sample accounts are `demo_manager` / `demo_member`, password `Demo@1234`). A refresh keeps the sandbox data, closing the tab discards it, and **Reset demo data** returns to the sample mess.

## House advance

A member's advance (Members → Edit) is used as their rent for their last month.

- **Replace** (Members): the leaver's advance covers their rent, the new member's advance fills their place.
- **Move house** (Room Rent): every member's advance covers that month, then you enter the new rents and advances. Press it again later to finish or correct them.
- **Undo** is on the Room Rent page while the month is unlocked.

Deploy: run `supabase/member-advance.sql` (after `security-hardening.sql` and `session-revocation.sql`), re-run `supabase/privilege-cleanup.sql`, and redeploy the `mm-auth` and `scan-receipt` functions.

Feature flags live in `js/core/env.js`:

| Flag | Default | Meaning |
|---|---|---|
| `liveLogin` | `true` | Real sign-in works. `false` = sandbox-only site; also drop the Supabase origin from the CSP `connect-src` (in `index.html`, `_headers`, `vercel.json`) |
| `liveSignup` | `true` | `#/create` makes a REAL mess. `false` = `#/create` redirects to the sandbox (`#/demo/create`) so a public link can't create real accounts |

Run it locally with any static server, e.g. `python3 -m http.server` → http://localhost:8000.

### Routes

Hash-based, so it works on any static host without rewrite rules:

| Route | Notes |
|---|---|
| `#/` · `#/features` · `#/how-it-works` · `#/engineering` | Landing page (+ scroll to section) |
| `#/login` · `#/create` · `#/app/<page>` | Real world. App pages need a session, are guarded by role, remember where you were heading, and support back/forward |
| `#/demo` · `#/demo/login` · `#/demo/create` · `#/demo/app/<page>` | Sandbox world (same guards, own session). `#/demo` opens the sample mess as its manager; switch to a member's view from the sidebar. A deep link like `#/demo/app/meals` auto-starts the demo |

### Security posture

- **Strict CSP** (`script-src 'self'`, no `unsafe-inline`/`eval` for scripts, no third-party origins; `connect-src` allows only your Supabase project). Templates write `data-on-click="…"` (never inline `onclick`) and handlers are run by a tiny whitelist interpreter (`js/core/events.js`) — it understands a fixed grammar and dispatches to existing functions, never `eval`.
- Real response headers in `_headers` (Netlify/Cloudflare) and `vercel.json`: HSTS, `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, COOP/CORP.
- User-controlled strings are escaped before reaching `innerHTML`; PBKDF2-SHA-256 password hashing verified on the server (`mm-auth`) with rate-limited sign-in; demo session in `sessionStorage` only; all storage access guarded for private-mode browsers.
- Self-hosted fonts and a vendored Supabase SDK — no CDN dependencies.

### Performance

The landing page needs ~32 KB of gzipped JS (11 small deferred scripts) plus ~13 KB CSS. Page modules (~110 KB gz), the demo backend and the Supabase SDK are fetched on demand per role, and prefetched while the landing page is idle. Fonts are self-hosted, preloaded, `font-display: swap`. Below-the-fold sections use `content-visibility: auto`.

### Smoke test

`tests/smoke.html` drives the real app in an iframe (guards, every page for both roles, interactions, CSP violations, mock-store mutations). Serve the repo and open `/tests/smoke.html` in a normal browser; it prints PASS/FAIL lines after ~2 minutes. (Don't run it with headless Chrome's `--virtual-time-budget`: it fast-forwards timers past the real-time password hashing and the sign-in checks fail falsely.)

---

## 🧱 System design

### 1. Architecture

A static, build-free single-page app. The same page modules run against **one of two backends**, chosen by the URL namespace: Supabase for the real app, or an in-memory client for the sandbox demo.

```mermaid
flowchart LR
  Host["Static host<br/>(Vercel / Netlify / Pages)<br/>CSP + security headers"] --> Browser

  subgraph Browser["Browser — vanilla JS SPA, no build step"]
    direction TB
    Router["Hash router + guards<br/>router.js"]
    Loader["On-demand loader<br/>loader.js"]
    Events["CSP-safe event dispatcher<br/>events.js"]
    Pages["Page modules<br/>manager/ · member/"]
    Engine["Settlement engine<br/>pure functions in helpers.js"]
    Data["Data layer<br/>db.js · db-ext.js"]
    Router --> Loader --> Pages
    Events -.-> Pages
    Pages --> Engine
    Pages --> Data
  end

  Data -->|"world = real<br/>#/app/…"| SB[("Supabase<br/>Postgres + RLS")]
  Data -->|"world = sandbox<br/>#/demo/app/…"| Mock["In-memory PostgREST-style client<br/>seeded sample mess<br/>(sessionStorage mirror)"]
  Browser -->|"sign-in"| EF1["Edge Function<br/>mm-auth"]
  SB -->|"INSERT trigger → pg_net"| EF2["Edge Function<br/>send-push"]
  EF2 --> Expo["Expo Push → mobile app"]
```

**Key idea:** every page talks to the database through `getClient().from(table)…`. Swapping that one function between the Supabase SDK and `js/demo/mock-client.js` is what lets the *unchanged* app code power the sandbox, so the demo can never drift from the real product.

### 2. Routing &amp; access control

```mermaid
flowchart TD
  A["hashchange"] --> B{"first URL segment"}
  B -->|"empty / landing section"| L["Landing page"]
  B -->|"demo"| D1["select SANDBOX world<br/>own session · mock backend"]
  B -->|"login · create · app · admin"| R1["select REAL world<br/>own session · Supabase client"]

  D1 --> D2{"#/demo/app/… ?"}
  D2 -->|"no session"| D3["auto-start the sample mess<br/>and return to the deep link"]
  D2 -->|"session"| G

  R1 --> R2{"session?"}
  R2 -->|"no"| R3["remember target → #/login"]
  R2 -->|"yes"| G

  G["load page modules for the role<br/>(manager bundle or member bundle)"] --> H["verify the member still exists<br/>refresh role · build shell once"]
  H --> I{"guardPage(role, page)"}
  I -->|"not allowed"| J["redirect to the role's home page"]
  I -->|"allowed"| K["render page"]
```

The two worlds share page code but nothing else: separate URL namespaces, session storage (`localStorage` vs `sessionStorage`), backend clients and sign-out behaviour.

### 3. Sign-in &amp; data access (real world)

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant SPA as Browser (SPA)
  participant DB as Supabase REST (anon key)
  participant EF as Edge Function<br/>mm-auth

  U->>SPA: username + password
  SPA->>EF: POST action=login, username, password
  EF->>DB: SELECT member (service role — password column hidden from browsers)
  EF->>EF: PBKDF2 verify · rate-limit failures
  EF-->>SPA: HS256 JWT (mess_id, member_id, app_role · 30 days)
  SPA->>DB: queries with Authorization: Bearer JWT
  Note over DB: RLS policies read mess_id / app_role from the JWT<br/>so every query is scoped to one mess
```

### 4. Monthly settlement (domain core)

All screens (dashboard, profiles, collect-payment, monthly log, member view) call the same pure functions — `calcSettlementTotals`, `calcMemberSettlement`, `calcPrevDueForMember` — so numbers can't disagree between pages.

```mermaid
flowchart LR
  subgraph S["Source month M−1"]
    A["Meals per member"] --> C["Meal rate = Σ bazar ÷ Σ meals"]
    B["Bazar spent per member"] --> C
    A --> D["Meal cost = member meals × rate"]
    C --> D
  end
  subgraph M["Settlement month M"]
    E["Room rent"]
    F["Prepaid utilities<br/>(elec + gas + wifi) ÷ members"]
  end
  G["Postpaid utilities of M−1<br/>(khala + other) ÷ members"]
  D --> H["Total charges"]
  E --> H
  F --> H
  G --> H
  H --> I["Net payable = charges − bazar spent<br/>− rent / utility / meal payments − credits"]
  P["Unpaid balance carried<br/>from earlier months"] --> K
  I --> K["Amount to collect (or return)"]
```

### 5. Data model

```mermaid
erDiagram
  messes ||--o{ members : has
  messes ||--o{ meals : records
  messes ||--o{ bazar : records
  messes ||--o{ rent : bills
  messes ||--o{ utility_payments : bills
  messes ||--o{ announcements : posts
  messes ||--o{ chores : assigns
  messes ||--o{ broadcasts : sends
  messes ||--o| mess_rules : has
  messes ||--o{ audit_log : logs
  members ||--o{ notifications : raises
  members ||--o{ meal_attendance : toggles
  members ||--o{ push_tokens : registers

  messes {
    uuid id PK
    text name
    text location
  }
  members {
    uuid id PK
    uuid mess_id FK
    text username "unique per mess"
    text password "PBKDF2-SHA-256"
    text role "manager, sub_manager, member"
    numeric rent
  }
  meals {
    uuid mess_id FK
    date date "unique per mess + date"
    jsonb meals "name_day / name_night"
  }
  bazar {
    uuid mess_id FK
    date date
    jsonb bazar "name to amount"
  }
  rent {
    uuid mess_id FK
    text month_key "YYYY-MM"
    jsonb entries "rent, paid, status"
  }
  utility_payments {
    uuid mess_id FK
    text month_key "YYYY-MM"
    jsonb bills "elec, gas, wifi, khala, other"
    jsonb payments "per member"
  }
```

Monthly records are JSONB documents keyed by `(mess_id, month_key)` / `(mess_id, date)`: one round-trip loads a whole month, and the settlement engine can run client-side without joins.

### 6. Push notifications

```mermaid
sequenceDiagram
  participant App as Web / mobile app
  participant DB as Postgres
  participant EF as Edge Function send-push
  participant X as Expo Push service

  App->>DB: INSERT into notifications / broadcasts
  DB->>EF: trigger → pg_net HTTP POST
  EF->>DB: members of the mess (minus the author) + their push_tokens
  EF->>X: batched Expo push messages
  X-->>App: notification on every other member's phone
```

### 7. Sandbox demo internals

| Piece | How it works |
|---|---|
| `js/demo/mock-client.js` | Implements the slice of the PostgREST builder the app uses: `select / insert / update / upsert / delete`, `eq neq gt gte lt lte in`, `order range limit`, `single / maybeSingle`, `count + head`, the `messes(*)` embed, unique constraints and cascade deletes |
| `js/demo/seed.js` | Deterministic seeded generator (PRNG), dates relative to *today* so data always looks current: 6 members, ~3 months of meals/bazar, rent, bills, payments, mess-fund log, announcements, requests, audit trail |
| Persistence | Debounced mirror to `sessionStorage`: refresh keeps your sandbox, closing the tab discards it |
| Isolation | URL namespace `#/demo/…`, separate session key, `connect-src` never used by the sandbox |
| Tests | `tests/smoke.html` drives the real app in an iframe: guards, every page for both roles, mutations, CSP violations, create-mess → add-member → member-view journey, world isolation |

### 8. Design decisions &amp; trade-offs

| Decision | Why | Trade-off |
|---|---|---|
| Vanilla JS, no framework or build step | Zero toolchain, deploys anywhere, tiny first load | No component model; HTML is built with template strings (all dynamic values are escaped) |
| Hash routing | Works on any static host and from `file://` without rewrite rules | URLs contain `#/` |
| Lazy script groups instead of a bundler | Landing needs ~32 KB gzipped JS; page modules load per role | More requests than one bundle (HTTP/2 + prefetch hide it) |
| Strict CSP + whitelist event dispatcher | Blocks injected inline script without rewriting ~200 legacy `onclick` attributes | A small interpreter to maintain; long-term goal is `addEventListener` |
| JSONB month documents | One query per month; settlement logic stays in testable client functions | No relational constraints inside the JSON |
| Mock client mirrors PostgREST | One code path for real and sandbox | Mock must be kept in step with any new query operators the app starts to use |

### 9. Known limitations &amp; roadmap

- **Finish the security rollout** (see [Security](#-security-path-c)): server sign-in (`mm-auth`) and the database lockdown are written; deploy them after the mobile app moves to `mm-auth`.
- **Store records by member id.** Meals, bazar, rent and utility are keyed by member name; renames move the history automatically and duplicate names are blocked, but an id key would be sturdier.
- **Unit tests for the settlement functions** (they are pure, so they are easy to cover); the browser smoke test currently covers behaviour end to end.
- **Optional build step** (minify + content-hashed filenames) for immutable caching of JS/CSS.
- **Replace inline handler attributes** with `addEventListener` and drop the dispatcher.

---

## 📋 Table of Contents

- [Screenshots](#️-screenshots)
- [One site, two worlds](#-one-site-two-separate-worlds)
- [System design](#-system-design)
- [Quick Setup](#-quick-setup)
- [File Structure](#-file-structure)
- [User Roles](#-user-roles)
- [Features](#-features)
- [Settlement Model](#-settlement-model)
- [Navigation & Routing](#-navigation--routing)
- [Database Schema](#-database-schema)
- [Security (Path C)](#-security-path-c)
- [Mobile Support](#-mobile-support)
- [Customization](#-customization)

---

## 🚀 Quick Setup

This sets up a **new** Supabase project. Do the steps in order.

### Step 1 — Create the project and point the code at it

1. Go to [supabase.com](https://supabase.com) and create a free project
2. From **Project Settings → API**, copy the **Project URL** and **publishable (anon) key**
3. Set them in `js/core/config.js`:

   ```js
   const SUPABASE_URL = "https://your-project.supabase.co";
   const SUPABASE_KEY = "your-publishable-key";
   ```

4. Replace the old project address everywhere else it appears, or the browser blocks every request and push notifications go to the wrong project:
   - `index.html`, `_headers`, `vercel.json` (the Content-Security-Policy, both `https://` and `wss://`)
   - `supabase/push-notifications.sql`, `supabase/security-hardening.sql` (the `send-push` URL)

### Step 2 — Run the SQL files

In **SQL Editor**, run each file once, top to bottom. The order matters. For push notifications, first turn on the `pg_net` extension (Database → Extensions).

| # | File | What it adds |
|---|---|---|
| 1 | `database.sql` | Core tables |
| 2 | `supabase/migration-v7-features.sql` | Audit log, day-offs, mess rules, broadcasts |
| 3 | `supabase/member-payments.sql` | **Give Payment** requests (the mobile app shares this table) |
| 4 | `supabase/receipts.sql` | **Receipts** and **My Receipts** |
| 5 | `supabase/member-photos.sql` | Profile photos |
| 6 | `supabase/member-unique-names.sql` | No duplicate member names or usernames |
| 7 | `supabase/mess-name-check.sql` | Mess name and address must be plain text |
| 8 | `supabase/member-id-keys.sql` | Records keyed by member id; removing a member archives them |
| 9 | `supabase/push-notifications.sql` | Device tokens and the push trigger |
| 10 | `supabase/auth-attempts.sql` | Sign-in rate limiting |
| 11 | `supabase/receipt-scans.sql` | Daily limits for receipt scanning |
| 12 | `supabase/receipt-training.sql` | Opt-in receipt photos for training |
| 13 | `supabase/security-lockdown.sql` | Per-mess access rules; removes all anonymous access |
| 14 | `supabase/security-hardening.sql` | Revocable sessions; members change only their own entries |
| 15 | `supabase/session-revocation.sql` | Sign out ends the session on the server |
| 16 | `supabase/refresh-tokens.sql` | Refresh tokens (**sign-in fails without this**) |
| 17 | `supabase/member-entry-limits.sql` | Limits on members' own entries, audited by the database |
| 18 | `supabase/payment-notification-guards.sql` | Members can't forge receipts or notifications |
| 19 | `supabase/member-advance.sql` | House advance |
| 20 | `supabase/record-guards.sql` | Records can't be moved to another day or month; statuses are plain words |
| 21 | `supabase/privilege-cleanup.sql` | Removes unneeded browser privileges (always last) |

> **Already locked down?** `security-lockdown.sql` (13) refuses to run again, because it would bring back older, wider rules. The other files are safe to re-run; finish with `privilege-cleanup.sql`. `bash tests/sql/run.sh` checks this against a throwaway local Postgres.

Not needed on a new project: `member-meal-defaults.sql` (already in `database.sql`), `legacy-password-reset.sql` (only for old unsalted passwords) and `rls-policies.sql` (superseded, don't run).

### Step 3 — Deploy the Edge Functions and set their secrets

```bash
supabase functions deploy mm-auth      --no-verify-jwt
supabase functions deploy send-push    --no-verify-jwt
supabase functions deploy scan-receipt --no-verify-jwt   # only for receipt scanning
```

| Secret (Dashboard → Edge Functions → Secrets) | Value |
|---|---|
| `MM_JWT_SECRET` | The project's **Legacy JWT secret** (Settings → API → JWT Settings). Copy it, don't change it |
| `PUSH_HOOK_SECRET` | A long random value, e.g. from `openssl rand -hex 32` |
| `GEMINI_API_KEY` | Only for receipt scanning (free key from [Google AI Studio](https://aistudio.google.com)) |

Then give the database the same push secret, in **SQL Editor**:

```sql
select vault.create_secret('<the PUSH_HOOK_SECRET value>', 'push_hook_secret');
```

### Step 4 — Deploy the site

Pure static site — no build step needed. Upload the folder to any static host:

| Host | Method |
|---|---|
| **Netlify** | Drag & drop folder at netlify.com/drop |
| **Vercel** | `vercel deploy` |
| **GitHub Pages** | Push repo → enable Pages on `main` |
| **Any FTP host** | Upload all files as-is |

---

## 📁 File Structure

```
MessManager-v6/
├── index.html                          # Single-page app shell + all script tags
├── database.sql                        # Run once in Supabase SQL Editor
│
├── css/
│   ├── 01-variables.css                # Design tokens, colours, dark mode vars
│   ├── 02-landing.css                  # Landing & auth screen styles
│   ├── 03-auth.css                     # Login / create-mess form styles
│   ├── 04-layout.css                   # Sidebar, topbar, shell layout
│   ├── 05-components.css               # Cards, tables, modals, badges, forms
│   └── 06-animations-responsive.css    # Transitions + mobile breakpoints
│
├── js/
│   ├── core/
│   │   ├── config.js       # Supabase client, getClient(), _getSessionToken(), password hashing
│   │   ├── db.js           # dbGetAll, dbGetMonth, dbUpsertMeals, dbUpsertBazar, dbDeleteMember…
│   │   ├── db-ext.js       # Audit log, meal attendance, broadcasts, mess rules DB functions
│   │   ├── helpers.js      # calcMemberSettlement, fmtTk, round2, saveSession, loadSession…
│   │   ├── auth.js         # Login, create-mess (via mm-auth), logout, bootApp
│   │   └── nav.js          # Page routing, sidebar builder, mobile nav, renderPage switch
│   │
│   ├── manager/
│   │   ├── dashboard.js    # Mess overview: stat cards, ring charts, heatmap, today's meals
│   │   ├── profiles.js     # Member profile popups: full stats, settlement, recent months
│   │   ├── meals.js        # Daily meal entry (day/night split), meal calendar view
│   │   ├── bazar.js        # Daily bazar entry per member
│   │   ├── utility.js      # Monthly utility bills (elec, gas, wifi, khala, other)
│   │   ├── collect*.js     # Collect payment, returns, reversals, receipts (split across 4 files)
│   │   ├── payment-requests.js # Confirm / reject members' Give Payment requests (inside Collect)
│   │   ├── log.js          # Monthly settlement report + print PDF layout
│   │   ├── announcements.js # Post, pin, delete mess-wide notices
│   │   ├── notifications.js # Approve/reject member requests (meal, bazar, bill)
│   │   ├── members.js      # Add, edit, remove members; password reset
│   │   ├── features.js     # Absence calendar, broadcasts, mess rules editor, meal rate chart
│   │   ├── audit.js        # Audit log viewer with entity filter and pagination
│   │
│   └── member/
│       ├── dashboard.js    # Personal dashboard: net payable, heatmap, broadcasts, mess snapshot
│       ├── pages.js        # Meal log (with absence range picker), bazar log, payments, profile
│       └── give-payment.js # Give Payment: member sends a payment request; shared receipt builders
│
└── supabase/
    ├── migration-v7-features.sql           # New tables: audit_log, meal_attendance, mess_rules, broadcasts
    ├── member-payments.sql                 # member_payments table for Give Payment requests
    ├── receipts.sql                        # adds source / created_by to member_payments (manager receipts, links)
    ├── member-photos.sql                   # adds members.photo (160×160 JPEG data URL)
    ├── member-unique-names.sql             # unique member name + username per mess, ignoring case/spaces
    ├── receipt-scans.sql                   # daily limits for the scan-receipt function
    ├── receipt-training.sql                # opt-in receipt photos + labels for fine-tuning (private bucket)
    ├── security-lockdown.sql               # Real per-mess RLS — run after mm-auth is live (see Security)
    ├── rls-policies.sql                    # Old, incomplete RLS draft — superseded, don't run
    └── functions/
        ├── mm-auth/
        │   └── index.ts                   # Edge Function: server sign-in, create mess, change password
        ├── scan-receipt/
        │   └── index.ts                   # Edge Function: reads a bazar receipt photo (Gemini API)
        └── sign-session-jwt/
            └── index.ts                   # Retired (answers 410) — deploy or delete it
```

---

## 👤 User Roles

### 👑 Manager
- Created automatically when a new mess is created
- Full access to all entry pages, reports, member management, and settings
- Can promote members to **Sub-manager**
- Can transfer the manager role to any other member at any time

### ⚡ Sub-manager
- Promoted by the manager from the **Manager Roles** page
- Can enter meals, bazar, utility, and rent; post announcements; collect payments
- Cannot add/remove members, change passwords, promote others, or transfer role

### 👤 Member
- Added by the manager with a unique username and password
- Personal dashboard showing their own net payable, meal activity, and mess snapshot
- Can submit meal/bazar/bill requests (pending manager approval)
- Can mark absence ranges in the Meal Log section
- Can view notices and mess info

---

## 🗂️ Features

### Manager pages

| Page | Description |
|---|---|
| **Dashboard** | Stat cards with ring charts, meal activity heatmap, today's meals, bazar leaders, rent status, member meal comparison |
| **Member Profiles** | Per-member popup: full stats, settlement breakdown, recent months table, What I Owe section |
| **Meal Entry** | Enter day/night meals per member per date; view monthly calendar |
| **Bazar Entry** | Enter grocery amounts per member per date |
| **Utility Entry** | Enter monthly bills: electricity, gas, WiFi, khala, other; manage per-member payments |
| **Room Rent** | Set and track rent per member; mark paid/partial/unpaid |
| **Collect Payment** | Receive cash from a member, auto-allocate to meal/rent/utility, print receipt |
| **Absence Calendar** | Full-month calendar showing which members are absent each day (from both meal entries and explicit toggles) |
| **Monthly Log** | Full settlement report with all columns; print PDF layout |
| **Meal Rate Chart** | Bar chart of per-meal cost over all months with average line |
| **Audit Log** | Every data change logged with actor, timestamp, and summary; filterable by entity |
| **Announcements** | Post and manage mess-wide notices |
| **Broadcasts** | Send urgent banners that appear on every member's dashboard |
| **Mess Rules** | Set WiFi password, bank/payment info, rules text, emergency contacts |
| **Chore Roster** | Assign and track cleaning duties |
| **Notifications** | Review and approve/reject member requests |
| **Members** | Add, edit, remove members; reset passwords |
| **Manager Roles** | Promote/demote sub-managers with permission table |
| **Transfer Role** | Hand off manager role to another member |

### Member pages

| Page | Description |
|---|---|
| **My Dashboard** | Net payable hero card, broadcast banners, mess-wide stat cards, my meal heatmap, today's meals with personal status, who-ate-how-much chart, bazar leaderboard |
| **Meal Log** | Absence range picker (mark absent for a date range in one click), upcoming absences list, meal entry form, month history |
| **Bazar Log** | Personal bazar history |
| **Utility/Rent** | Submit bill payments; view payment status |
| **Mess Overview** | Mess-wide meal and bazar summary |
| **Announcements** | Read mess notices |
| **Chore Roster** | View assigned duties |
| **Mess Info** | Read WiFi password, payment info, rules, and contacts set by the manager |
| **My Profile** | Personal stats, settlement breakdown, recent months |

---

## 💰 Settlement Model

Settlement is calculated monthly. Each settlement month uses data from **two different months**:

### 🔴 Postpaid — from the **previous** month

These are settled at month end because the amounts are only known after the month closes:

| Item | Formula |
|---|---|
| **Meal cost** | meals eaten × (total bazar ÷ total meals) |
| **Khala salary share** | khala bill ÷ number of members |
| **Other charges share** | other bill ÷ number of members |

### 🔵 Prepaid — from the **current** month

These are fixed amounts known at the start of the month:

| Item | Formula |
|---|---|
| **Room rent** | fixed amount per member |
| **Utility share** | (electricity + gas + WiFi) ÷ number of members |

### ✅ Credits (deducted)

| Credit | Source |
|---|---|
| **Bazar contributed** | grocery amounts the member bought |
| **Rent paid** | amount marked paid in rent collection |
| **Utility paid** | amount paid in utility collection |
| **Meal cash paid** | direct cash payment for meal balance |
| **↩ Carried forward** | overpayment or mess-owes credit from previous month |

### Net formula

```
Net = Meal cost + Khala + Other + Rent + Utility
    − Bazar − Rent paid − Utility paid − Meal paid − Carried fwd

Positive → member owes the mess
Negative → mess owes the member
```

---

## 🧭 Navigation & Routing

Route-based via `js/core/router.js` (see **Routes** above). `navigate(page)` now changes the URL to `#/app/<page>` (or `#/demo/app/<page>` in the sandbox); the router runs the guards, loads the page modules for the role, and calls `showPage()` in `nav.js`.

**Access control:**

- `manager` role → sees full manager nav; blocked from member-only pages
- `sub_manager` role → sees manager nav minus: Members, Transfer Role, Manager Roles
- `member` role → sees member nav only; redirected away from any manager page

The route guards are a UX layer. In live mode real enforcement is Supabase RLS (see Security below).

**Mobile nav** shows the 5 most-used pages as bottom tabs. All other pages are reachable via the **More** drawer.

---

## 🗄️ Database Schema

### Core tables (from `database.sql`)

| Table | Purpose |
|---|---|
| `messes` | One row per mess — `name`, `location`, `created_at` |
| `members` | All users — `name`, `username`, `password` (PBKDF2 hash), `role`, `room`, `rent`, `phone`, `joined` |
| `meals` | Daily meal log — `date`, `meals` (JSONB: `{ "Name_day": 1, "Name_night": 1 }`) |
| `bazar` | Daily grocery log — `date`, `bazar` (JSONB: `{ "Name": 250 }`) |
| `rent` | Monthly rent — `month_key`, `entries` (JSONB array with paid/status per member) |
| `utility_payments` | Monthly bills — `month_key`, `bills` (JSONB), `payments` (JSONB per member) |
| `announcements` | Mess notices — `title`, `body`, `pinned`, `author` |
| `chores` | Chore assignments — `week_label`, `assignments` (JSONB) |
| `notifications` | Member requests — `type`, `payload`, `status` (pending/approved/rejected) |

### v7 tables (from `supabase/migration-v7-features.sql`)

| Table | Purpose |
|---|---|
| `audit_log` | Every data change — `actor_name`, `action`, `entity`, `summary`, `details` (JSONB) |
| `meal_attendance` | Member absence records — `member_id`, `date`, `day_meal`, `night_meal` |
| `mess_rules` | Pinned info — `wifi_pass`, `bank_info`, `rules_text`, `contacts` |
| `broadcasts` | Urgent banners — `message`, `priority`, `author`, `expires_at` |

### Give Payment table (from `supabase/member-payments.sql`)

| Table | Purpose |
|---|---|
| `member_payments` | A member's payment request — `member_id`, `month_key`, `amount`, `status` (pending/confirmed/rejected), `split` (JSONB), `still_due`, `receipt_no`, `confirmed_by` |

---

## Bazar receipt scanning

Managers (**Bazar Entry**) and members (**Bazar Log**) can press **Scan receipt**, pick a photo of a shop receipt or a handwritten bazar list (Bangla or English), check and edit what was read (items, total, date, who paid), and save. Nothing is saved until they press **Save bazar**. The amount is added to, or replaces, that member's bazar for the day. The item list is kept in the audit log. The photo is stored only if the user ticks **Share this photo to help improve scanning** (see below).

The photo is read by the `scan-receipt` Edge Function using Google's Gemini API (`gemini-3.5-flash-lite`, free tier). On the free tier Google may use the photos to improve its products and reviewers may see them, so the app shows a notice under the scan button. To turn it on:

1. Run `supabase/receipt-scans.sql` (one empty table, used for the daily limits: 30 scans per member, 150 per mess and 400 in total every 24 hours).
2. Deploy the function: `supabase functions deploy scan-receipt --no-verify-jwt`
3. Dashboard → Edge Functions → Secrets: add `GEMINI_API_KEY`, created at [aistudio.google.com](https://aistudio.google.com) in a project **without billing**, so it can never cost anything. Check the model's requests per day there and set `GEMINI_DAILY_LIMIT` a little below it (default 400). When the free scans run out, people enter the bazar by hand. It also uses `MM_JWT_SECRET`, which is already set for `mm-auth`.

The function only accepts the signed session token from `mm-auth`, so `mm-auth` (Security Step 1) must be deployed first. In the sandbox (`#/demo`), scanning shows a sample reading and makes no network call.

### Training data for a custom model (opt-in)

To fine-tune your own Bangla receipt model, the review window has a **Share this photo to help improve scanning** checkbox. It's off by default and each device remembers the user's choice. When it's ticked and the bazar is saved:

- the photo (JPEG, ≤ 1600 px) goes to the private Storage bucket `receipt-training`;
- the details **as the user corrected them** (the training label) and what the AI first read go to the `receipt_training` table.

Only the Edge Function and the export script (service role) can read either one; browsers have no access. Limit: 60 shared photos per member per day.

Setup: run `supabase/receipt-training.sql` (one table and one private bucket), then redeploy `scan-receipt`.

Export a dataset (Node 18+, nothing to install). Keep the service role key out of git:

```bash
SUPABASE_URL=https://<project>.supabase.co SUPABASE_SERVICE_ROLE_KEY=<service role key> \
  node scripts/export-receipt-dataset.mjs --out receipt-dataset --test 0.15
```

This writes `receipt-dataset/images/`, `train.jsonl`, `test.jsonl` and `manifest.json`, in the chat format Hugging Face TRL / Unsloth use for vision models such as Qwen2.5-VL. The split is by person, so one person's handwriting is never in both train and test. `test.jsonl` also carries the AI's first reading (`baseline`) to compare a fine-tuned model against. Re-running only downloads new photos. `receipt-dataset/` is in `.gitignore`.

To remove someone's shared photos, see the bottom of `supabase/receipt-training.sql`.

---

## 🛡️ Security (Path C)

A new project set up with [Quick Setup](#-quick-setup) already has all of this. This section is for moving an existing database off the open policies.

Until these steps are done, the live database uses the open bootstrap policies (`allow_anon_all`): anyone holding the publishable key — it ships in the JavaScript — can read every table, **including members' password hashes**, and change any data. Do these steps in order.

### Step 1 — Deploy the sign-in function

```bash
supabase functions deploy mm-auth --no-verify-jwt
```

Dashboard → Edge Functions → Secrets:

| Secret | Value |
|---|---|
| `MM_JWT_SECRET` | the project's existing JWT secret — Settings → API → JWT Settings → **Legacy JWT secret**. Copy it; **don't change it** (that would invalidate the project's API keys). |

Also run `supabase/auth-attempts.sql` (creates one empty table, used for rate limiting).

`mm-auth` checks passwords on the server (service role), rate-limits failed sign-ins (5 per 15 min per username), creates messes and changes passwords. The web app uses it automatically as soon as it's deployed; before that it falls back to the old in-browser check.

### Step 2 — Retire the old token function

`sign-session-jwt` signs a token for whatever member/role it's sent, with no password check. Deploy the retired stub (it now answers 410) or delete it:

```bash
supabase functions deploy sign-session-jwt     # or: supabase functions delete sign-session-jwt
```

### Step 3 — Move the mobile app to `mm-auth`

`MessManager-mobile` shares this database and still reads `members.password` to sign in. Switch its `login()` / `changePassword()` (src/lib/auth.ts) to `POST /functions/v1/mm-auth` with `{ action: "login" | "change_password", … }` and ship that build first — Step 4 blocks the old way.

### Step 4 — Lock the database

Run `supabase/security-lockdown.sql` in the SQL Editor. It:

- removes every open policy and all anonymous access;
- scopes every table to the signed-in user's mess (`mess_id` in the token);
- hides `members.password` from browsers;
- enforces manager-only actions (members, rules, fund, month close, notices) in the database;
- blocks changes to a closed month for everyone but the manager.

Then run files 14–21 from the [Quick Setup](#-quick-setup) list.

Everyone has to sign in once more afterwards. (`supabase/rls-policies.sql` is the old, incomplete version — don't run it.)

### How it works

```
Sign in  → mm-auth verifies the password (service role) → signs a JWT
           { role: "authenticated", mess_id, member_id, app_role, exp: 30 days }
Requests → getClient() sends Authorization: Bearer <jwt>
         → Postgres RLS reads mess_id / app_role with auth.jwt()
```

---

## 📱 Mobile Support

- Responsive layout with sidebar hidden on mobile
- Bottom navigation bar with 5 primary tabs + More drawer
- All modals, tables, and cards adapt to narrow screens
- Profile popup, settlement sections, and report tables are horizontally scrollable
- Absence calendar, meal heatmap, and chart all have mobile-optimised sizing

---

## 🎨 Customization

### Change the currency symbol
In `js/core/helpers.js`:
```js
const fmtTk = (n) => "৳" + fmt(n);
// Change "৳" to any symbol
```

### Change avatar colours
In `js/core/config.js`, edit the `PALETTE` array (background/foreground colour pairs).

### Add a utility bill type
1. Add the key to `UTIL_PREPAID_KEYS` or the relevant array in `helpers.js`
2. Add its label to the label maps in `utility.js`

> ⚠️ Always use a strong random password and never use the default in production.

### Branding
In `index.html`, find all instances of the `M` monogram inside `.land-logo-icon` elements and replace with your own letter or SVG.

---

## 📊 Print / PDF

### Payment Receipt (Collect Payment page)
- Click **🖨 Print** after collecting a payment
- Opens a clean A5 receipt layout in the browser print dialog
- Shows: member name, amount received, allocation breakdown, remaining balances, change to return

### Monthly Settlement Print (Monthly Log page)
- Select a month → **Generate Report** → **🖨️ Print PDF**
- Page 1 (landscape): full settlement table matching the on-screen layout — stat cards, colour-coded columns (Postpaid/Prepaid/Credits), totals row
- Page 2+: one receipt card per member showing full charges, credits, and net amount

---

## 🔧 Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Vanilla HTML + CSS + JavaScript (no framework) |
| Backend | [Supabase](https://supabase.com) (PostgreSQL + Auth + Edge Functions) |
| Auth | Custom PBKDF2-SHA256 password hashing in browser |
| Hosting | Any static host (Netlify, Vercel, GitHub Pages, FTP) |
| PDF/Print | Browser native `window.print()` with iframe injection |
| Charts | Pure SVG (no chart library) |

---

Built with ❤️ · MessManager v6 · 2026
