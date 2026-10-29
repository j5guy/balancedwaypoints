---
title: Record a payment on an invoice
summary: Note money received against an invoice and optionally pair it with the deposit already in your register.
order: 125
---

# Record a payment on an invoice

Payments can be recorded on a **sent** invoice that still has a balance.

1. Open the invoice. In **Payments**, under **Record a payment**, set the **Date**, **Amount** and **Method** (**Check**, **ACH / bank transfer**, **Card**, **Cash**, **Other**).
2. Optionally pick the deposit it arrived as under **Matching deposit in your register**. The list shows deposits in the invoice's entity's accounts (any account if the invoice has no entity), the closest to the balance first, with what is left on each. Picking one fills the date and amount.
3. Click **Record payment**.

"This only records the payment on the invoice. It never adds or changes anything in a register." The deposit is already in your register (typed in, imported or synced) and in your Business reports; linking it just stops it being counted twice. Choose **No match (record on this invoice only)** if there is no deposit yet.

## Rules

- You can't record more than the **balance due**, or more than what is left on a chosen deposit (one deposit can cover several invoices as long as the total stays within it).
- This holds even if two payments are recorded at the same moment (a double click, two tabs): the second is refused as more than the balance due or what is left on the deposit. If you void or edit an invoice just as a payment is recorded, Balanced asks you to reload and try again.
- Only positive, non-transfer deposits can be matched.
- The table shows each payment's **Date**, **Method**, **Matched deposit** and **Amount**. **Remove** takes one off ("Any matched register deposit is not changed"). If a matched deposit is later deleted, it reads **Deposit was deleted**.

When the payments cover the total, the status becomes **Paid**.
