---
title: Transfers between accounts
summary: Move money between two of your own accounts, in either direction, and fix a mistaken entry.
order: 45
---

# Transfers between accounts

A transfer moves money between two of **your own** accounts. It is stored as two linked entries, one out of one account and one into the other. Transfers don't count as spending or income in reports, have no category, and are automatically **cleared**.

## Create a transfer

1. In the register of one of the two accounts open the full form (**⛶** in the quick-add row).
2. Enter the **Date**, the **Amount** (enter it positive; Balanced applies the right sign to each side) and any **Notes**.
3. Tick **This is a transfer to or from another account**.
4. Choose a **Direction**:
   - **To another account**: money leaves this account. The label reads **Transfer to**.
   - **From another account**: money comes into this account. The label reads **Transfer from**.
5. Pick the other account in the **Transfer to** / **Transfer from** drop-down.
6. Click **Save transaction**.

The matching entry appears in the other account's register straight away. In the register a transfer shows **Transfer** as its category and, if you open it, the other account's name.

Both accounts must belong to the same person. You can't create transfers in an account that someone else shared with you.

If the date is in the future, the transfer is saved as a one-time schedule instead; see [Future-dated entries](future-dated-entries.md).

## Edit a transfer

Click **✎** on either entry. The card is **Edit transfer**. (An [autopay](../schedules/autopay.md) bill drafted from another account is linked the same way; changing its amount also rescales its split lines, if it has any.) You can change the **Date**, **Amount**, **Notes** and **Cleared** state. A banner warns "This is a transfer — date, amount, and notes changes apply to BOTH sides of it." You can't change the accounts, payee, category or tags. To use different accounts, delete the transfer and make a new one.

## Convert an entry to a transfer

If you entered a transfer as an ordinary purchase (or an import brought it in as one):

1. Click **✎** on the entry. (Split transactions can't be converted; remove the split first.)
2. Click **Convert to transfer**.
3. Choose the other account under **Transfer to**. The text explains: "Deletes this entry and replaces it with a transfer pair — same date/amount/notes, linked to the account you pick here."
4. Click **Confirm** and accept the prompt, or **Cancel**.

The original entry is deleted and a linked pair created with the same date, amount and notes (the payee, category and tags are not kept). A negative entry becomes money leaving this account; a positive one becomes money arriving.

If both of a transfer's sides were imported separately from bank files, see the [command-line tool](../administering/command-line-tools.md) `convertToTransfers.js`, which can pair them in bulk.

## Delete a transfer

Click **🗑** on either side. Both entries are deleted.

## Common mistakes

- **Counting a transfer as spending.** If a credit card payment was entered as a categorized expense from checking, convert it to a transfer to the card.
- **Transfers to off-budget accounts.** Money moved to an off-budget account (a loan) leaves your budget pool and lowers Ready to Assign. See [Reading the budget](../budget/read-the-budget.md#what-does-and-doesnt-count).
