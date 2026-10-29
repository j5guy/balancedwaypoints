---
title: Cleared, pending and reconciled
summary: What the ✓, ✕ and 🔒 marks mean and how to change them.
order: 46
---

# Cleared, pending and reconciled

Every transaction has one of three states, shown in the last column of the register:

| Mark | State | Meaning |
|---|---|---|
| **✕** | Pending | Entered, but not yet seen at your bank. |
| **✓** | Cleared | It has posted at your bank. |
| **🔒** | Reconciled | You checked it against a statement and locked it in. |

The state never changes your balance or the budget; it is for your own bookkeeping and for [reconciling](reconcile.md).

## Change it

- Click the mark to toggle between **pending** and **cleared**.
- A **transfer** is cleared automatically, so its mark can't be toggled (the tooltip says so).
- A transaction becomes reconciled only through [Reconcile](reconcile.md); it can't be set to reconciled by adding or editing it (this includes API requests).
- Click a **🔒** and confirm to **unreconcile**. The transaction becomes cleared and will show up as a candidate the next time you reconcile. You must do this before changing a reconciled transaction's amount or date or deleting it.

New transactions entered in the quick-add row start cleared (the box is ticked); in the full form they start pending. Transactions from imports and bank sync start cleared, except bank-synced items the bank marks as pending.

:::note Pending bank items don't update
A pending transaction imported by bank sync keeps its pending mark even after the bank posts it. Click the mark yourself when you see it cleared.
:::
