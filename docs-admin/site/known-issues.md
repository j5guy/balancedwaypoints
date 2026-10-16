---
title: Known issues and oddities
summary: "What was fixed after the code review, and what is still open."
space: administration
path: balanced-known-issues
parent: balanced-waypoints-admin
published: true
app: balanced
tags: balanced, maintenance
sidebar_position: 13
---

# Known issues and oddities

Found while documenting the code. See also [Security notes](security.md).

## Fixed

| Item | Fix |
|---|---|
| "Suggest from rules" put a category id in the Category box | Sets the category name (`public/js/register.js`). |
| Image baked a shared session secret | Removed from the Dockerfile; the entrypoint generates a unique one per install. Existing volumes keep theirs. |
| `/app/.data` (HTTPS flag, log export, metrics) lost on container recreate | Both compose files mount it (`DATA_HOST_DIR`). |
| Server listened before the database, keys and saved settings were ready | `dbReady.then(startServer)` in `server.js`. |
| Auto-enter ignored per-occurrence edits, posted one occurrence per run, left `scheduleOccurrenceDate` empty | `services/schedules/scheduler.js` honors overrides and skips, catches up every missed occurrence (cap 400) and records the occurrence date. |
| Update-check interval above 23 h behaved as daily | Hourly tick that checks once the interval has elapsed. |
| Upload error said "25MB limit" | Message now lists the real limits. |
| Payee `defaultCategory` unused | The register fills an empty Category box from it. |
| Quick-add could create categories in an income group | Uses the first non-income group. |
| Category merge/delete skipped schedules, Stripe defaults, invoice lines, and the plain delete skipped payee defaults and rules | `repointOtherReferences()` in `categoryCleanup.js`, used by merge, bulk delete and delete-with-reassign. |
| `CURRENCY_SYMBOL` ignored on screens and invoice emails | Passed to the browser via `<meta name="bw-currency">`; invoice email uses it. |
| Import commit didn't check the account belongs to the caller | Returns 404 for a foreign account id. |
| LDAP over TLS didn't verify certificates | Verified by default; `LDAP_TLS_INSECURE=true` opts out. |
| License activation needed no sign-in even with an active license | Once active, only an admin session may replace the key. |
| Sign-up couldn't be closed | `DISABLE_SIGNUP=true` allows only the first account. |
| Logs grew without limit | Winston files rotate at 10 MB, 5 files. |
| Reminder checkbox said "everyone" | Label says "Email me…". |

## Still open

| # | Where | Issue |
|---|---|---|
| 1 | `services/schedules/nextOccurrence.js` | Interval "months" uses `setUTCMonth`, so a schedule on Jan 31 lands on Mar 2 or 3 and continues from there. Day-of-month repeats avoid it. |
| 2 | `models/payee.js` | `transferAccount` is stored but unused. |
| 3 | `services/simplefin/syncService.js` | `simplefinBalanceCents`/`simplefinBalanceDate` are saved but never shown; a pending transaction stays pending after the bank posts it (de-duplicated by id). |
| 4 | `models/license.js`, `services/licensing/gate.js` | No grace logic and no check of `expiresAt` after activation (offline tokens are only checked at activation). |
| 5 | `models/category.js` | `archived` has no UI. |
| 6 | Tags and payees | Uniqueness is case-sensitive. |
| 7 | Payees page | No filter box. |
| 8 | Register "Create schedule" | Quick form has fixed intervals only and no projects or splits. |
| 9 | `services/backup/backupService.js` | Dump and restore are in memory and not transactional; after a site restore, in-process caches (backup schedule, timezone, link address) aren't reloaded. |
| 10 | Single process | In-memory sessions, rate limits and sign-in delay counters, in-process cron: one instance only. A revoke of someone's sessions (`sessionsValidAfter`) is read through a 5-second cache, so on several instances it can lag by that long. |
| 11 | `.gitea/workflows/prod.yml` | Mirrors `master` to GitHub with `git push --force`. |
| 12 | `views`/`public/js` | Several scripts insert names with template strings without escaping (CSP limits the impact). |
| 13 | CSP | Inline `style` attributes may be refused by `style-src` (unverified). |
| 14 | `docs/site/screenshots.md` | Unpublished placeholder with stale instructions. |
| 15 | `RELEASE_NOTES`, `config/whatsNew.js` | Both must be updated per release; they can drift. |
