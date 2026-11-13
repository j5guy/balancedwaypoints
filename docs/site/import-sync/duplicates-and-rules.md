---
title: Duplicates and rules during import
summary: How Balanced skips transactions you've already imported and how rules fill in categories.
order: 83
---

# Duplicates and rules during import

## How duplicates are detected

Every imported row gets an **import id**:

- **OFX/QFX**: the bank's own `FITID`, prefixed with the account. If the file has no `FITID` for a row (or it is blank), a fingerprint of the account, date, amount and lowercase payee is used instead, like CSV.
- **CSV**: a fingerprint of the account, date, amount and lowercase payee.

These ids are per account, so the check looks only at the account you are importing into: the same bank file imported into two different accounts is not a duplicate in the second.
- **Bank sync**: SimpleFIN's own transaction id. Two syncs that run at the same time (or on two servers) can't both store a row: the database refuses the second copy, and each bank account can be linked to only one account of yours.

A row whose id already exists in your data is skipped and counted as a duplicate in the preview, so re-importing an overlapping date range is safe. The check runs again when you click **Import**, so a double-click or a retry after an error never adds a row twice (the result says how many were skipped).  An import takes at most 5,000 rows; split a larger file.

Fingerprints can't tell two genuinely identical purchases apart (two $5.00 coffees at the same shop on the same day), so Balanced numbers repeats within a file: the first keeps the fingerprint and the others get a number, for CSV and OFX alike. Both import the first time; importing the same file again treats both as duplicates; and a later, overlapping export that now has the second coffee (the first export was taken before it posted) adds only that second one. (Before 1.9.23 the second was wrongly skipped as a duplicate in that case.) Pairs you imported before 1.9.23 are recognized too: if your account already holds two transactions from the same identical rows, importing that file again counts both as duplicates, and only a genuine third identical purchase is added. A transaction you typed by hand has no import id, so an imported copy of it **isn't** detected as a duplicate; either delete one or import only dates after your manual entries.

## How rules apply

At preview time every active [rule](../rules/index.md) is run on each row in priority order, using the file's payee, notes and amount. A rule can:

- pick the **category**,
- **rename the payee** (the new name appears in the preview's Payee column and is what gets saved),
- add **tags**, and (Business mode) set a **project**.

Rule suggestions win over the file's own category column. If no rule picked a category and the file's category name matches one of yours (ignoring case), that one is used. You can override any row's category before importing. Tags and projects suggested by rules are applied when you import; there's no column for them in the preview.

## After importing

If you create rules afterward, use [Apply rules](../register/apply-rules.md) to categorize what's already there.
