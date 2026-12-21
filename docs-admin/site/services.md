---
title: Services
summary: "What each folder under services/ does and the functions worth knowing."
space: administration
path: balanced-services
parent: balanced-waypoints-admin
published: true
app: balanced
tags: balanced, architecture, services
sidebar_position: 8
---

# Services

Controllers stay thin; the domain logic is in `services/`. Everything that reads or writes MongoDB goes through `services/database/*`.

## `services/ldapDirectory.js` (LDAP)

`authenticate({ username, password }, config)` (search for the person, then bind as them) and `testConnection(config)`, on `ldapts`. It requires nothing from the app, so the same file is used by the other Waypoints apps; `config/ldapAuth.js` calls it. See [Auth and sessions](auth-and-sessions.md#ldap).

## `services/database/` (data access)

One module per model: `accounts`, `accountGroups`, `accountShares`, `backupRuns`, `categories`, `categoryBudgets`, `categoryGroups`, `customers`, `entities`, `invoices`, `passwordResets`, `payees`, `planItems`, `projects`, `rules`, `schedules`, `settings`, `simplefinConnections`, `stripeConnections`, `tags`, `transactions`, `users`, plus:

- `notesCrypto.js`: `encryptNotes`, `decryptNotes`, and split/override variants. Shared by transactions, schedules and accounts.
- `categoryCleanup.js`: duplicate detection, merging (re-points transactions, splits, budgets, payee defaults, rule actions and dashboard selections) and bulk delete of unused categories.
- `userData.js`: `deleteUserAndData(userId)` deletes every document with an `owner` field, shares received, backup runs and reset tokens, then the user, and forgets the key salt.

Conventions: queries always include `owner`; writes go through `prepareWrite()` and reads through `decorate()` when a model has encrypted fields; payees are matched by a blind index (`nameHash`), never by decrypting.

`refs.js`: `unknownRef(ownerId, {category, payee, tags, splits})` returns "Unknown category/payee/tag" unless every id is one this owner has.

Notable behavior in `transactions.js`: `update(id, data, ownerId, { unlessReconciled })` adds `cleared != 'reconciled'` to the write filter (null result = reconciled in the meantime; the controller answers 409), and only `finishReconcile` may set `cleared: 'reconciled'` (the controller refuses it on create and update), `SORTS` (newest, oldest, manual), `reorder(ids, accountId, ownerId)` (the posted rows, often only part of the account, trade the `sortOrder` values they already hold, so rows that were not posted keep their place; ids from other accounts are ignored), `manualSortOrderFor()` (slots a new row into manual order by date with two single-row index lookups, the first row in manual order dated on or before the new date and the row above it, then the midpoint; `update()` and `updateTransferPair()` only call it when the date moves to another calendar day or the account changes), `insertPair()` (saves a two-leg pair with `insertMany({ ordered: true })` and, on any error, deletes what was saved for that `transferId` before rethrowing; used by `createTransfer()` and `createAutopayOccurrence()` so a duplicate-occurrence E11000 or a validation error leaves no orphan leg), `convertToTransfer(existing, toAccount, ownerId)` (changes the row in place, so `importedId`/`syncKey`, `cleared` and `sortOrder` survive, and adds the other leg, deleting it again if the row changed meanwhile), `createTransfer()` (two cleared legs sharing a `transferId`), `createAutopayOccurrence()` (a bill leg and a draft leg), `updateTransferPair()`, `markReconciled()` (skips already reconciled rows, returns the count) / `revertReconciled()` / `transferHasReconciledLeg()` / `unreconcile()` (atomic: one `findOneAndUpdate` on a still-reconciled row, then `$inc` on the account's reconcile checkpoint).

## `services/budget/envelope.js`

`summary(month, ownerId)` returns Ready to Assign and per-category `assigned`, `activity` and `balance`. All figures are "as of the end of the month": balance = assigned through the month + activity through the month; Ready to Assign = on-budget account balances through the month − the sum of category balances. Income categories only get activity. Nothing is stored. Activity for every category comes from one aggregation, `activityByCategory(month, ownerId)`: `$match` on owner, `account` in the owner's on-budget accounts (`services/budget/onBudgetAccounts.js`; category activity in an off-budget account never came out of the money Ready to Assign is measured against, so it is ignored, and `spendingByCategory` uses the same filter) and `date` before the end of the month, then a `$facet` with a direct branch (group by `category`) and an unwound-splits branch (group by `splits.category`), each summing the whole history and the viewed month (`$cond` on `date >= month start`); the results are merged per category in JS. It is backed by the `{ owner, category, date }` and `{ owner, splits.category, date }` indexes. `categoryBudgets.copyMonth` writes with one `bulkWrite`.

## `services/plan/`

- `csvExport.js`: `planToCsv(items, { name })` writes one plan in the worksheet layout (optional `Plan:` row, then Income, Transfers and Expenses blocks with per-period columns and Total rows, then a Left over block; UTF-8 BOM, every cell passed through `neutralizeCell` from `services/csv/csvUtils.js`). `plansToCsv(plans)` writes each plan, then a `Comparison:` block with one row per plan and period. The page and report compute the same figures with `planMath.js`, so file and screen agree.
- `services/database/plans.js`: plan CRUD (`ensureDefault`, `create`, `duplicate`, `rename`, `remove`, `freeName` for "Name copy", "Name copy 2").
- `compareLines(plans, period)` in `planMath.js` matches lines across plans by section and lowercase trimmed name; an absent line is not the same as $0, a switched-off line is present but counts as 0, and same-name lines in one plan are summed.

- `suggestions.js`: what the Plan page offers to add. `build(ownerId, { keys, names })` returns `{ schedules, register }`, minus anything the plan already has (by `sourceKey`, or by case-insensitive name). `fromSchedule()` turns an active, non-one-off schedule into a plan line: section from `transferAccount` and the sign of the next occurrence's amount (through `effectiveOccurrence`), frequency from `timesPerYear()` matched by `frequencyForTimesPerYear` (within 2%), otherwise a `yearly` line holding the yearly total. `fromRegister()` (pure) groups the last 460 days of transactions by payee and direction (`reg:payee:<id>:in|out`) and by outgoing transfer leg (`reg:transfer:<from>:<to>`), sums same-day payments, and keeps groups where `detectCadence()` finds at least three payments with the median gap in a cadence window (weekly through twice a year) and at least 60% of gaps inside it, and the last payment is no older than 1.6 gaps. `planAmount()` uses the latest amount when the last six are within 10%, else their average (`variable`). The draft leg of an autopay pair (same `transferId` as a payee-carrying leg) is skipped, and a register payee that an active schedule already uses is dropped in favor of the schedule's line. Nothing is stored; the controller re-runs `build()` when suggestions are imported, so a request can only add what the app itself would suggest.

The arithmetic (`PER_YEAR`, `periodCents`, `breakdown`, `summarize`, `frequencyForTimesPerYear`) lives in `public/js/planMath.js`, a UMD file the browser loads as `window.BWPlanMath` and the server and tests `require()`, so both always agree. Every period is the yearly figure (amount x times per year, exact) divided by the period's count and rounded to the cent; section totals sum the rounded rows.

## `services/schedules/`

- `nextOccurrence.js`: stepping for interval (`days/weeks/months/years`; month and year steps clamp `frequency.anchorDay` to each month, set by `schedules.create()`, the update controller and, for older rows, `backfillAnchorDays()` at start-up), ordinal weekday (1st–4th, last, multiple) and day-of-month (clamped to the month's last day; `-1` = last day) recurrences; `firstOccurrenceOnOrAfter`.
- `occurrenceOverrides.js`: `reconcile()` merges a new override range into existing ones without overlap; `resolve()` finds the override for a date; `resolvedDate()` shifts by the move delta.
- `occurrenceProjection.js`: `projectSchedule()` lists future occurrences (honoring overrides, skips, already-posted occurrences and the end date; capped at 1000 steps); `advanceNextDatePastPosted()` is also a side effect: it moves a schedule's `nextDate` forward past posted or skipped occurrences and deactivates a schedule that has run out (past its end date, or at an open-ended skip, where `nextDate` stops). `hasEnded()` is the same test without the walk; `schedulesController.update` uses it to reactivate an ended schedule that an edit gives dates again.
- Closed accounts: `schedules.pauseForAccounts()` (run by the account update when `closed` is set) and `pauseForClosedAccounts()` (run first by the auto-enter and reminder jobs) set `active: false, autoEnter: false, pausedByClose: true` on schedules whose `account`, `transferAccount` or `autopayFromAccount` is closed; the schedule update clears it once none is. SimpleFIN sync skips closed accounts.
- `scheduler.js`: the cron jobs, see [Background jobs](background-jobs.md).

## `services/reports/`

`spendingByCategory`, `incomeVsExpense` (transfers and off-budget accounts excluded), `summary` (same rules, collapsed to one period, optional single account), `netWorth` (two queries however many months: the total before the first month, then one `$group` by UTC month, with the running totals built in memory; at most `MAX_MONTHS`, 120), `forecast` (past from today's balance backwards, future from projected schedules; the past window is capped at 3650 days) and `business` (profit and loss, by project, tax summary, CSV).

## `services/import/`

`csvImport.js` (header sniffing, signed or debit/credit amounts), `ofxImport.js` (regex parse of `STMTTRN`), `simplefinImport.js`, `dedupe.js` (import-id construction and `partitionNewRows`). See [CSV import and export](csv-import-export.md).

## `services/simplefin/` and `services/stripe/`

`simplefinClient.js` claims setup tokens and fetches accounts; `syncService.js` links remote to local accounts, de-duplicates and runs rules (initial backfill 90 days, overlap 7 days). Each transaction is dated by its calendar day in the owner's time zone (`parseRows(remote, accountId, timeZone)` with `todayInZone`), stored at UTC midnight like every other row; rows synced before 1.9.4 kept the bank's timestamp and can be fixed with `scripts/normalizeSyncedDates.js`. Report ranges use `utils/dateRange.js` `endOfDay()` so a bare `to` date covers its whole day. `syncConnection` and `syncAccount` go through `runExclusive()`: one sync per connection at a time in the process (a second connection sync shares the running one's promise; an account sync during one returns `{ created: 0, warnings: [...], alreadyRunning: true }`). Rows are written with `syncKey` = `importedId`, and a duplicate-key error on create counts as already imported (its amount still counts toward the first-sync starting-balance reconcile). `stripe/` maps balance transactions to entries (`mapping.js`), imports them and pairs payouts with bank deposits (`syncService.js`).

## `services/mail/`

`systemMailer.js` (environment `SMTP_*` wins over the saved site settings), `userMailer.js` (a person's own SMTP, with an optional fallback to the system server), plus templates: password reset, schedule reminder, weekly report, backup failure and invoice (shared layout in `emailLayout.js`).

## `services/settings/`

`store.js` (JSON file at `.data/logExportSettings.json`: TLS flag, log export, metrics), `databaseCopy.js` (AES-GCM copy of that file in MongoDB when enabled), `tlsCerts.js` (validate/save/load certificate and key), `timezone.js`, `appUrl.js` (link-address resolution, person → admin → environment).

## Others

`rules/applyRules.js` (match and apply, see [Extending](extending.md)), `backup/*` ([Backup internals](backup-internals.md)), `updates/*` (GHCR tag check, `0 */N * * *`), `logging/exportTransports.js` and `metrics/*` ([Observability](observability.md)), `demo/*`, `bootstrap/createInitialAdmin.js`, `export/personalExport.js`.
