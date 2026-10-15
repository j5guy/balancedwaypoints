---
title: Apply rules to an account
summary: Run your rules over the transactions already in an account, with a preview and per-row approval.
order: 57
---

# Apply rules to an account

Rules normally act on new data (imports and bank sync). To apply them to transactions you already have:

1. Open the account's register and click **⚙ Apply rules**. (Or use **Run rules now** on the [Rules page](../rules/run-rules-now.md), which sends you here.)
2. The **Apply rules** window says how many active rules were checked and how many transactions **would change**. Each row shows the **Date**, **Amount** and the proposed **Payee**, **Category**, **Project** and **Tags** as `old → new`. Tags show as `+ tag` because rules only add tags.
3. Untick any row you don't want touched, or use the top checkbox to select or clear all.
4. Click **Apply to N transactions**. **Cancel** closes without changing anything.

## What it will and won't change

- By default only transactions **without** a category get one. Tick **Also overwrite categories on already-categorized transactions** to let rules replace existing categories (and projects).
- A renamed payee changes the payee on that transaction. Tags are added, never removed.
- **Amounts, dates and cleared status are never changed**, so your balances don't move.
- **Transfers and split transactions are skipped.**
- Rules run in priority order and a rule with **Stop processing further rules on match** halts the pass for that transaction, exactly as in imports. See [How rules work](../rules/how-rules-work.md).

If you have no active rules the window says "You have no active rules — create some on the Rules page first."

Only the owner and read-write collaborators see the button.
