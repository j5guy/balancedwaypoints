---
title: Reading the budget
summary: What Ready to Assign, Assigned, Activity and Available mean, and how balances roll from month to month.
order: 21
---

# Reading the budget

Open **Budget** in the menu. The page shows the month you are viewing (the current month when you arrive), a **Ready to Assign** banner, and a table of your category groups.

## Ready to Assign

The banner at the top shows **Ready to Assign**. It is:

> the balance of all your on-budget accounts, minus the **Available** amounts of all your categories.

In plain terms: money you have that is not yet in any envelope. Receiving income (a positive transaction in an on-budget account) raises it. Assigning money to a category lowers it. When it is **negative**, the banner turns red: you have assigned more than your accounts hold, so reduce an assignment or add income.

:::note Ready to Assign follows the month you are viewing
Balanced computes every number "as of the end of the month you are viewing" and ignores anything dated later. Move to a later month with the arrows and the figure changes to include that month's activity.
:::

## The three columns

| Column | Meaning |
|---|---|
| **Assigned** | What you assigned to the category in the month you are viewing. This is an editable box. |
| **Activity** | The total of transactions in this category dated in the viewed month. Spending is negative; refunds make it less negative. Split transactions contribute their split lines. |
| **Available** | Everything ever assigned up to the end of this month plus all activity up to the end of this month. It is green when zero or above, red when negative. |

## Rollover

**Available** rolls forward from month to month automatically, nothing needs doing at the end of a month. If you assigned $200 for groceries and spent $150, the remaining $50 is still in Available next month. Overspending also rolls forward: a category that ends at -$30 starts the next month at -$30 and lowers Ready to Assign by that amount until you cover it by assigning more.

## Income categories

Categories in an **income group** have no Assigned or Available. They are listed in an **Income** section below the budget with the month's **Activity** (money received) and a group total. Money you receive counts toward Ready to Assign the moment it posts to an on-budget account; there is nothing to assign.

## What does and doesn't count

- **Transfers** between two on-budget accounts change nothing: the money stays in your on-budget pool.
- A transfer from an on-budget account to an **off-budget** account (for example a loan or investment) takes money out of the pool, so it lowers Ready to Assign. If you want such a payment to come out of a category envelope instead, enter it as a categorized expense in the on-budget account.
- **Off-budget** accounts never affect the envelope numbers. If a transaction in an off-budget account has a category (typed, imported or set by a rule), it keeps that category, but it is ignored here: it doesn't change Ready to Assign or any category's activity or balance, and it isn't in the spending report. Turning an account off budget has the same effect as if it had never been on the budget.
- Entries dated in the **future** aren't real transactions yet (they are one-time schedules), so they don't change the budget until they post. See [Future-dated entries](../register/future-dated-entries.md).

## Common mistakes

- **Ready to Assign doesn't match my bank.** Only on-budget accounts count. Check that each account's **On budget** setting is right and that its starting balance matches reality.
- **A category is red but I haven't spent anything.** Another month's overspending or a misplaced transaction is rolling forward. Open the category's transactions in the register and filter by category.
- **I assigned money to next month but Ready to Assign didn't change.** Figures only include months up to the one you are viewing. See above.
