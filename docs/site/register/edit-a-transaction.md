---
title: Edit or delete a transaction
summary: Change a transaction in place, in the full form, or delete it.
order: 43
---

# Edit or delete a transaction

## Edit in place

Click a **Date**, **Payee**, **Category**, **Notes**, **Tags** or **Amount** cell. It turns into an input.

- Press **Enter** (or click away) to save.
- Press **Esc** to cancel.

Typing a payee or tag that doesn't exist creates it. A category must already exist (use the full form to create one). The category cell of a split transaction and every cell of a transfer can't be edited this way: you'll see "This transaction uses split categories — use the full form (✎) to edit them." or "Transfers can't be edited directly — delete and recreate the transfer instead." (A transfer's date, amount and notes can still be changed in the full form; see [Transfers](transfers.md#edit-a-transfer).)

## Edit in the full form

Click **✎** on the row. The card is titled **Edit transaction** (or **Edit transfer**). Change anything, including splits, then click **Save transaction**. **Cancel edit** discards changes. From here you can also:

- **Convert to transfer** (for a normal, unsplit transaction). See [Transfers](transfers.md#convert-an-entry-to-a-transfer).
- **📅 Create schedule from this** and **📋 Create rule from this**. See [Create a schedule or a rule from a transaction](create-schedule-or-rule.md).

You can't turn an existing transaction into a transfer by ticking the checkbox ("Can't turn an existing transaction into a transfer — delete it and create the transfer fresh instead"); use **Convert to transfer**.

A transaction that is **reconciled** (🔒) can still be edited, but its cleared status can only be changed with the unreconcile action. Editing a reconciled amount changes your balance, so your next reconcile will show a difference.

## Delete

Click **🗑** on the row and confirm **Delete this transaction?**. Deleting one side of a **transfer** deletes **both** sides.

Deleting a transaction that came from a schedule does not delete the schedule; its next occurrence still arrives.

## Common mistakes

- **Editing the wrong side of a transfer.** Edits apply to both sides, which is usually what you want.
- **Expecting an undo.** There isn't one. Re-enter the transaction, or restore a backup.
