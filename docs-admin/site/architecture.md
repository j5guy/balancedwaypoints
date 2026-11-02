---
title: Architecture
summary: "Stack, boot sequence, middleware order and how a request moves through the app."
space: administration
path: balanced-architecture
parent: balanced-waypoints-admin
published: true
app: balanced
tags: balanced, architecture
sidebar_position: 3
---

# Architecture

## Stack

| Layer | Choice |
|---|---|
| Runtime | Node.js 24 (Docker image `node:24-bookworm-slim`) |
| Web framework | Express 5, server-side rendering with EJS |
| Database | MongoDB (bundled `mongo:7` in the sample compose file) through Mongoose 9 |
| Sessions | `express-session` with the **default in-memory store** (12-hour rolling cookie) |
| Auth | Local email + password (bcrypt, 12 rounds), optional LDAP (`ldapts`), per-user API keys for report endpoints |
| CSRF | `csrf-csrf` double-submit cookie, enforced on the `/api` router and on the TLS, Help and demo-start form posts |
| Security headers | Helmet with a nonce-based Content Security Policy |
| Scheduling | `node-cron` inside the web process |
| Mail | Nodemailer |
| Logging / metrics | Winston (+ Syslog/HTTP transports), Morgan, `prom-client` |
| CSS | Sass compiled to `public/css/main.css` |
| Browser code | Plain JavaScript files, one per page, no bundler or framework |

There is **one process**: it serves HTML and JSON, runs every cron job and talks to MongoDB. There is no separate worker, queue or cache.

## Boot sequence (`server.js`)

1. `process.env.TZ` is forced to `America/New_York` and `.env` is loaded with `dotenv` (used by local development; Docker passes the environment directly).
2. Log export and the Pushgateway are configured from `.data/logExportSettings.json` immediately, independent of MongoDB.
3. `mongooseConnect()` connects (exits the process if it can't), then repairs the legacy dashboard-widget format. After that `ownerKeys.start()` loads every user's key salt, and `settings/store.hydrate()` restores settings from MongoDB when `SETTINGS_IN_DATABASE=true`. This promise (`dbReady`) gates the jobs that read encrypted data.
4. Jobs start: the schedule/reminder/weekly-email cron ([Background jobs](background-jobs.md)), backup schedules, the update checker, SimpleFIN and Stripe sync, the license check, and in demo mode the nightly reset.
5. The Express app is configured, and `startServer()` runs only after `dbReady` resolves (database connected, owner keys loaded, saved settings restored).

## Middleware order

Everything in `server.js`, top to bottom:

1. `middleware/requestContext.js`: an extension hook that does nothing in this build.
2. A per-request CSP nonce, then Helmet (CSP allows `'self'`, nonce'd inline scripts/styles, `data:` images, no framing, `upgrade-insecure-requests` only when `WEB_PROTOCOL=https`).
3. Static files from `public/`.
4. `middleware/metrics.js` and the `/metrics` route (always mounted; the handler checks the stored setting).
5. Body parsers (`urlencoded`, `json` with a 2 MB limit), `method-override`, `cookie-parser`, then `rejectOperators` (refuses `$` and prototype-pollution keys in the body and query), then `limitStrings` (no single string over 20,000 characters).
6. Morgan "combined" access log into Winston.
7. The session, then the session guard (`middleware/sessionGuard.js`), which ends sessions older than the account's `sessionsValidAfter`.
8. A locals middleware: app name, build info, update status, admin flag, theme colors, effective timezone, demo flags, and `startupIssues` (admins only; see `services/health/startupIssues.js`, shown as a banner by `views/components/nav.ejs`). It also wraps `res.render` so the one-time demo credentials are cleared only when a page actually renders.
9. **`accessGate`** (`middleware/accessGate.js` → `middleware/license.js`): redirects to `/license` (or answers 402 for `/api`) when no active license exists. Only `/license`, `/api/license` and `/api/auth/csrf-token` are exempt.
10. `attachBusiness`: sets `businessAvailable` and `businessEnabled` for views and routes.
11. Routers (see [Request flow and routes](request-flow-and-routes.md)): `/license`, `/` pages, `/auth`, `/admin`, `/help`, `/demo` (demo mode only), `/api`.
12. A 404 renderer and the central error handler (CSRF failures → 403 JSON or an error page, oversized uploads → 413, anything else logged and returned as a generic 500).

`trust proxy` comes from `utils/trustProxy.js`: `TRUST_PROXY` blank gives `loopback, linklocal, uniquelocal` (only a proxy on a private network is believed, and a warning is logged at start-up), a whole number is a hop count, `true` and `false` are literal, and any other string is passed to Express as an address or subnet list (an invalid one logs a warning and falls back to the default). It decides `req.ip` (all rate limits, the sign-in throttle log) and `req.secure` (`secure: 'auto'` on the session cookie).

## Layers

```
routes/        URL → middleware + controller
controllers/   validate input, authorize, shape JSON/views
services/      domain logic (budget math, schedules, backup, import, mail...)
services/database/   the only code that talks to models; encryption lives here
models/        Mongoose schemas
views/ + public/     EJS pages + one browser script per page
```

Controllers call `services/database/*` rather than models directly (a few call models for aggregations or the backup service). Every data-access function takes an `ownerId` and filters on it; that is the multi-tenancy boundary. See [Permissions](permissions.md).

## Cross-cutting patterns

- **Money** is an integer number of cents everywhere. Negative = outflow.
- **Dates** on transactions and schedules are bare calendar dates stored as UTC midnight; the browser formats them in UTC so a date never shifts.
- **Encrypted fields** are written through `prepareWrite()` and read through `decorate()` in `services/database/*`, so controllers see plaintext. See [Encryption](encryption.md).
- **Derived data** (balances, Ready to Assign, category availability, upcoming occurrences) is computed on read and never stored.
- **"Acting owner"**: Budget, Payees, Rules, Tags, Projects and Schedules endpoints resolve whose data to use from `?account=` or `?for=`, enabling shared-account collaboration ([Permissions](permissions.md)).
- **Extension points kept deliberately tiny**: `middleware/accessGate.js` (the only file that decides how access is gated) and `middleware/requestContext.js` (empty hook).
