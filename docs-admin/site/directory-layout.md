---
title: Directory layout
summary: "Where everything lives in the repository."
space: administration
path: balanced-directory-layout
parent: balanced-waypoints-admin
published: true
app: balanced
tags: balanced, architecture
sidebar_position: 2
---

# Directory layout

The project is the `balanced/` folder of the `allthewaypoints` monorepo.

| Path | Contents |
|---|---|
| `server.js` | The whole app wiring: boot sequence, middleware, routers, HTTP/HTTPS listener, `restartServer()`. |
| `config/` | `config.js` (environment → settings), `mongoUri.js`, `mongoose.js` (connect + one legacy repair), `ldapAuth.js`, `support.js`, `community.js`, `whatsNew.js` (release notes shown in the app), `upload.js` / `backupUpload.js` / `uploadCert.js` (Multer limits). |
| `middleware/` | `session.js`, `sessionGuard.js`, `rejectOperators.js`, `limitStrings.js`, `csrf.js`, `rateLimit.js`, `loginThrottle.js`, `auth.js` (guards), `accessGate.js`, `business.js`, `metrics.js`, `demoRateLimit.js`, `requestContext.js`. (`rateLimit.js` also holds the Help and comment limiter; `utils/trustProxy.js` reads `TRUST_PROXY`; `services/help/prefill.js` fills the Help and comment forms' name and email.) |
| `routes/` | Page routers (`pages.js`, `authPages.js`, `admin.js`, `help.js`, `demo.js`, `metrics.js`) and `routes/api/*.js`, one router per resource. |
| `controllers/` | One file per resource: validates input, authorizes, calls services. |
| `models/` | 22 Mongoose schemas. See [Data model](data-model.md). |
| `services/` | Domain logic, see below. |
| `utils/` | `secretCrypto.js`, `ownerKeys.js`, `apiKeyCrypto.js`, `money.js`, `validate.js` (shared input checks), `safeUrl.js` (SSRF guard), `timezone.js`, `themeColorFields.js`, `invoiceMath.js`, `logger.js`, `buildInfo.js`, `versionCompare.js`, `month.js` (the budget month check). |
| `views/` | EJS templates grouped by feature, plus `components/` (head, nav, footer, owner switcher). |
| `public/` | `js/` (browser scripts), `scss/` (sources), `css/` (compiled, git-ignored), icons, manifest and the `brand-new/` icon set. |
| `scripts/` | One-off CLI tools (create user, migrations, repairs). |
| `docs/site/`, `docs-admin/site/` | Markdown published to the docs site. |
| `dist-example/` | The `docker-compose.yml` end users download. |
| `Dockerfile`, `docker-entrypoint.sh`, `docker-compose.yml`, `docker-compose.pull.yml` | Container build and the developer compose files. |
| `.gitea/workflows/` | CI: `prod.yml`, `test.yml`, `docs.yml`, `docs-test.yml`. |
| `.githooks/`, `.gitleaks.toml`, `scripts/publish-gate.sh` | Checks that keep secrets and personal details out of commits and the public mirror ([Deployment](deployment.md)). |
| `RELEASE_NOTES` | Developer-oriented release notes, newest first. |

## `services/`

| Folder | Responsibility |
|---|---|
| `authz/` | `actingOwner.js`: whose data a request operates on. |
| `backup/` | Dump/restore engine and its cron scheduler. |
| `bootstrap/` | `createInitialAdmin.js`. |
| `budget/` | `envelope.js`: Ready to Assign and category balances. |
| `csv/` | CSV parse/stringify helpers. |
| `database/` | The data-access layer (one file per model, plus `categoryCleanup.js`, `userData.js`, `notesCrypto.js`). |
| `demo/` | Demo seeding, nightly reset and scheduler. |
| `export/` | `personalExport.js` ("Download my data"). |
| `import/` | CSV, OFX and SimpleFIN row parsers and de-duplication. |
| `jobs/` | Cron job bodies: backup, schedule reminders, weekly report. |
| `logging/` | Syslog/HTTP log transports. |
| `mail/` | System and per-user mailers and the email templates. |
| `metrics/` | Prometheus registry and Pushgateway pusher. |
| `plan/` | Plan page suggestions from schedules and the register, and the CSV export (`csvExport.js`). |
| `reports/` | Spending, income/expense, net worth, summary, forecast and business reports. |
| `rules/` | `applyRules.js`. |
| `schedules/` | Recurrence math, per-occurrence overrides, projection and the auto-enter scheduler. |
| `settings/` | JSON settings store, MongoDB copy, TLS certificates, timezone and link-address resolvers. |
| `simplefin/`, `stripe/` | Bank/Stripe clients, sync services and schedulers. |
| `updates/` | GHCR version check and its scheduler. |

## Runtime directories (created at run time, not in git)

`logs/` (Winston files), `backups/` (where backups are written; the `/app/backups` mount), `.secrets/` (`session-secret`, `tls/cert.pem` and `key.pem`), `.data/` (`logExportSettings.json`), `public/uploads/` (unused).
