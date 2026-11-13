---
title: CSV Import and Export
summary: "The import pipeline (CSV, OFX, SimpleFIN, Stripe), de-duplication, rules and the export formats."
space: administration
path: balanced-csv-import-export
parent: balanced-waypoints-admin
published: true
app: balanced
tags: balanced, import, export
sidebar_position: 17
---

# CSV import and export

User-facing instructions are in the public docs: [Import, bank sync and export](/balanced-waypoints/import-sync/index).

## One shape for every source

All importers turn their input into plain row objects:

```
{ date (ISO), payeeName, amountCents, notes, importedId, [categoryName, categoryGroupName, pending] }
```

then reuse the same de-duplication (`services/import/dedupe.js`) and rules engine (`services/rules/applyRules.js`).

| Source | Parser | `importedId` |
|---|---|---|
| CSV | `services/import/csvImport.js` | SHA-1 of `accountId|date|amountCents|lowercase payee`; the nth identical row of a file gets `:n` (the first keeps the plain hash), via `numberRepeatedIds` in `services/import/dedupe.js`, which OFX shares. `partitionNewRows` treats `X:n` as already imported once the account holds at least n rows carrying the hash `X` (plain or numbered), so a pair stored before 1.9.23 (two rows with the plain hash, none with `:2`) isn't imported again; stored ids are never rewritten |
| OFX/QFX | `services/import/ofxImport.js` | `ofx:<accountId>:<FITID>`; with no (or a blank) FITID, `ofx:<accountId>:nofitid:<sha1 of date|amountCents|lowercase payee>`, repeats within the file numbered `:2`, `:3` (so identical purchases are both kept); a FITID that would make the id longer than 150 characters becomes `ofx:<accountId>:fitid-sha1:<sha1>` |
| SimpleFIN | `services/import/simplefinImport.js` | `simplefin:<accountId>:<txn id>` |
| Stripe | `services/stripe/mapping.js` | `stripe:<balance transaction id>[:fee|:payout]` |

## CSV parsing

`services/csv/csvUtils.js` uses `csv-parse` (`columns: true`, `skip_empty_lines`, `trim`, `bom`). `csvImport.js` finds columns by name from fixed header lists (date, payee, amount, debit, credit, notes, category, category group). Dates go through `new Date(raw)` and are stored as `toISOString()`; rows with an invalid date or amount are skipped with a message. `parseAmountToCents` strips everything except digits, `.` and `-`, and treats `(123.45)` as negative. Debit/credit files compute `credit - |debit|`.

## Preview and commit

`POST /api/imports/preview` (Multer memory storage, 10 MB): parse, partition into new and duplicate rows with `findByImportedIds`, run active rules (`applyRules`) on each new row, and match the file's category name to an existing category if no rule chose one. Nothing is written.

`POST /api/imports/commit` takes `previewAccountId` (the account the file was previewed for) and refuses a request where it differs from `accountId` (400); `importedIdForAccount` in `services/import/dedupe.js` then makes each row's id belong to the commit's account (an OFX id gets this account's segment, a CSV id, a hash that includes the account, is kept, and anything else, such as a `simplefin:` or `stripe:` id, is dropped), and `partitionNewRows` / `findByImportedIds` look only in that account (the bank syncs pass no account). `public/js/imports.js` clears the preview when the account, format or file changes. For each submitted row, find or create the payee (`findOrCreateByName`), tags and, if requested, the category group (default name `Imported`) and category, then create the transaction as `cleared` with a strictly decreasing `sortOrder` so same-day rows keep file order. Before anything is created for a row it is validated (`checkDate`, stored as UTC midnight; `checkInt` for `amountCents`; text lengths), a `categoryId` must belong to the caller (`categoriesDb.findById(id, owner)`, else it falls back to the category name or none) and `projectId` to the caller's projects. The request is limited to 5000 rows, answers 409 if an import for the same owner and account is already running (in-memory lock), and drops rows whose `importedId` already exists (`partitionNewRows`, counted as `duplicates`). Bad or failed rows are reported in `errors` (not imported) and problems resolving a payee, tag or category in `warnings`; neither fails the batch. Response: `{ created, duplicates, warnings, errors }`. `{ owner, importedId }` is sparse but not unique because bank and Stripe sync share the field; rows with no `importedId` can't be deduplicated.

## Rules during imports

`applyRules(rules, {payee, notes, amountCents})` runs rules in priority order. A rule matches only if all conditions match; the last matching `setCategory`, `setProject` and `renamePayee` win, `addTag` accumulates, and `stopProcessing` ends the loop. `renamePayee` changes the payee seen by later rules.

## Bank sync

`services/simplefin/syncService.js`: for each linked account, fetch the bridge since the last sync (90 days at first, then a 7-day overlap), skip known ids, apply rules, create transactions (`pending` or `cleared`) and record the balance. If the local account has a zero starting balance and no transactions, its starting balance is set to the bank balance minus the imported total so the register matches. Runs every 4 hours (`0 */4 * * *`).

## Exports

- **Download my data**: `GET /api/account/export` streams `balancedwaypoints-my-data-<date>.json` built by `services/export/personalExport.js`: a readable, decrypted JSON document of everything the user owns, with names instead of ids where practical; bank-sync links and passwords are excluded.
- **Business CSV**: `GET /api/business/reports/transactions.csv` (`services/reports/business.js#transactionsCsv`), CRLF line endings, formula-injection-safe (`csvText` puts a single quote in front of text that starts with `= + - @`). The import parser in `services/csv/csvUtils.js` removes that quote again when it reads a cell, and `toCsv` neutralizes the same way.
- **Backups** are a different format; see [Backup internals](backup-internals.md).
