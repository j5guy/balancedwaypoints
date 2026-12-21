---
title: Data Model
summary: "Every Mongoose model, its important fields, indexes and relationships."
space: administration
path: balanced-data-model
parent: balanced-waypoints-admin
published: true
app: balanced
tags: balanced, architecture, mongodb
sidebar_position: 5
---

# Data model

All models are in `models/`. Almost every collection has an `owner` (a `User` id) and every query filters on it. Money is **integer cents** (`...Cents`); positive = money in, negative = money out. Fields marked *(enc)* are stored as `<name>Iv` + `<name>Ciphertext` (see [Encryption](encryption.md)); the data layer exposes them as plain properties.

## Relationships

```
User ─┬─< Account >─┬─< Transaction >─< (splits: Category [, Project])
      │             ├─< Schedule  (account, transferAccount, autopayFromAccount)
      │             ├── AccountGroup (optional), Entity (business), linkedAccounts[]
      │             └─< AccountShare >─ User (sharedWith)
      ├─< CategoryGroup >─< Category >─< CategoryBudget (per month)
      ├─< Payee, Tag, Rule, Project, Entity
      ├─< SimplefinConnection (accounts point at it), StripeConnection
      ├─< Customer >─< Invoice (lines, payments → Transaction)
      └─ PasswordReset, BackupRun
Singletons: Settings
```

## Models

### User (`users`)
`email` (unique, lowercase), `displayName`, `isAdmin`, `firstUserClaim` (true only on the account that took the empty install's first-user slot; unique partial index), `isDemo`, `authSource` (`local`|`ldap`), `ldapUsername`, `passwordHash` (not selected by default), `keySalt` (not selected; the per-user encryption salt), `passwordChangedAt`, `sessionsValidAfter` (sessions that began before it are ended; see [Auth and sessions](auth-and-sessions.md#ending-sessions)), `lastLoginAt`, `notifyEmail`, `smtp{host,port,secure,user,from,pass(enc)}`, `backup{frequency,time,dayOfWeek,retentionCount}`, `themeColors{light,dark}`, `apiKey{hash,prefix,createdAt,lastUsedAt}` (sparse index on the hash), and `preferences`: `homeDashboard`, `businessMode`, `timezone`, `registerSort`, `registerMask`, `registerColumns`, `registerColumnOrder`, `registerColumnWidths`, `badgeColors`, `upcomingSchedules`, `registerHistory`, `quickAccountLinks`, `weeklyReportEmail`, `appBaseUrl` and `dashboard{widgets[], dateRangePreset, align}`. Widget instances carry forecast windows, thresholds and the pie's category selection.

### Account (`accounts`)
`owner`, `name`, `type` (`checking, savings, credit, cash, investment, loan, home, vehicle, other`), `onBudget`, `entity`, `startingBalanceCents`, forecast settings (`forecastThresholdCents`, `forecastMaxCents`, `forecastThresholdColor` (only `#rrggbb`, `utils/hexColor.js`), `forecastExpandedByDefault`), reconcile checkpoint (`lastReconciledDate`, `lastReconciledBalanceCents`), `closed`, `notes` *(enc)*, `sortOrder`, `group`, `linkedAccounts[]`, home address fields, vehicle fields, SimpleFIN link (`simplefinConnection`, `simplefinAccountId`, `simplefinBalanceCents`, `simplefinBalanceDate`). Indexes: `owner`, `owner+group`, sparse `simplefinConnection`, and unique partial `owner+simplefinConnection+simplefinAccountId` (where both are set: one bank account feeds one local account; `link()` checks first, the index closes the race, and `services/health/simplefinLinkIndexCheck.js` raises an admin banner on an install that can't build it).

### Transaction (`transactions`)
`owner`, `account`, `date`, `payee`, `amountCents`, `category`, `project`, `splits[{category,amountCents,project,notes(enc)}]` (when present the parent `category` and `project` are null and the sum equals the amount), `cleared` (`pending|cleared|reconciled`), `tags[]`, `notes` *(enc)*, `transferAccount` + `transferId` (both legs share the id), `importedId` (de-duplication key), `syncKey` (copy of the SimpleFIN `importedId`, set only by the bank sync; null otherwise), `schedule` + `scheduleOccurrenceDate`, `autopay`, `sortOrder` (display only). Indexes on `owner+account+date`, `owner+account+sortOrder+date+createdAt` (manual order, all descending; matches the sort of `manualSortOrderFor()`), `owner+category+date`, sparse `owner+importedId`, `owner+schedule+scheduleOccurrenceDate`, and unique partial `owner+syncKey` (only where `syncKey` is a string; it stops two overlapping bank syncs inserting the same row, and is separate from `importedId` because CSV fingerprints repeat legitimately inside one file).

### CategoryGroup, Category, CategoryBudget
`CategoryGroup`: `name`, `isIncome`, `sortOrder`; unique `owner+name+isIncome`. `Category`: `name`, `group`, `sortOrder`, `archived`, `taxLine`, `taxLineRental`; unique `owner+group+name`. `CategoryBudget`: `category`, `month` (`YYYY-MM`), `assignedCents`; unique `owner+category+month`. `month` is `YYYY-MM`, a real month from 2000-01 to 2100-12 (`utils/month.js`, enforced by a `match` on the schema, by `categoryBudgets.assign`/`copyMonth` because an upsert doesn't validate the filter's fields, and by the controllers); months are compared as strings, so a row like `2026-13` would count in every later month but never show on a month page (`scripts/fixBadBudgetMonths.js` finds and removes any from before 1.6.3). `assignedCents` is a whole number within the usual money limit (`centsField`). Balances and Ready to Assign are **never stored**.

### Payee (`payees`)
`name` *(enc)* with `nameHash` (blind index; unique per owner), `address`, `phone`, `accountNumber` *(enc)*, `defaultCategory` and `transferAccount` (stored but not used by any feature; see [Known issues](known-issues.md)).

### Tag, Rule
`Tag`: `name`, unique per owner. `Rule`: `name`, `priority`, `stopProcessing`, `conditions[{field: payee|notes|amountCents, operator: contains|equals|startsWith|greaterThan|lessThan, value}]`, `actions[{type: setCategory|renamePayee|addTag|setProject, value}]`, `active`. An `addTag` value is the tag's **name** (not an id), at most `Tag.MAX_NAME_LENGTH` (40) when saved through the API; `tags.update` renames it in the owner's rules and `tags.remove` pulls the action, and `applyRules` skips a value that can never be a tag while `applyRulesResolved` returns tag and payee failures in `problems` (the syncs turn them into warnings) instead of throwing.

### Schedule (`schedules`)
`name`, `account`, `payee`, `amountCents`, `category`, `project`, `splits[]`, `tags[]`, `transferAccount`, `autopay`, `autopayFromAccount`, `frequency{kind: interval|ordinalWeekday|dayOfMonth, unit, interval, weekday, ordinals[], day, anchorDay}`, `nextDate`, `endDate`, `autoEnter`, `oneOff`, `reminderDaysBefore`, `active`, `pausedByClose`, `notes` *(enc)*, `notifyByEmail`, `lastNotifiedForDate` (set only after a successful send), `lastNotifyAttemptAt` (last failed send, for the hourly retry), and `occurrenceOverrides[{occurrenceDate, occurrenceCount, skip, date, amountCents, category, project, payee, tags, notes(enc), splits[]}]`. Deleting a payee is refused while a transaction, a schedule or an `occurrenceOverrides[].payee` uses it, and deleting a tag pulls it from `Schedule.tags` and `occurrenceOverrides[].tags`; `services/schedules/scheduler.js` (`liveReferences`) also drops any payee or tag id that no longer exists before auto-entering. `frequency.interval` is a whole number from 1 to `MAX_INTERVAL[unit]` (3650 days, 520 weeks, 120 months, 100 years; the schema allows a whole number up to 3650). Overrides are kept non-overlapping by `services/schedules/occurrenceOverrides.js`, whose `effectiveOccurrence()` gives an occurrence as it will post (the reminder email and the schedules list's `nextAmountCents` read it; `amountCents` stays the schedule's own).

### Plan (`plans`)
One tab of the Plan page: `owner`, `name` (up to 150 characters) and `sortOrder`. Unique index `{ owner, name }` (a duplicate name is a 409) and `{ owner, sortOrder }`. `services/database/plans.js` `ensureDefault(ownerId)` runs on every plan request: if the owner has no plan it creates "My plan", and it moves any line with `plan: null` (lines saved before tabs existed) onto the first plan. The last plan cannot be deleted. Duplicating copies every line, including `included` and `dismissed`. Covered by backups and `deleteUserAndData` because it has `owner`.

### PlanItem (`planitems`)
One line of a plan, scoped by `plan` (a `Plan` id; `null` only for legacy rows until `ensureDefault` moves them): `owner`, `section` (`income|transfer|expense`), `name`, `amountCents` (never negative; the section gives the direction), `frequency` (one of the keys of `PER_YEAR` in `public/js/planMath.js`: `daily`, `weekly`, `biweekly`, `semimonthly`, `fourweekly`, `monthly`, `bimonthly`, `quarterly`, `semiannual`, `yearly`), `included` (the what-if switch), `sourceType` (`manual|schedule|register`), `sourceKey` (`schedule:<id>`, `reg:payee:<id>:in|out` or `reg:transfer:<from>:<to>`), `dismissed` and `sortOrder`. A plan line is a copy, not a view: it holds no reference to a schedule or transaction, so editing or deleting either never touches it, and deleting the line touches neither. The page compares a `schedule:` line with its schedule on every load (`planController.scheduleDrift`) and offers to copy the schedule's figures over. `dismissed` rows exist only so a turned-down suggestion is not offered again; they are never listed or counted. Unique index `{ owner, plan, sourceKey }` (partial, string keys only) keeps a suggestion from being added twice to one plan; the same suggestion can exist once per plan. Version 1.11.0 replaces the old `{ owner, sourceKey }` index: `plans.dropLegacyIndex` drops `owner_1_sourceKey_1` once per process, on the first plan request. Covered automatically by backups and by `deleteUserAndData` because it has `owner`.

### AccountShare (`accountshares`)
`account`, `owner` (denormalized), `sharedWith`, `permission` (`readonly|readwrite`); unique `account+sharedWith`; index on `sharedWith`.

### AccountGroup
`name`, `sortOrder`; unique `owner+name`. Display only.

### SimplefinConnection, StripeConnection
`SimplefinConnection`: `label`, `accessUrl` *(enc, required)*, `lastSyncAt`, `lastSyncStatus`, `lastSyncError`. `StripeConnection`: `label`, `key` *(enc)*, `account`, `payoutAccount`, `bankDepositsImported`, `incomeCategory`, `feeCategory`, `lastCreated` (unix seconds high-water mark), sync status fields.

### Business: Entity, Project, Customer, Invoice
`Entity`: `name`, `kind` (`business|rental`), `archived`. `Project`: `name`, `archived`. `Customer`: `name`, `email|address|phone|notes` *(enc)*, `archived`. `Invoice`: `entity`, `customer`, `number` (unique per owner), `status` (`draft|sent|void`; paid, partial and overdue are derived), `issueDate`, `dueDate`, `lines[{description(enc), quantity, unitPriceCents, category, project}]`, `payments[{date, amountCents, method, transaction}]`, `notes` *(enc)*, `sentAt`, `rev` (write counter, default 0; see [Business mode](business-mode.md)).

### Settings (`settings`, singleton `_id: 'singleton'`)
`ldap{enabled,url,bindDN,bindPass(enc),searchBase,searchFilter,verifyCertificate}`, `mail{host,port,secure,user,from,pass(enc)}`, `backup{...}`, `timezone`, `appBaseUrl`, `updateCheck{intervalHours}`, plus the actor ids that last changed LDAP and backup settings.

### PasswordReset
`user`, `tokenHash` (SHA-256 of the token; unique), `expiresAt` (also a TTL index that deletes the row about an hour after expiry), `createdBy` (`self|admin`).

### BackupRun
Operational history: `action`, `scope` (`site|user`), `user`, `trigger`, `status`, `destination`, `file`, `sizeBytes`, `error`, timestamps, `triggeredBy`. Excluded from backups.

### Collections outside Mongoose
`appsettings` (single document `settings`) holds the encrypted copy of the JSON settings file when `SETTINGS_IN_DATABASE=true`.

## Derived values

| Value | Where computed |
|---|---|
| Account balance | `startingBalanceCents` + sum of the account's transactions (`services/database/accounts.js`) |
| Ready to Assign, category Assigned/Activity/Available | `services/budget/envelope.js`, up to the end of the viewed month |
| Net worth | all accounts' starting balances + transactions up to each month end |
| Upcoming occurrences / forecast | `services/schedules/occurrenceProjection.js`, `services/reports/forecast.js` |
| Invoice status and totals | `utils/invoiceMath.js` |

## Deleting things

Removal rules live in the `services/database` modules: accounts with transactions can't be deleted (a *closed* account can be force-deleted with its transactions, transfer partners and schedules). Deleting an account, either way, also deletes its `AccountShare` rows and its own schedules, switches off schedules on other accounts that transfer to it or autopay from it (the reference is cleared), and clears payee transfer shortcuts and a Stripe connection's payout account (`releaseAccountReferences`); payees in use can't be deleted; categories are reassigned or refused (with a replacement, `reassignAndRemove` runs the same `mergeCategories` as Clean up categories, so assigned amounts move to the replacement; with none, the assigned history is dropped); groups must be empty; deleting a user removes every owner-scoped document, shares they received, backup history and reset tokens, and discards their key salt (`services/database/userData.js`).
