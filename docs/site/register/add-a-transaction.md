---
title: Add a transaction
summary: Use the quick-add row for everyday entries, or the full form for transfers, splits, projects and more.
order: 42
---

# Add a transaction

## Quick add

The quick-add row (the one starting with **+**) sits at the top of the table.

1. Choose the **Date** (today by default).
2. Type a **Payee**. Existing payees are suggested; a new name is created automatically.
3. Type a **Category**. Pick one from the suggestions.
4. Optionally type **Notes** and **Tags** (separate several tags with commas).
5. Enter the **Amount**: negative for money out (`-45.00`), positive for money in.
6. Leave the **Cleared** box ticked if the transaction has already happened at the bank, or untick it for pending.
7. Click **Add** (or press Enter in any box).

The payee, category, notes, tags and amount boxes clear and the cursor returns to **Payee**, ready for the next one.

:::warning A category that doesn't exist yet
If you type a category name that doesn't exist, quick add **creates it in your first spending (non-income) category group**. That's rarely what you want. Create categories on the [Budget page](../budget/groups-and-categories.md) first, or use the full form, which lets you choose the group.
:::

## The full form

Click **Use the full form** in the hint above the table, or the **⛶** button in the quick-add row. The **New transaction** card opens with:

| Field | Notes |
|---|---|
| **Date** | Required. |
| **Payee** | Optional. New names are created. |
| **Amount** | Required, can't be zero. "Negative for money out, positive for money in." |
| **This is a transfer to or from another account** | See [Transfers](transfers.md). |
| **Category** | Type or pick a category. If the name doesn't exist, choose a group in **Group (for a new category)** to create it there. |
| **Project** | Business mode only. |
| **Split into categories** | See [Split transactions](split-transactions.md). |
| **Suggest from rules** | Runs your active rules against the payee, notes and amount you typed and fills in a suggested category, payee name and tags. |
| **Tags** | Comma-separated. |
| **Notes** | Free text; stored encrypted. |
| **Cleared** | Unticked by default (pending). |

Click **Save transaction**, or **Cancel edit** to close the card.

## Pending vs. cleared

A new transaction is **pending** until the bank shows it; you mark it cleared when it appears. See [Cleared, pending and reconciled](cleared-and-pending.md).

## Entering a future date

A transaction dated in the future isn't added as a real transaction. It becomes a one-time scheduled item. See [Future-dated entries](future-dated-entries.md).

## Common mistakes

- **Sign backwards.** Spending is negative. A positive amount on a purchase makes your balance go up.
- **A "Date is required" or "Amount is required" message.** Fill both in; zero isn't accepted.
- **New category typed in the full form without a group.** You'll see `"X" isn't an existing category — pick a group to create it in`.
- **Paying yourself.** For money moving between your own accounts, use a [transfer](transfers.md), not a spend and a deposit, or it will count as spending and income.
