---
title: Frontend
summary: "Server-rendered pages plus one plain JavaScript file per page: the pattern, shared helpers and every script."
space: administration
path: balanced-frontend
parent: balanced-waypoints-admin
published: true
app: balanced
tags: balanced, frontend
sidebar_position: 18
---

# Frontend

There is no client-side framework, bundler or transpiler. Every page is an EJS template in `views/`; interactivity is plain JavaScript in `public/js/`, loaded through `<script>` tags that carry the page's CSP nonce. See [Build and CSS](build-and-css.md) for styles.

## The page pattern

1. A route in `routes/pages.js` (or `admin.js`, `authPages.js`) renders a view with a title and sometimes an id.
2. The view includes `components/head`, `components/nav`, its own markup (mostly empty tables, hidden forms and modal overlays with ids), then `components/footer`, passing `pageScripts: [...]` for the files to load.
3. `footer.ejs` loads `money.js`, `date.js`, `apiClient.js`, `nav.js`, `theme.js` and `updateBanner.js` on every page, then the page's own scripts in order.
4. The page script is an IIFE that returns early if its root element isn't present, fetches JSON from `/api/...` through `window.BWApi`, and builds rows with template strings or DOM calls.

Because scripts only react to elements that exist, shared helpers can be included anywhere. The CSP forbids inline event handlers, so all wiring is `addEventListener`.

## Shared helpers (attach to `window`)

| File | Global | Purpose |
|---|---|---|
| `apiClient.js` | `BWApi` | `apiFetch(url, {method, body})` and `apiUpload(url, formData)`: caches the CSRF token from `/api/auth/csrf-token`, sends it as `x-csrf-token` on non-GET requests, turns error bodies into `Error` objects with `.status`. |
| `escape.js` | `BWEscape` | `html(value)`: escapes `& < > " '` for text put into a template string that becomes `innerHTML`, in text or attributes. Required for anything a person typed. |
| `money.js` | `BWMoney` | `formatCents` (always `$`, optional `•••••` mask) and `toCents`. |
| `date.js` | `BWDate` | UTC-safe date display, `<input type="date">` conversion and "today" in the user's timezone (`<meta name="bw-timezone">`). |
| `badgeColor.js` | `BWBadgeColor` | Turns a hex color into an inline style with readable text. |
| `dragReorder.js` | `BWDragReorder` | `makeSortable(container, onReorder)` with native HTML5 drag and drop; children need `draggable` and `data-drag-id`. `newestFirst(items, sort)` flips an oldest-first drop: the register's manual order is always newest on top. |
| `chartHover.js` | `BWChartHover` | Hover crosshair and tooltip for the hand-built SVG charts. |
| `ownerSwitcher.js` | `BWOwnerSwitcher` | The **Managing** drop-down; pages append `?for=<ownerId>` to their calls. |
| `backupPanel.js` | `BWBackupPanel` | Shared backup settings, run, restore and history UI for Admin and My Account (`adminBackups.js` and `accountBackups.js` are one-line initializers). |

## Page scripts

| File | Page |
|---|---|
| `auth.js` | Login (local and LDAP forms), sign-up, forgot and reset password |
| `nav.js`, `theme.js`, `updateBanner.js` | Menu and logout, theme toggle, update popup |
| `budget.js`, `categoriesCleanup.js` | Budget and Clean Up Categories |
| `accounts.js`, `accountIndex.js` | Accounts list, groups, sharing modal, delete modal |
| `register.js` | The register (about 2,900 lines: inline edit, quick-add, forms, splits, transfers, reconcile, apply rules, upcoming rows and occurrence modal, forecast SVG, column preferences, bulk category) |
| `payees.js`, `rules.js`, `schedules.js`, `imports.js`, `reports.js`, `dashboard.js` | Their pages (dashboard also holds all widget SVG builders) |
| `planCompare.js`, `planReport.js` | Plan comparison and the report page. `planCompare.js` (`window.BWPlanCompare.mount`) renders the Compare tab and the report's comparison from `BWPlanMath.compareLines`; `planReport.js` drives `/plan/report` (modes: a plan id, `compare`, `all`). |
| `plan.js`, `planMath.js` | The Plan page, with one tab per plan (the active plan, compare baseline and period are kept in `localStorage`). `plan.js` keeps the lines in memory, recomputes every total in the browser on each keystroke (no request needed) and saves edits 350 ms after the last one, one `PUT` per line; the period and sort choices are kept in `localStorage`. `planMath.js` is shared with the server (see `services/plan/` in Services). |
| `account*.js` (`General`, `Notifications`, `MailServer`, `ApiAccess`, `Appearance`, `BankSync`, `Backups`) | My Account cards |
| `admin.js`, `adminLdap.js`, `adminMail.js`, `adminSettings.js`, `adminUpdates.js`, `adminBackups.js` | Admin pages |
| `business*.js` (`Home`, `Setup`, `Projects`, `Customers`, `Invoices`, `Invoice`, `Stripe`, `Reports`) | Business pages |

## Business mode in the browser

`head.ejs` adds `<meta name="bw-business" content="1">` when business mode is enabled; scripts such as `register.js`, `rules.js` and `schedules.js` check for it to show the Project picker and the **Set project to** action.

## Conventions

- Preferences that follow the person (column order, mask, dashboard) are saved with `PUT /api/auth/preferences`; browser-only conveniences (collapsed account groups, theme) use `localStorage`.
- Errors are shown in a `form-error` box per page; destructive actions use `confirm()` or a typed-name modal.
- Values from users are often inserted with template strings: escape every one with `BWEscape.html(...)` (`public/js/escape.js`) before it goes into markup, in text and in attributes ([Security notes](security.md)). Prefer `textContent` when you build an element by hand.
- Keep `REGISTER_COLUMN_KEYS` in `controllers/authController.js` and `COLUMN_LABELS` in `register.js` in sync, and likewise the theme color list.
