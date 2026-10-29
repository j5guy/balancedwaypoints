---
title: Bank sync with SimpleFIN
summary: Connect a SimpleFIN bridge so new transactions arrive automatically every few hours.
order: 84
---

# Bank sync with SimpleFIN

[SimpleFIN](https://www.simplefin.org) is a service that exposes your bank accounts through a simple read-only connection. Balanced can use it to import new transactions automatically instead of you uploading files. It is entirely optional.

## Before you start

You need a SimpleFIN Bridge account (or another provider that issues SimpleFIN setup tokens) connected to your bank, and a **setup token** from it. A setup token can be claimed once only.

## Connect

1. Click **My Account**, then **Bank Sync**.
2. Paste the **Setup token** and optionally a **Label** (for example "Chase"; the default is "Bank connection").
3. Click **Connect**. Balanced exchanges the token for a permanent access link, stores it encrypted, and shows **Link accounts**.

## Link accounts

For each bank account SimpleFIN can see, the **Link accounts** table shows the **Remote account** and its **Balance**. Choose in **Link to**:

- **Create new account: "Name"** (uses the bank's account name),
- **Create new account with a custom name…**, or
- one of your existing accounts.

For a new account also pick a **Type** (Checking, Savings, Credit card, Cash, Loan under Accounts; Investment, Home, Vehicle under Assets; Other) and whether it is **On budget**. Click **Link**. A bank account can be linked to only one account, and a linked account stays on its bank account until you unlink it; Balanced answers with a message if you try otherwise (linking two accounts to one bank account would import every transaction into both). Linked accounts show "Linked to …" with an **Unlink** button. Click **Done** to close the panel, and **Manage accounts** on a connection to reopen it.

## What syncs

- Balanced syncs **every 4 hours** and whenever the server starts, and you can sync any time with **Sync now** (on **My Account > Bank Sync**), **🔄 Sync All** (Accounts page), **🔄 Sync Now** (a register) or the **🔄** button on an account row, which syncs just that account.
- Only one sync runs per connection at a time. If you press a sync button while one is already running, Balanced says so (or, for **Sync now** and **Sync All**, shows the running sync's result) instead of starting a second one; wait a moment and try again.
- The first sync goes back **90 days**; after that each sync looks back 7 days and skips what it already has (see [Duplicates](duplicates-and-rules.md)).
- Your [rules](../rules/index.md) run on each new transaction.
- Transactions the bank reports as **pending** arrive pending (✕); the rest arrive cleared. A pending item stays pending even after the bank posts it; click its mark when it clears.
- If you link a brand-new empty account (starting balance 0, no transactions), Balanced sets its **Starting balance** so that the register balance matches the bank's reported balance after the first import.

The connection table shows **Last sync** and **Status**: **✓ ok**, **✓ ok (with warnings)** or **⚠ error**. Hover a status for the message, for example an account the bank no longer returns.

## Disconnect or unlink

- **Disconnect** removes the connection: linked accounts stop syncing but keep their history.
- **Unlink** on one account opens a window with three choices: **Unlink only — keep it, transaction history stays**, **Unlink and close the account — history stays**, or **Unlink, close, and permanently delete — removes its transaction history too**. The last one also deletes the account's schedules and the other half of any transfers.
- The 🔌 button on an account row also stops syncing that one account.

## Tips

- A synced account is a normal account: you can still add transactions, reconcile and so on.
- Bank sync only works for accounts you own, not accounts shared with you.
- Your SimpleFIN access link is stored encrypted under your own key. See [Data encryption](../administering/data-encryption.md).

## Troubleshooting

- **"Couldn't claim setup token... may have already been used".** Generate a new token.
- **"Setup token did not decode to a valid claim URL".** Paste the whole token with no spaces.
- **"That bank account is already linked to …" or "… is already linked to a different bank account".** See [Link accounts](#link-accounts): unlink the other account (the 🔌 button on the Accounts page) first.
- **A transaction appears twice in an account.** Before v1.5.16 two syncs that overlapped, or two accounts linked to one bank account, could do this. Delete the extra rows in the register; it can't happen again.
- **Sync shows an error.** Check the message under the status. A temporary bridge outage fixes itself at the next sync.
- **"The address must start with https://" or "That address points to a private or internal network".** Balanced only talks to public `https` addresses for bank sync, so a setup token can't be used to make the server reach machines on its own network. Use a token from a public SimpleFIN bridge. If you really run your own bridge on a private network, an administrator can set `ALLOW_PRIVATE_OUTBOUND=true` (see [Environment variables](../administering/environment-variables.md)).
