---
title: Frontend
space: administration
path: balanced-frontend
parent: balanced-waypoints-admin
published: true
app: balanced
tags: docker, install, self-hosted, hosted
sidebar_position: 9
---

# Frontend

There's no client-side framework, bundler, or transpiler in this app — every page is a server-rendered
EJS template (`views/`), and interactivity is plain JavaScript loaded via `<script>` tags. This page
catalogs what each script does; see [Using the App](using-the-app.md) for what the features actually
look like to use.

## Build

`package.json` has exactly two frontend-relevant scripts, both Sass-only:
- `build-css` — compiles `public/scss/main.scss` → `public/css/main.css` once.
- `watch-css` — the same, in watch mode, for local development.

JavaScript ships as-is, one file per concern, included directly by whichever EJS views need it. Most
scripts are self-contained IIFEs that check for the DOM elements they need before doing anything, so
it's safe to include a shared script (like `nav.js` or `theme.js`) on every page without guarding
inclusion per-route. A handful of small utility scripts (`apiClient.js`, `money.js`, `date.js`,
`badgeColor.js`, `dragReorder.js`, `chartHover.js`, `ownerSwitcher.js`, `backupPanel.js`) instead attach
a shared object to `window` for other scripts to call.

## Scripts (`public/js/`)

| File | Purpose |
|---|---|
| `apiClient.js` | `window.BWApi` — fetch wrapper used by every other script. Caches the CSRF token (fetched once from `/api/auth/csrf-token`) and attaches it to every mutating request; `apiFetch` for JSON bodies, `apiUpload` for `multipart/form-data` (bank file import). |
| `money.js` | `window.BWMoney` — cents-to-`"$1,234.56"` formatting (client mirror of `utils/money.js`, since the server never sends a currency symbol) and dollars-to-cents parsing; also the fixed-width `•••••` mask label used by the register's privacy toggle. |
| `date.js` | `window.BWDate` — formats stored calendar dates in UTC (not the browser's local timezone) so a date entered/stored doesn't shift by a day for anyone west of UTC, plus helpers for `<input type="date">` values. |
| `badgeColor.js` | `window.BWBadgeColor` — turns a user's chosen badge hex color into an inline style with an automatically-picked readable (black/white) text color, shared by the register's Scheduled/Due/Autopay badges and the Schedules page. |
| `dragReorder.js` | `window.BWDragReorder` — native HTML5 drag-and-drop reordering for a list of direct children (no library). Used for account groups, budget category/group ordering, dashboard widgets, and the register's manual sort mode. |
| `chartHover.js` | `window.BWChartHover` — shared hover crosshair + tooltip for the app's hand-rolled inline-SVG time-series charts (Dashboard's Net Worth/Cash Flow/Forecast widgets, the register's own Forecast chart, Reports' Income vs. Expense chart). No charting library — plain SVG plus one positioned HTML div. |
| `ownerSwitcher.js` | `window.BWOwnerSwitcher` — the "Managing: [owner]" dropdown shown on Budget/Payees/Rules/Schedules when the logged-in user holds a read-write share on another account, letting those pages act on that owner's data instead of their own. |
| `backupPanel.js` | `window.BWBackupPanel` — the shared backup settings/run/restore/history UI logic behind both **Admin > Backups** and **My Account > Backups**; `adminBackups.js` and `accountBackups.js` are each a one-line call into it with a different API prefix. |
| `nav.js` | Hamburger menu open/close (outside-click and Escape to close) plus the logout form handler. |
| `theme.js` | Light/dark mode toggle button; persists the choice to `localStorage`. |
| `updateBanner.js` | Opens/closes the popup behind the "update available" banner link shown when a newer image tag has been detected. |
| `auth.js` | Login form (local + optional LDAP, toggled based on `/api/auth/ldap-status`), signup form. |
| `register.js` | The account register page — the largest script in the app. Transaction list rendering with sortable/filterable columns, click-to-edit cells, splits, transfers, bulk category assignment, reconciliation, the account's Forecast/Value-History chart, upcoming-schedule preview rows with an edit/post modal, and the Home/Vehicle "asset register" simplified view. |
| `accounts.js` | The Accounts page: create/edit/delete accounts, account groups (collapsible, drag-to-reorder), linked accounts (e.g. a mortgage linked to its Home for combined equity), account sharing modal, and the "Shared with me" section. |
| `payees.js` | Payees page: list, create/edit/delete, default category assignment. Respects the owner switcher. |
| `rules.js` | Rules page: create/edit/delete auto-categorization/tagging rules (condition/action row builder), respects the owner switcher. |
| `schedules.js` | Schedules page: create/edit/delete recurring bills/paychecks/transfers, including autopay source-account selection and per-occurrence handling; respects the owner switcher (narrowed to accounts the acting owner has read-write-shared). |
| `budget.js` | The Budget page: envelope assignment per category per month, category/group creation and drag-reorder, "Copy budget from" another month, income category groups, category deletion with transaction reassignment, and the read-only "Managing: [owner]" structure view. |
| `categoriesCleanup.js` | Budget > Clean Up Categories: finds and merges duplicate-named categories, finds and bulk-deletes unused ones. |
| `dashboard.js` | The customizable widget dashboard: singleton widgets (Net Worth, Cash Flow, Spending pie), repeatable per-account "totals" widgets (Summary, Total Income/Expense, Net Budget), per-account Forecast and Account Balance widgets, drag-to-reorder, and all the hand-rolled inline-SVG chart builders (sparkline, cash-flow dual-line, forecast-with-danger-zone, category donut). |
| `reports.js` | The Reports page: month/custom-range spending-by-category bar chart (percent-of-budget coloring when a budget exists for the row) and other report views, built on the same no-library inline-SVG approach as the dashboard. |
| `imports.js` | The bank-file import page: file/account selection (including creating a new account inline), preview table with per-row category assignment (including "+ Create" for a category named in the file), and commit. See [CSV Import & Export](csv-import-export.md). |
| `accountIndex.js` | My Account landing: shows the current email and auth source (local/LDAP). |
| `accountGeneral.js` | My Account > General: which dashboard shows as your home page. |
| `accountAppearance.js` | My Account > Appearance: per-user light/dark theme color overrides (mapped to CSS custom properties) and register badge colors (Scheduled/Due/Autopay), each field independently reset-to-default. |
| `accountNotifications.js` | My Account > Notifications: notify-email address and weekly report email opt-in. |
| `accountMailServer.js` | My Account > Mail Server: per-user SMTP settings (for schedule reminders / weekly reports), with a test-connection button. |
| `accountApiAccess.js` | My Account > API Access: generate/revoke a personal read-only API key (shown once on generation, never re-displayed), for hitting reporting endpoints from an external tool. |
| `accountBackups.js` | My Account > Backups — one-line call into `backupPanel.js` scoped to the user's own data. |
| `accountBankSync.js` | My Account > Bank Sync: connect a SimpleFIN bridge, link/unlink remote accounts to local accounts (including creating a new local account from a remote one), per-connection sync/disconnect, and an unlink modal that can also close or delete the local account in the same step. |
| `admin.js` | Admin > Users: list users, toggle admin status, edit email/display name, reset password (forces change on next login, hidden for LDAP accounts), delete. |
| `adminBackups.js` | Admin > Backups — one-line call into `backupPanel.js` scoped to the whole instance. |
| `adminLdap.js` | Admin > Settings: LDAP configuration (URL, bind DN/password, search base/filter), test-connection button, clear/disable. |
| `adminSettings.js` | Admin > Settings: log export destination (syslog/HTTP), and metrics (enable + token, optional Prometheus Pushgateway). |
| `adminUpdates.js` | Admin > Updates: check-for-updates button and update-check interval scheduling. |
| `license.js` | The public `/license` page — handles the activation form (posts to `/api/license/activate`, redirects home on success). |
| `adminLicense.js` | Admin > License's activation form — same endpoint, reloads the page on success to reflect the newly-cached status. |

## Styles (`public/scss/`)

Hand-rolled — no CSS framework. Structured as Sass partials compiled into one stylesheet via
`main.scss`:
- `abstracts/` — shared Sass variables.
- `layout/` — base layout and the CSS custom properties that a user's per-account theme color
  overrides (see [Using the App → Appearance](using-the-app.md)) target directly, so per-user
  appearance customization works by overriding CSS variables rather than generating per-user
  stylesheets.
- `components/*.scss` — one partial per UI area: `_admin`, `_budget`, `_buttons`, `_cards`,
  `_chartHover`, `_dashboard`, `_forms`, `_landing`, `_modal`, `_nav`, `_reports`, `_tables`.

See [Data Model](data-model.md) for the `User.themeColors`/`preferences.badgeColors` fields
`accountAppearance.js` edits, and [Architecture](architecture.md) for how EJS templates and these
scripts fit into the request lifecycle.
