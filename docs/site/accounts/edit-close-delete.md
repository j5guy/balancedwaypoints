---
title: Edit, close and delete an account
summary: Change an account's details, close it, delete it, or force-delete a closed account with all its history.
order: 33
---

# Edit, close and delete an account

## Edit

1. On **Accounts** click **✎** on the account's row. (You can also click **✎ Account settings** at the top of the account's register.)
2. The form opens titled **Edit** plus the account name, with the same fields as [Add an account](add-an-account.md) plus a **Closed** checkbox.
3. Change what you need and click **Save**.

Only the owner of an account can edit it. People you've shared it with can't rename, close or delete it.

## Close

Tick **Closed** in the edit form and save. A closed account keeps its history and still counts in net worth, but is marked **(closed)** in the list and is left out of the account pickers used when running rules and for dashboard widgets. Closing is the safe alternative to deleting.

Closing also stops money moving through the account:

- Every schedule on the account, transferring to or from it, or drafting autopay from it is paused. It posts nothing, sends no reminders and drops out of the register's upcoming rows. The [Schedules](../schedules/create-a-schedule.md) list shows it as **paused (account closed)**.
- A [bank-synced](../import-sync/bank-sync-simplefin.md) account stops syncing.

To resume a schedule, reopen the account (untick **Closed**), then edit the schedule: check the **Next date**, tick **Auto-enter** again if you want it, and click **Save**. If the next date is in the past and auto-enter is on, the missed occurrences are posted. You can also point the schedule at an open account instead.

A reopened bank-synced account picks up only the usual last few days, so [import a file](../import-sync/index.md) for anything that happened while it was closed.

## Delete

1. Click **🗑** on the account's row.
2. In the **Delete account** window, read the warning and type the account's exact name to confirm.
3. Click **Delete account**.

Deleting an account also ends any [sharing](share-an-account.md) of it. You can only delete an account that has **no transactions at all** (including transfer entries that point at it). Otherwise you'll see "Account has transactions and cannot be deleted — close it instead".

## Force delete a closed account

If you really want an account and all of its history gone:

1. **Close** the account first (tick **Closed**, save).
2. Click **🗑**, type the account's name.
3. Because the account is closed, the window also shows **Force delete — remove account and all its records**. Click it.

This **permanently** removes the account, **every transaction posted to it** (including the other half of any transfer, so balances in your other accounts change) and every schedule on it, and ends any sharing of it. A schedule on another account that transfers to the deleted account, or pays automatically from it, is switched off (it stays in your schedules, without the deleted account, for you to review). A Stripe connection that sends payouts to the account keeps working but loses its payout account until you choose another one. It cannot be undone, so [download your data](../account/backups.md#download-my-data) or take a backup first.

:::warning Check transfers first
Transfers are stored as a pair. Force-deleting an account removes the matching entry in the other account, so that account's balance changes too.
:::
