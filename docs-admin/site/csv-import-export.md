---
title: CSV Import and Export
space: administration
path: balanced-csv-import-export
parent: balanced-waypoints-admin
published: true
app: balanced
tags: docker, install, self-hosted, hosted
sidebar_position: 8
---

# CSV Import & Export

How bulk transaction import (CSV, OFX/QFX, and SimpleFIN bank sync) is implemented — the shared
parsing/dedupe pipeline, how the two file formats differ, and how full-instance vs. per-user backup
(the app's actual "export" mechanism) work.

There is no standalone "export transactions to CSV" feature in this app — see
[Backups, not CSV export](#backups-not-csv-export) below for what fills that role instead.

## Shared helpers (`services/csv/csvUtils.js`)

- `parseCsvBuffer` — wraps `csv-parse/sync` with `columns: true, skip_empty_lines: true, trim: true,
  bom: true` (so a header row maps directly to object keys, blank lines are skipped, and a UTF-8 BOM
  from Excel doesn't break the first column name).
- `toCsv` — wraps `csv-stringify/sync`. Only used by the CSV import path's own internals today; there's
  no controller that calls it to produce a downloadable file.

## Bank transaction import (`services/import/`)

Unlike a fixed-column CSV format, bank exports vary widely, so this pipeline is built to tolerate that
rather than require an exact schema.

### `csvImport.js` — tolerant bank-CSV parsing

Sniffs the header row for the first match of each field from a list of known aliases, rather than
requiring exact column names:

| Field | Recognized headers |
|---|---|
| Date | `date`, `transaction date`, `posted date`, `post date`, `posting date`, `effective date` |
| Payee | `payee`, `description`, `name`, `merchant`, `transaction` |
| Amount | `amount` |
| Debit | `debit`, `withdrawal`, `withdrawals` |
| Credit | `credit`, `deposit`, `deposits` |
| Notes | `memo`, `notes`, `note` |
| Category | `category` |
| Category group | `category_group`, `category group`, `group` |

If no `amount` header is found, `debit`/`credit` columns are combined instead (credit minus the
absolute value of debit). Amounts tolerate `"1,234.56"`, `-1234.56`, and accounting-style `(1234.56)`
for negatives. A row with an unparseable date or amount is skipped with an error message (row number
included) rather than aborting the whole import; if no Date column and no Amount/Debit/Credit column
can be found at all, the whole file is rejected up front.

Each parsed row gets a deterministic `importedId` for dedup — see below.

### `ofxImport.js` — OFX/QFX parsing

A minimal, dependency-free parser: OFX 1.x is SGML-ish (leaf tags are often left unclosed, e.g.
`<DTPOSTED>20240115000000`) rather than strict XML, and all this needs out of it is each `<STMTTRN>`
transaction block. `TRNAMT` is already signed (negative = outflow, positive = inflow) per the OFX spec,
matching this app's `amountCents` convention directly — no debit/credit-column guessing needed the way
CSV import has to do. The bank's own `FITID` is used directly as the dedup key (prefixed
`ofx:<accountId>:<fitid>`, since a FITID is only guaranteed unique within one account's statement).

### `simplefinImport.js` — bank sync normalization

Normalizes one [SimpleFIN](https://www.simplefin.org/) remote account's transactions into the same row
shape as the CSV/OFX parsers, so bank sync reuses the same dedupe and rules pipeline as a manual
import rather than a parallel one. SimpleFIN's own transaction `id` is used as the dedup key
(`simplefin:<localAccountId>:<id>`). A transaction whose `posted` field is `0` (falsy but meaningful —
the SimpleFIN protocol uses `0` to mean "not posted yet," common for pending brokerage/investment
activity) falls back to the transaction's `transacted_at` field for its date rather than being treated
as missing.

### Dedup (`dedupe.js`)

`csvImportedId(accountId, { date, amountCents, payeeName })` hashes those fields (SHA-1) into a stable
id for CSV rows, which don't come with a bank-assigned transaction id the way OFX/SimpleFIN do — good
enough to catch "re-imported the same date range twice," not a cryptographic guarantee.
`partitionNewRows(rows, transactionsDb, ownerId)` looks up which `importedId`s already exist for that
owner and splits the parsed rows into `newRows` (kept in their original order) and a `duplicateCount`.

## The preview/commit flow (`controllers/importController.js`, `routes/api/imports.js`)

Import is a two-step, review-before-write flow — nothing is written to the database during preview:

1. **`POST /api/imports/preview`** — parses the uploaded file (`format` is `"csv"` or `"ofx"`),
   partitions out duplicates via `partitionNewRows`, then runs every new row through the user's active
   [rules](#rules-during-import) and, if no rule matched, falls back to the row's own CSV `Category`
   column when it names a category that already exists. Returns the enriched rows plus
   `duplicateCount` and any per-row parse errors — nothing is persisted yet.
2. **`POST /api/imports/commit`** — takes the (client-reviewed/edited) rows and actually creates
   transactions. For each row: resolves (or creates) the payee by name, resolves (or creates) tags by
   name, and resolves the category — creating the category group too if the row named a category that
   doesn't exist yet (defaulting the group to "Imported" if none was given). Each of these resolution
   steps is wrapped so a failure shows up as a `warnings` entry in the response (and is logged
   server-side with the offending row) instead of silently leaving a field blank. Rows are inserted with
   a strictly decreasing `sortOrder` counter seeded from `Date.now()`, so same-date rows from one import
   batch keep the file's own order in the register regardless of overall sort direction.

## Rules during import

`services/rules/applyRules.js` evaluates a user's rules (payee/notes/amount conditions, evaluated in
priority order) against each row's payee/notes/amount and returns a suggested category, a possibly
renamed payee, and any tags to add. Rules only ever run at import preview time or via a manual
"apply rules" action on an existing transaction — never automatically on save — so a bad rule can't
silently mangle the register.

## Backups, not CSV export

This app has no per-entity "export to CSV" feature (no downloadable CSV of your transactions/payees/
categories). Instead, the backup system (`services/backup/backupService.js`) is the actual
export/import mechanism, and it's a full database dump, not CSV:

- **Format**: every relevant MongoDB collection's documents, EJSON-encoded (so `ObjectId`/`Date`/etc.
  round-trip exactly) and gzipped into one `.json.gz` file — no `mongodump`/`mongorestore` binary
  required, since the app's own Docker image stays minimal.
- **Two scopes**: `{ scope: 'site' }` (the whole database — **Admin > Backups**) and
  `{ scope: 'user', userId }` (just one person's own owner-scoped documents — **My Account >
  Backups**). A personal backup only includes collections that have an `owner` field (so `User` and
  `Settings` are excluded from personal scope even though they're not globally excluded); `BackupRun`
  (the operational history of past backup/restore attempts) is excluded from every dump, at either
  scope.
- **Destination check**: before running (scheduled or on-demand), `checkDestination()` verifies the
  target path exists, is a directory, and is actually writable — an existence + directory-ness check
  plus a real write-and-delete probe file, not just a permissions check. This is what catches a
  disconnected network mount, a read-only filesystem, or a typo'd path before a scheduled run gets
  there, and it's exposed to the UI as its own "check destination" button (`accountBackups.js` /
  `adminBackups.js`, both thin wrappers around the shared `backupPanel.js`).
- **Retention**: each scope's destination directory keeps only the newest `retentionCount` files
  matching that scope's own filename pattern, deleting older ones after each successful run.
  Site and personal backup files can coexist in the same directory — filenames are namespaced by scope
  (and by user id for personal ones) so retention/listing/restore never cross scopes.
- **Restore**: wipes and re-inserts raw against the MongoDB driver (not Mongoose), so a document that
  predates a schema/validator added since the backup was taken still restores byte-for-byte instead of
  failing validation. A restore validates the dump's declared scope matches where it's being restored
  (a personal backup can't be restored as a site backup or into a different user's account, and vice
  versa). A user-scope restore only wipes and replaces that one user's own documents in each shared
  collection — everyone else's rows are untouched.
- **Scheduling**: `services/backup/backupScheduler.js` manages one site-wide `node-cron` task (Admin)
  plus up to one task per user (My Account), each rebuilt whenever its settings change, with all
  schedules reloaded once at boot.

See [Overview](overview.md#features) for the feature summary and
[Using the App](using-the-app.md#backups) for the backup UI walkthrough, and
[Data Model](data-model.md) for the `BackupRun` model this system logs to.
