---
title: Architecture
space: administration
path: balanced-architecture
parent: balanced-waypoints-admin
published: true
app: balanced
tags: docker, install, self-hosted, hosted
sidebar_position: 3
---

How the codebase is put together: stack, boot sequence, and how a request moves through the app.
This page is for contributors and self-hosters who want to understand the internals — for what the
app does, see the [Overview](overview.md); for the data itself, see [Data Model](data-model.md); for
how login/sessions work, see [Auth & Sessions](auth-and-sessions.md). 

## Stack

- **Runtime**: Node.js, Express 5.
- **Database**: MongoDB via Mongoose 9. One connection, no read replicas or sharding logic.
- **Views**: server-rendered EJS templates — no client-side framework or virtual DOM.
- **Sessions**: `express-session`, default in-memory `MemoryStore` (no Redis/Mongo session store).
- **Auth**: local (bcrypt) or LDAP/Active Directory, dialed directly via `ldapjs` (not
  `passport-ldapauth` — there is no Passport dependency in this app at all).
- **CSRF**: `csrf-csrf`'s double-submit-cookie protection, applied to the whole `/api` router.
- **Security headers**: `helmet`, with a nonce-based Content-Security-Policy (no inline scripts, no
  `eval`) — the nonce is generated per-request and threaded into views via `res.locals.cspNonce`.
- **Rate limiting**: `express-rate-limit` on login, signup, and a generous baseline across the whole
  `/api` router.
- **CSS**: Sass, compiled to a single `public/css/main.css` at build/image-build time — no CSS
  framework.
- **Uploads**: Multer — used for the admin's TLS cert/key upload and for backup restore/import
  uploads (`config/upload.js`, `config/uploadCert.js`, `config/backupUpload.js`).
- **Scheduled jobs**: `node-cron`, for schedule auto-entry, scheduled backups, the GHCR update
  checker, SimpleFIN bank sync, and daily license revalidation.
- **Email**: `nodemailer`, sent through each user's own configured SMTP server (see
  [Data Model → User](data-model.md#user-modelsuserjs) for the per-user `smtp` field), for schedule
  reminders and the weekly report.
- **Logging**: Winston (optionally exporting to syslog via `winston-syslog`, or to an arbitrary HTTP
  endpoint), fed by Morgan's HTTP access logs.
- **Metrics**: Prometheus-format metrics via `prom-client`, exposed at `/metrics`
  (`middleware/metrics.js`, `routes/metrics.js`) and optionally also pushed to a Pushgateway — both the
  route's exposure and the Pushgateway push are gated by an admin-configurable settings flag (off by
  default), not by an environment variable.

There's no bundler or transpiler — `npm run build-css` only compiles Sass; JavaScript is loaded as
plain `<script>` tags per view.

## Boot sequence (`server.js`)

1. Pin `process.env.TZ` to `America/New_York` (schedules and cron expressions throughout the app
   assume this), then load environment variables (`dotenv`) and `config/config.js`.
2. Configure log/metrics export (`services/logging/exportTransports`,
   `services/metrics/pushgateway`) from `services/settings/store.js`'s JSON file — deliberately before
   the MongoDB connection, so logging/metrics keep working (or fail loudly on their own) even if Mongo
   isn't reachable yet.
3. Connect to MongoDB (`config/mongoose.js`). On connect, it also runs a one-time, best-effort repair
   pass for a legacy `preferences.dashboard.widgets` shape that would otherwise block login for
   affected accounts (see `config/mongoose.js`'s `repairLegacyDashboardWidgets`). A connection failure
   here exits the process.
4. Start the background schedulers: schedule auto-entry (`services/schedules/scheduler.js`), the
   backup scheduler (`services/backup/backupScheduler.js`, reloaded whenever settings are saved), the
   update-check scheduler (`services/updates/updateCheckScheduler.js`, also reloadable), the SimpleFIN
   bank-sync scheduler (no-op if nobody has connected a bridge), and the license-revalidation scheduler
   (`services/licensing/scheduler.js`) — this one runs unconditionally and immediately, since the
   license gate itself runs before any route, including before an admin account exists.
5. Configure the EJS view engine, `app.set('trust proxy', true)` (so `req.secure` reflects
   `X-Forwarded-Proto` behind a reverse proxy), the per-request CSP nonce, Helmet, static file serving
   (`public/`), the unconditionally-mounted metrics middleware/route, body parsing
   (`express.urlencoded`, `express.json`), `methodOverride('_method')`, and `cookie-parser`.
6. Wire Morgan access logs into the Winston logger, then mount session middleware
   (`middleware/session.js`).
7. Mount a locals-injector that sets `res.locals.appName`, `path`, `buildInfo`, `updateStatus`,
   `isAuthenticated`, `isAdmin`, `themeColors`, and `themeColorFields` on every request/render.
8. Mount the **access gate** (`middleware/accessGate.js` → `middleware/license.js`'s
   `requireLicense`) — before every route below it, including login/signup.
9. Mount every router (see [Request flow](#request-flow) below) — pages first, then the `/api`
   sub-router (itself wrapped in a baseline rate limiter and CSRF protection).
10. 404 handler, then a generic error handler that special-cases a bad/missing CSRF token (403 JSON)
    and an oversized upload (413 JSON) before falling back to a generic 500.
11. Start listening — HTTP or HTTPS depending on whether TLS is both uploaded and enabled (see
    [Settings storage](#settings-storage)). The server can be restarted in place (new TLS settings
    applied without a container restart) via an exported `restartServer` function used by the admin
    settings screen.

## Middleware pipeline

In order, for every request:

```
helmet + CSP nonce → static files → metrics middleware → /metrics route → body parsers
  → method override → cookie parser → morgan/logging → session → locals injector
  → access gate (accessGate.js / license.js)
  → router (pages / auth / admin / api)
    → [/api only] rate limiter → CSRF protection → api sub-router
  → controller action
```

One middleware module gates *everything* below it, including pages that would otherwise need no auth
at all:

- **Access gate** (`middleware/accessGate.js` → `middleware/license.js`'s `requireLicense`) —
  allowlists only `/license`, `/api/license`, and `/api/auth/csrf-token`; every other route, including
  the login page, is blocked until the cached license is valid. `middleware/accessGate.js` is
  deliberately the *only* file `server.js` imports for this — it exists specifically so the
  self-hosted build and the cloud-hosted build can differ by swapping out that one file's contents
  (unconditional license-key check vs. a subscription-status check) without touching anything else.

Smaller middleware modules apply only where routes opt in, from `middleware/auth.js`:
`requireAuth` (must be logged in), `requireAdmin` (must be an admin), `requireApiAuth`/
`requireApiAdmin` (JSON equivalents for the `/api` router), and `requireApiKeyOrAuth` (accepts either
a session or a per-user API key — see [Auth & Sessions](auth-and-sessions.md#api-keys)), each applied
per-route in `routes/*.js` and `routes/api/*.js`.

## Request flow

Pages are routed by top-level mount point in `server.js`; JSON endpoints all live under `/api`, each
pairing a `routes/api/*.js` file with a `controllers/*.js` file:

| Mount | Routes file | Controller(s) | Covers |
|---|---|---|---|
| `/` | `routes/pages.js` | — (renders views directly) | Dashboard, Budget, Accounts/Register, Payees, Rules, Schedules, Imports, Reports, My Account pages |
| `/auth` | `routes/authPages.js` | — | Login/signup pages |
| `/admin` | `routes/admin.js` | `adminController.js` | Admin index, license, users, LDAP, backups, settings (TLS), updates |
| `/license` | `routes/licensePages.js` | `licenseController.js` | Activation page |
| `/api/auth` | `routes/api/auth.js` | `authController.js` | Signup, login (local/LDAP), logout, `me`, preferences, CSRF token |
| `/api/account` | `routes/api/account.js` | `accountController.js` | My Account: general/notifications/mail-server/API-key/backup/bank-sync settings |
| `/api/accounts`, `/api/account-groups` | `routes/api/accounts.js`, `accountGroups.js` | `accountsController.js`, `accountGroupsController.js` | Account and account-group CRUD |
| `/api/account-shares` | `routes/api/accountShares.js` | (inline in the route file) | Sharing an account read-only/read-write with another user |
| `/api/payees`, `/api/categories`, `/api/category-groups`, `/api/tags` | respective routes | `payeesController.js`, `categoriesController.js`, `categoryGroupsController.js`, `tagsController.js` | Payee/category/tag CRUD and Clean Up Categories |
| `/api/transactions` | `routes/api/transactions.js` | `transactionsController.js` | Register CRUD, splits, transfers, reconciliation |
| `/api/budgets` | `routes/api/budgets.js` | `budgetsController.js` | Per-category-per-month assignment |
| `/api/rules` | `routes/api/rules.js` | `rulesController.js` | Auto-categorization/tagging rules |
| `/api/schedules` | `routes/api/schedules.js` | `schedulesController.js` | Recurring bills/paychecks, occurrence overrides |
| `/api/imports` | `routes/api/imports.js` | `importController.js` | CSV/OFX/QFX import |
| `/api/reports` | `routes/api/reports.js` | `reportsController.js` | Dashboard/report data (also reachable via API key) |
| `/api/admin` | `routes/api/admin.js` | `adminController.js` | User management, LDAP settings, backups, update-check interval — JSON side of `/admin` |
| `/api/simplefin` | `routes/api/simplefin.js` | `simplefinController.js` | SimpleFIN bridge connect/sync |
| `/api/license`, `/license` | `routes/api/license.js`, `routes/licensePages.js` | `licenseController.js` | Activate, reachable with no active license |

A typical read/write request looks like:

```
Browser → Express router (routes/*.js or routes/api/*.js, with per-route requireAuth/requireAdmin)
        → controller action (controllers/*.js)
        → service/database helper (services/database/*, services/budget/*, services/reports/*, etc.)
          or a Mongoose model directly
        → MongoDB
        → controller renders an EJS view (res.render) or returns JSON (res.json)
```

Page routes (`routes/pages.js`) mostly just `res.render` a shell view with no server-side data — the
views themselves fetch their data client-side from the `/api` endpoints. The heavier domain logic
lives in `services/`, organized by concern rather than by model: envelope math
(`services/budget/envelope.js`), CSV/OFX import and dedupe (`services/import/`), the rules engine
(`services/rules/applyRules.js`), schedule recurrence and occurrence overrides
(`services/schedules/`), report queries (`services/reports/`), SimpleFIN bank sync
(`services/simplefin/`), backups (`services/backup/`), and access resolution for shared accounts
(`services/authz/actingOwner.js`, `services/database/accountShares.js`) — see
[Auth & Sessions](auth-and-sessions.md#account-sharing) for that last one.

## Settings storage

Configuration lives in three different places depending on how sensitive/dynamic it is:

- **Environment variables**, read once at boot (`config/config.js`, `config/mongoUri.js`,
  `config/licensing.js`) — `WEB_FQDN`, `PORT`, `MONGO_URI` (or the discrete `mongoUser`/`mongoPass`/
  `mongoHost`/`mongoPort`/`mongoDBName` vars), `ADMIN_EMAIL`/`ADMIN_PASSWORD` (bootstrap-only — see
  [Auth & Sessions](auth-and-sessions.md#local-accounts)), `CURRENCY_SYMBOL`, and initial
  LDAP settings (`LDAP_URL` and friends), which are only ever the *fallback* path — see below.
- **MongoDB, via a singleton `Settings` document** (`models/settings.js`, `services/database/settings.js`)
  — LDAP configuration and the backup schedule, editable from Admin without a redeploy. LDAP settings
  saved here always take priority over the `.env` fallback (`config/ldapAuth.js`'s
  `resolveLdapConfig`); the LDAP bind password and other secrets stored here are AES-256-GCM encrypted
  at rest (`utils/secretCrypto.js`), not stored in plaintext.
- **A JSON file** (`services/settings/store.js`, at `.data/logExportSettings.json` under
  `global.appRoot`) — the TLS enable/disable flag, and log/metrics export settings (syslog/HTTP log
  export, Prometheus metrics exposure, Pushgateway push). Kept as a flat file rather than a Mongo
  document specifically so it's readable before Mongo is connected (needed at boot, to decide whether
  to start the HTTPS listener) and so it isn't blocked by a database outage.

The actual uploaded TLS certificate/key PEM files are stored separately from that flag, at
`.secrets/tls/{cert,key}.pem` (`services/settings/tlsCerts.js`), validated with Node's built-in
`X509Certificate` and `tls.createSecureContext` before being accepted — a malformed or mismatched pair
is rejected with a readable error rather than accepted and crashing the server later. If TLS isn't
both uploaded and enabled, the app falls back to plain HTTP rather than refusing to start.

## Deployment notes

See the [Overview](overview.md#getting-started) for the self-hosted setup steps. A few
architecturally relevant points worth calling out here:

- The Docker image bakes a **random session secret** into the image at build time
  (`.secrets/session-secret`), unique per build. `docker-entrypoint.sh` persists it via a volume on
  first boot and reuses it thereafter — and, as a defensive fallback for hosting platforms that mount
  an empty persistent disk over that path (silently shadowing the image's baked-in file),
  regenerates one itself if the file turns out to be missing at boot. This can be overridden by
  setting the `sessionSecret` environment variable directly (e.g. to share one value across a
  multi-instance deploy).
- The container starts as `root` so `docker-entrypoint.sh` can fix volume ownership on every boot
  (`/app/.secrets`, `/app/public/uploads`, `/app/logs`, `/app/backups`), then runs
  `scripts/bootstrapAdmin.js` (safe to run every boot — a no-op once an admin exists or
  `ADMIN_EMAIL`/`ADMIN_PASSWORD` aren't both set), then drops to an unprivileged `app` user via `gosu`
  before `exec`-ing the actual `node server.js` process.
- `utils/buildInfo.js` computes version/commit/commit-date once at startup (from `package.json` and
  `git`, best-effort) and exposes it to every view via `res.locals.buildInfo`.
- The published GHCR image is **multi-arch** (`linux/amd64` + `linux/arm64`), built with
  `docker buildx build --platform ... --push` in `prod.yml` — this is what lets it run on a
  Raspberry Pi (4 or 5, 64-bit OS) as well as x86_64, see [Overview: Raspberry Pi](overview.md#raspberry-pi)
  for the Pi-specific caveats (a Pi 4 needs `MONGO_IMAGE=mongo:4.4.18`, pinned exactly — MongoDB 5.0+
  requires CPU extensions a Pi 4's Cortex-A72 doesn't have, and that requirement was later backported
  into 4.4.19+ too, so a floating `mongo:4.4` tag isn't safe; a Pi 5 doesn't need the override). The
  internal Gitea
  registry mirror stays `amd64`-only, built with a plain `docker build`/`docker push` instead:
  `buildx --push` runs from an isolated builder container that doesn't inherit the runner host's trust
  of that registry's internal/self-signed cert, and nothing external pulls from that mirror anyway.
