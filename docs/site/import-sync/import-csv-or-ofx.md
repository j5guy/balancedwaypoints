---
title: Import a CSV or OFX file
summary: Upload a bank export, review a preview and import only the rows you want.
order: 81
---

# Import a CSV or OFX file

Most banks let you download transactions as CSV, OFX or QFX. Balanced reads the file in your browser session and shows a preview before anything is saved.

## Steps

1. Click **Import** in the menu. (From a register, **⇩ Import** opens this page with that account already selected.)
2. Choose the **Account** the transactions belong to. Pick **+ Create a new account…** to make one on the spot: enter **New account name**, choose a **Type**, click **Create** (or **Cancel**).
3. Choose the **Format**: **CSV (bank export)** or **OFX / QFX**.
4. Click **File** and choose the file (up to 10 MB). The **Preview** button turns on once a file and an account are chosen.
5. Click **Preview**. A line above the table says how many new transactions were found, how many duplicates were skipped and how many rows had problems. The preview belongs to the account, format and file you chose: change any of them and the preview is cleared, and you click **Preview** again. (The duplicate check is made against that account, so the import always goes into the account you previewed.)
6. In the preview table, untick any row you don't want. For each row you can change the **Category** (the drop-down starts at the category suggested by your rules, or "— none —").
7. Click **Import selected**. A message tells you how many were imported, and lists any payees or categories that couldn't be created.

Imported transactions are marked **cleared** and keep the file's order for same-day entries.

## What the preview shows

| Column | Meaning |
|---|---|
| (checkbox) | Include this row. All start ticked. |
| **Date** | The transaction date from the file. |
| **Payee** | From the file, or the name a [rule](../rules/index.md) renamed it to. |
| **Amount** | Negative is money out. |
| **Notes** | The file's memo. |
| **Category** | Chosen by a rule, or by the file's own category column when it matches an existing category, or `+ Create "Name (Group)"` to create it. |

If the file names a category that doesn't exist and no rule picked one, the preview offers to **create** it (and its group, using the file's group column, or a group named **Imported**). Leave it selected to create it, or choose another category.

## Common problems

- **"No usable rows found".** The file has no recognizable date or amount column; see [File formats](file-formats.md).
- **A message about a row.** Rows with an unreadable date or amount are skipped, and the count appears in the summary.
- **Wrong signs.** Some banks export purchases as positive numbers. If every amount is backwards, use the bank's other format (OFX is always signed correctly) or edit the CSV.
- **Everything is a "duplicate".** You've already imported this period; see [Duplicates](duplicates-and-rules.md).
- **File too large.** The limit is 10 MB; export a shorter date range.

:::tip Review the starting balance
If the imported history starts before your account's **Starting balance** date, the register total won't match the bank. Adjust the account's starting balance to fix it. See [Add an account](../accounts/add-an-account.md).
:::
