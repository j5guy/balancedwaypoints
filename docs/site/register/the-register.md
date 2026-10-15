---
title: Tour of the register
summary: What every button, column and row in an account's register does.
order: 41
---

# Tour of the register

## The header

At the top you see the account's **name**, its current **Balance** (or **Estimated value** for a home or vehicle) and, once you have reconciled, **Last reconciled** and the date. Below that are these buttons:

| Button | What it does |
|---|---|
| **↻ Refresh** | Reloads the register's data. |
| **🔄 Sync Now** | Only on accounts linked to a bank: pulls new transactions now. |
| **✓ Reconcile** | Starts a [reconcile](reconcile.md). Hidden for read-only access. |
| **⚙ Apply rules** | Runs your [rules](apply-rules.md) over this account's transactions with a preview. |
| **⇩ Import** | Opens the [Import](../import-sync/import-csv-or-ofx.md) page with this account selected. |
| **✎ Account settings** | Opens this account's edit form on the Accounts page. |
| **🙈 Mask** | Hides amounts and balances; see [Mask amounts and balances](mask-values.md). |
| **⚙ Table settings** | Columns, sort, upcoming rows and history window; see [Table settings](table-settings.md). |

Below are the **Quick account links** card and the **Forecast** card; see [Quick account links](quick-account-links.md) and [The Forecast chart](forecast-chart.md).

## The table

| Column | Meaning |
|---|---|
| Checkbox | Select rows for [bulk category changes](bulk-set-category.md). The top checkbox selects all. Transfers and splits can't be selected. |
| **⠿** | Drag handle to [reorder](filter-and-sort.md#reorder-by-dragging). |
| **Date** | The transaction date. |
| **Payee** | Who it was with. An autopay entry shows a **⟳ Autopay** badge. |
| **Category** | The category, **Split** for a split transaction, or **Transfer**. |
| **Notes** | Free text. Hover to see the whole note. |
| **Tags** | Tags as small badges. |
| **Amount** | Negative (red) is money out; positive (green) is money in. |
| **Balance** | The account's running balance after each row. |
| ✓ / ✕ / 🔒 | **Cleared** status; click to toggle. See [Cleared and pending](cleared-and-pending.md). |
| Row buttons | **✎** edit, **📅** create a schedule from it, **🗑** delete. |

The two rows under the headings are the **filter row** (the ⌕ inputs labeled **Filter…**) and the **quick-add row** (the **+** row). The header stays pinned as you scroll.

## Upcoming rows

If you've enabled them, rows tinted as **Scheduled** or **Due** sit above (or below, depending on the sort) your real transactions, behind a line reading `N upcoming transaction(s) — click to show`. See [Upcoming scheduled rows](upcoming-scheduled-rows.md).

## Home and vehicle accounts

These show a simplified register. See [Home and vehicle accounts](../accounts/home-and-vehicle.md).

## If you have read-only access

On an account someone shared with you read-only, the quick-add row, selection column and all edit buttons are hidden. See [Share an account](../accounts/share-an-account.md).
