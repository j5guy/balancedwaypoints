---
title: Import Stripe activity
summary: Connect Stripe with a read-only key to import charges, fees, refunds and payouts, with payouts paired to bank deposits.
order: 126
---

# Import Stripe activity

Balanced can read your Stripe balance activity (read-only) every few hours and enter it in a Balanced account that mirrors your Stripe balance. It never changes anything in Stripe.

## What gets imported

- Each **charge** as income at its **full amount**.
- Stripe's **fee** on it as a separate expense (payee **Stripe**).
- **Refunds** and **disputes** as negative entries.
- Each **payout** as a **transfer** from the Stripe account to your bank account, so the bank deposit isn't counted as income a second time.

Only **USD** is supported; anything else is skipped with a warning.

## Connect

1. In the Stripe dashboard go to **Developers > API keys > Create restricted key** and give it **Read** access to **Balance**, **Charges and Refunds**, and **Payouts**, and nothing else.
2. In Balanced open **Business > Stripe** and click **Connect Stripe**.
3. Paste the **Restricted API key** (it starts `rk_live_` or `rk_test_`). A full secret key (`sk_...`) is refused, and the key is checked with Stripe before it is saved. It is stored encrypted.
4. Choose a **Name** and the **Account that mirrors your Stripe balance** (an existing one, or **Create a new account for it** with a **New account name**; new ones are created off budget). Optionally set an **Entity** for a new account.
5. Choose **Payouts go to (your bank account)**, which must be a different account from the one that mirrors your Stripe balance (Balanced refuses to save the same account for both), and optional **Category for sales** and **Category for Stripe fees** (your rules still win).
6. Tick or untick **My bank account's deposits are imported separately (bank sync, CSV or typed in)**:
   - Ticked: each payout waits for the matching deposit already in your bank account (same amount, within a day before to a week after the payout) and the two are paired as a transfer.
   - Unticked: nothing else records the deposit, so the sync adds the bank-side deposit itself.
7. Click **Save**.

If you later delete the account that payouts go to, the connection's payout account is cleared and its sync message reads "The payout account no longer exists, so payouts were not paired. Choose another one." Pick a new one under **Payouts go to** and the waiting payouts are paired on the next sync.

## Syncing

Balanced imports every **4 hours** and when the server starts. The first sync goes back 90 days; later ones overlap by 7 days and skip what's already imported (each entry keeps its Stripe id). Click **Sync now** on the connection for an immediate run. Only one sync runs per connection at a time: if one is already going, **Sync now** shows that run's result instead of starting another, and each entry is stored once even if two syncs overlap. The connection shows the last sync time and status. A payout with no matching bank deposit after 10 days produces a warning.

Use **Edit** to change settings (leave the key blank to keep it) and **Disconnect** to stop syncing; everything already imported stays in your register.

Because the Stripe account is a business account, its charges also appear as deposits you can match to invoice payments.
