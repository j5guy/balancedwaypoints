---
title: Reconcile an account
summary: Match the register to a bank statement and lock in the transactions that agree.
order: 47
---

# Reconcile an account

Reconciling proves your register matches your bank. You tick off the transactions on a statement until the numbers agree, then lock them.

## Reconcile

1. Open the account's register and click **✓ Reconcile**.
2. Enter the **Statement date** (the last day on your statement) and the **Statement ending balance**.
3. Click **Start**.
4. Under **Check off everything that actually appears on your statement**, tick each transaction on your statement. Cleared transactions start ticked; pending ones start unticked. The list shows every transaction dated up to and including the statement date that isn't already reconciled.
5. Watch the summary line: **Starting balance** + **Checked total** = **New balance**, compared with **Statement balance**. The **Difference** turns green at zero.
6. When the difference is 0, click **Finish reconciling**.

The ticked transactions become reconciled (🔒), and the account remembers the statement date and balance as its **Last reconciled** checkpoint. Next time, **Starting balance** is that checkpoint.

Click **Back** to change the date or balance, or **Cancel** to leave without changes.

## If it doesn't balance

**Finish reconciling** stays disabled until the difference is exactly zero and at least one transaction is ticked. Typical causes:

- A transaction on the statement isn't in the register yet: add it, then start again.
- A register amount is wrong: fix it and start again.
- Wrong **Starting balance**: the first time, it is the account's opening balance. Make sure that matches too.
- A transaction dated after the statement date is ticked. Those aren't listed; only up to and including the statement date.

## Unreconcile

Click a transaction's 🔒 and confirm. It returns to cleared and the checkpoint balance is lowered by its amount.

A reconciled transaction is protected: you can't change its amount or date, move it to another account, convert it to a transfer or delete it until you unreconcile it ("This transaction is reconciled. Unreconcile it first..."). For a transfer, that applies when either side is reconciled. You can still edit its payee, category, tags and notes.

## Who can reconcile

The account's owner, and anyone with **read-write** access. Not available on home and vehicle accounts.

## If you see "reconciled in another window"

The same account was reconciled (or one of the selected transactions changed) from another tab or device while you were working. Nothing is applied twice and nothing from your attempt is kept. Reload the page and start the session again.
