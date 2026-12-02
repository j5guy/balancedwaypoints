---
title: Request flow and routes
summary: "Every page and API route, which guard protects it and which controller serves it."
space: administration
path: balanced-request-flow-and-routes
parent: balanced-waypoints-admin
published: true
app: balanced
tags: balanced, architecture, routes
sidebar_position: 4
---

# Request flow and routes

## How a request is handled

1. The middleware chain in [Architecture](architecture.md) runs (access gate, session, session guard that ends revoked sessions, business flags).
2. **Pages** are EJS shells with almost no data in them. The router renders a view; the page's browser script then calls the JSON API.
3. **API calls** (`/api/*`) pass the baseline rate limiter (600 requests per 5 minutes per address) and CSRF protection, then the resource router's guard, then the controller. Controllers return JSON and use plain status codes (`400` bad input, `401` not signed in, `403` forbidden, `404` not found or not yours, `409` conflict, `422` backup failure).
4. Controllers call `services/database/*` with an `ownerId`. Data you don't own looks like it doesn't exist (`404`).

## Guards

| Guard (`middleware/`) | Meaning |
|---|---|
| `requireAuth` | Page: signed in, else redirect to `/auth/login?redirect=...`. |
| `requireApiAuth` | API: signed in, else `401`. |
| `requireAdmin` / `requireApiAdmin` | Session `isAdmin`; else `403`. |
| `requireApiKeyOrAuth` | Report API only: session **or** `Authorization: Bearer <key>`. |
| `requireBusiness` / `requireApiBusiness` | Business mode must be switched on for this user; else `403`. |
| `resolveActingOwner` (in controllers) | Resolves `?account=` / `?for=` to the owner whose data is used, and checks share permission. |
| Rate limiters | `loginLimiter` 10 per 15 min, `signupLimiter` 10 per hour, `forgotLimiter` 5 per hour, `resetLimiter` 10 per 15 min, `supportFormLimiter` 5 per 15 min on `POST /help` and `POST /help/comment` (after CSRF; a honeypot hit isn't counted), demo 3 per 15 min, Help tickets 5 per 15 min (in memory, per address). Login and LDAP login also pass `loginThrottle` (growing delay per account name, see [Auth and sessions](auth-and-sessions.md#growing-delay-after-failed-sign-ins)). |

## Page routes

| Path | Guard | Notes |
|---|---|---|
| `GET /` | none | Landing page, or redirect to the user's home page (`budget`, `accounts` or `dashboard`). |
| `GET /whats-new` | none | Renders `config/whatsNew.js`. |
| `GET /dashboard`, `/budget`, `/budget/categories/cleanup`, `/accounts`, `/accounts/:id`, `/payees`, `/rules`, `/schedules`, `/plan`, `/imports`, `/reports` | `requireAuth` | Shells; data via API. |
| `GET /business`, `/business/setup`, `/business/stripe`, `/business/customers`, `/business/invoices`, `/business/invoices/new`, `/business/invoices/:id`, `/business/invoices/:id/print`, `/business/reports`, `/business/projects` | `requireAuth` + `requireBusiness` | The print page is rendered server-side by `invoicesController.printPage`. |
| `GET /account`, `/account/general`, `/notifications`, `/mail-server`, `/api-access`, `/appearance`, `/backups`, `/bank-sync` | `requireAuth` | `/account/*` pages. |
| `GET /auth/login`, `/signup`, `/forgot-password`, `/reset-password` | none (redirect home if signed in) | |
| `GET /auth/restore` | none, only while no user exists (else redirect to login) | First-run "Restore from a backup" page; see [Backup internals](backup-internals.md). |
| `GET /admin`, `/users`, `/mail`, `/ldap`, `/backups`, `/settings`, `/updates` | `requireAdmin` | |
| `POST /admin/settings/tls`, `POST /admin/settings/tls/disable` | `requireAdmin` | Multipart and plain form posts with a hidden `_csrf` field, checked by `doubleCsrfProtection` (after multer for the upload); see [Auth and sessions](auth-and-sessions.md#csrf). |
| `GET /help`, `POST /help` | none | POST forwards a ticket to the support service. |
| `GET /help/comment`, `POST /help/comment` | none | POST forwards a comment (`controllers/commentController.js`) to the support service's `POST /api/comments`. Same honeypot, CSRF field and in-memory limit (5 per 15 minutes per IP) as the ticket form. |
| `GET /demo`, `POST /demo/start` | demo mode only | |
| `GET /metrics` | token if set | `404` when disabled in settings. |

## API routes

All under `/api`, behind the baseline limiter and CSRF.

### Auth (`/api/auth`)

| Route | Guard / limiter |
|---|---|
| `GET /csrf-token` | none |
| `POST /signup` | `signupLimiter` |
| `POST /login`, `POST /login-ldap` | `loginLimiter` |
| `GET /ldap-status` | none |
| `POST /forgot-password` | `forgotLimiter` |
| `GET /reset-token`, `POST /reset-password` | `resetLimiter` |
| `POST /logout`, `GET /me` | session |
| `GET/PUT /preferences` | `requireApiAuth` |

### Your own account (`/api/account`, all `requireApiAuth`)

`GET /`; `POST /sign-out-everywhere`; `PUT/DELETE /smtp`, `POST /smtp/test`; `POST /weekly-report/test`; `GET /export`; `POST/DELETE /api-key`; `GET/PUT /settings/backup`, `POST /settings/backup/check`; `GET /backup/runs`, `GET /backup/files`, `GET /backup/files/:name/download`, `DELETE /backup/files/:name`, `POST /backup/run`, `POST /backup/restore-upload`, `POST /backup/files/:name/restore`.

### Budgeting data (all `requireApiAuth`)

| Resource | Routes |
|---|---|
| `/accounts` | `GET /`, `GET /shared-with-me`, `GET/PUT/DELETE /:id`, `POST /`, `DELETE /:id/force`, `POST /:id/simplefin/unlink`, `POST /:id/simplefin/sync`, `GET/POST /:id/shares`, `PUT/DELETE /:id/shares/:shareId` |
| `/account-groups` | CRUD |
| `/account-shares` | `GET /acting-owners` |
| `/categories` | `GET /`, `GET /cleanup-report`, `POST /`, `POST /merge`, `POST /bulk-delete`, `PUT/DELETE /:id` |
| `/category-groups` | CRUD |
| `/payees`, `/tags`, `/rules` | CRUD (acting-owner aware) |
| `/budgets` | `GET /:month`, `PUT /:month/:categoryId`, `POST /:month/copy` |
| `/transactions` | `GET /`, `GET /:id`, `POST /`, `POST /transfer`, `POST /:id/convert-to-transfer`, `POST /reorder`, `POST /preview-rules`, `GET /apply-rules/preview`, `POST /apply-rules/commit`, `GET /reconcile/candidates`, `POST /reconcile/finish`, `PUT/DELETE /:id`, `POST /:id/unreconcile` |
| `/schedules` | `GET /`, `GET /upcoming`, `POST /`, `PUT/DELETE /:id`, `PUT /:id/occurrence`, `POST /:id/post` |
| `/plan` | `GET /` (all plans, each with its lines, each line with `drift` when its schedule differs), `POST /plans` (`{name, from?}`; `from` duplicates), `PUT/DELETE /plans/:id` (409 on a duplicate name or the last plan), `GET /suggestions?plan=`, `GET /export.csv?plan=<id>\|all`, `POST /` (body `plan`), `PUT/DELETE /:id`, `POST /import` and `POST /dismiss` (both take `plan` and `sourceKeys[]`, at most 500; amounts are recomputed server-side). `plan` defaults to the first plan; 400 if malformed, 404 if not the owner's. The printable page is `GET /plan/report`. Acting-owner aware (`?for=`); writes need read-write access. |
| `/imports` | `POST /preview` (multipart), `POST /commit` |
| `/simplefin` | `GET/POST /connections`, `POST /sync-all`, `DELETE /connections/:id`, `GET /connections/:id/remote-accounts`, `POST /connections/:id/link`, `POST /connections/:id/sync` |

### Reports (`requireApiKeyOrAuth`)

`GET /reports/spending-by-category`, `/income-vs-expense`, `/net-worth`, `/summary`, `/forecast`. These also accept the `bwp_` report key, so `reportsController.js` validates every query value that sizes a query and answers 400 otherwise: `months` 1 to 120, forecast `pastAmount`/`futureAmount` 1 to 1000, and `from`/`to` as real dates.

### Business (`requireApiAuth` + `requireApiBusiness`)

`/entities`, `/customers`, `/projects` (CRUD); `/invoices` (list, `next-number`, CRUD, `:id/send`, `:id/void`, `:id/duplicate`, `:id/payment-candidates`, `POST :id/payments`, `DELETE :id/payments/:paymentId`); `/stripe` (list, create, update, `:id/sync`, delete); `/business/reports/profit-loss`, `by-project`, `tax-summary`, `transactions.csv`.

### Administration (`/api/admin`, all `requireApiAdmin`)

Users (`GET /users`, `PUT /users/:id`, `PUT /users/:id/admin`, `PUT /users/:id/password`, `POST /users/:id/reset-link`, `POST /users/:id/sign-out`, `DELETE /users/:id`); settings for `mail`, `ldap` (each with test), `backup` (+ `check`), `logging`, `metrics`, `metrics/pushgateway`, `app-url`, `timezone`, `updates`; site backup `runs`, `files`, `files/:name/download`, `run`, `restore-upload`, `files/:name/restore`; `GET /updates`, `POST /updates/check`.

## Error handling

`doubleCsrfProtection` failures become `403 {"error":"Invalid or missing CSRF token"}` under `/api`, and a `403` error page ("Your session expired or this page was open too long") for the form posts outside it. A Multer file-size error becomes `413` with a message listing the limits (10 MB bank files, 250 MB restores, 64 KB certificates). Other exceptions are logged and returned as `500 {"error":"An unexpected error occurred"}` (JSON for `/api`, a rendered error page otherwise).

## Input validation

Nothing in the browser is trusted. `utils/validate.js` holds the shared checks (`checkText`, `checkEmail`, `checkPassword`, `checkInt`, `checkDate`, `firstProblem`) and the limits (`LIMITS`: email 254, display name 80, names 150, notes and short text 2000, long text 5000, password 8 to 128, cents ±1e12). Each returns a message or `null`, so a route reads `const bad = firstProblem(...); if (bad) return res.status(400).json({ error: bad });`.

| Where | What is checked |
|---|---|
| `authController.signup`, `resetPassword`; `adminController.updateUser`, `resetUserPassword` | Email format and length, password 8 to 128, display name length |
| `transactionsController` (`create`, `createTransfer`, `update`) | `inputProblem`: whole-number `amountCents`, real `date`, notes length, split list shape (max 200) and each split's amount and notes |
| `schedulesController` (`create`, `update`) | `inputProblem`: name length, whole-number cents, real `nextDate` and `endDate`, notes length, splits |
| `accountsController` (`create`, `update`) | `inputProblem`: name, notes and address/vehicle text lengths, whole-number cents fields |
| `payeesController` (`create`, `update`) | `payeeProblem`: name, address, phone and account number lengths (stored encrypted, so the schema can't cap them) |
| Request keys | `middleware/rejectOperators.js` answers `400` to `$`-operator and prototype-pollution keys in the body or query |
| Schemas | `name` fields `maxlength` 150 on account, account group, category, category group, customer, entity, project, rule, schedule and tag; every `amountCents` on transactions, splits, schedules and invoices uses `centsField()` (whole number, within ±1e12) |
| `server.js` error handler | Mongoose `ValidationError` and `CastError` become `400` with `friendlyError(err)` (JSON for `/api`, the error page otherwise) |

Gaps: tags, categories, groups and account groups rely on the schema `maxlength` (enforced on updates by `runValidators`) and on `limitStrings` instead of a route check. Add a check when you touch one. The cross-app checklist is `SECURITY_CHECKLIST.md` at the repository root.
