---
title: Key concepts
summary: The ideas and vocabulary behind Balanced Waypoints, in plain language.
order: 12
---

# Key concepts

## Envelope budgeting

Balanced Waypoints uses the envelope method. Every dollar you have is **assigned** to a category (an "envelope") before you spend it. When you spend, the money comes out of that category's envelope. If an envelope is empty, either move money into it from another one or accept that you've overspent.

## Ready to Assign

**Ready to Assign** is the money in your on-budget accounts that hasn't been given a job yet. Money you receive (income) lands here automatically. Assigning it to categories lowers it; the goal is $0.00. If it shows a negative number, you have assigned more than you actually have. See [Reading the budget](../budget/read-the-budget.md).

## Categories and groups

A **category** is an envelope (Rent, Groceries). A **category group** is a heading that organizes categories (Bills, Everyday). An **income group** holds categories for money coming in (Paycheck); income categories are never assigned money.

## Assigned, Activity and Available

For each category and month the Budget page shows three numbers:

- **Assigned**: what you put in the envelope this month.
- **Activity**: what you spent (or received) in this month.
- **Available**: what is left, including anything that rolled over from earlier months.

## Accounts: on budget and off budget

An **account** is a place money lives. **On-budget** accounts (checking, savings, cash, credit cards) are part of envelope budgeting: their balances feed Ready to Assign. **Off-budget** (tracking) accounts, such as investments, loans, a house or a car, show a balance and count toward net worth, but stay out of the envelope math.

## Register and transactions

Each account has a **register**: its list of **transactions**. Amounts are signed: negative is money out, positive is money in. A running **Balance** column shows what the account held after each row.

## Payees

A **payee** is who you paid or who paid you. A payee can also store contact details for your own reference. Payees are created automatically as you type them. See [Payees](../payees-tags/payees.md).

## Splits

A **split** divides one transaction across several categories, for example a store receipt that is part groceries and part household. See [Split transactions](../register/split-transactions.md).

## Transfers

A **transfer** moves money between two of your own accounts. It is stored as two linked transactions (one out, one in), isn't counted as spending or income, and has no category. See [Transfers](../register/transfers.md).

## Cleared, pending and reconciled

Each transaction is **pending** (✕), **cleared** (✓) or **reconciled** (🔒). Reconciling means you checked it against a bank statement and locked it in. See [Cleared and pending](../register/cleared-and-pending.md) and [Reconcile an account](../register/reconcile.md).

## Tags

**Tags** are free-form labels you can attach to transactions. They are created as you type them. See [Tags](../payees-tags/tags.md).

## Rules

A **rule** matches new transactions (by payee, notes or amount) and suggests a category, a new payee name, a tag (or a project in Business mode). Rules run during imports and bank sync, and when you ask for them. See [Rules](../rules/index.md).

## Schedules

A **schedule** is a recurring (or one-time) bill, paycheck or transfer. It can either remind you or post itself automatically. See [Schedules](../schedules/index.md).

## Everyone has their own data

Every person on a Balanced server has a separate set of accounts, categories, budgets and so on. Nothing is shared unless you [share an account](../accounts/share-an-account.md) with someone. Sensitive text (payee names and details, notes) is encrypted before it is stored.

## Amounts and currency

Balanced stores every amount as a whole number of cents and displays it with a currency symbol, `$` by default. An administrator can change the symbol with the `CURRENCY_SYMBOL` setting; it is only a label (there is no conversion or multi-currency support).
