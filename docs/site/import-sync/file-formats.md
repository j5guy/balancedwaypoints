---
title: File formats
summary: The CSV column names and OFX/QFX tags that Balanced recognizes.
order: 82
---

# File formats

## CSV

The first row must be a header. Balanced looks for each of the following by header name (case doesn't matter, the first match wins) so most banks' exports work without editing.

| Data | Header names it recognizes |
|---|---|
| **Date** (required) | `date`, `transaction date`, `posted date`, `post date`, `posting date`, `effective date` |
| **Amount** (required, one of the two ways) | `amount`, **or** separate `debit`/`withdrawal`/`withdrawals` and `credit`/`deposit`/`deposits` columns |
| **Payee** | `payee`, `description`, `name`, `merchant`, `transaction` |
| **Notes** | `memo`, `notes`, `note` |
| **Category** | `category` |
| **Category group** | `category_group`, `category group`, `group` |

How values are read:

- **Dates** are read like a normal date such as `2026-03-14` or `03/14/2026` (US order). Rows whose date can't be read are skipped.
- **Amounts** can contain `$`, thousands commas and spaces, and a negative can be `-45.00` or accounting-style `(45.00)`. Decimal commas aren't supported: `45,00` would be read as 4500.00, so convert such files first.
- With separate columns the amount is credit minus debit, so a debit becomes negative.
- Blank lines are ignored, and a UTF-8 BOM is fine.

If neither a date column nor an amount (or debit/credit) column is found you'll see "No usable rows found" with the reason.

An example that works:

```csv
Date,Description,Amount,Category,Category Group
2026-03-01,Fresh Market,-84.20,Groceries,Everyday
2026-03-02,Employer Inc.,2600.00,Paycheck,Income
```

## OFX / QFX

Balanced reads each `<STMTTRN>` block and uses `DTPOSTED` (date), `TRNAMT` (signed amount, negative is money out), `FITID` (the bank's own id, used to detect duplicates; when a row has none, one is made from its account, date, amount and payee), `NAME` or `PAYEE`, and `MEMO`. OFX 1.x files without closing tags are fine. If no `<STMTTRN>` blocks are found the page says it isn't a valid OFX/QFX file.

## Limits

Files are processed in memory and never stored. The maximum size is 10 MB. For your own exports see [Export your data](export-your-data.md).
