---
title: Create a rule
summary: Build, edit, turn off and delete rules on the Rules page.
order: 62
---

# Create a rule

1. Click **Rules** in the menu, then **Add rule**. The **New rule** form opens.
2. Enter a **Name**.
3. Set **Priority** (lower runs first; default 0).
4. Tick **Stop processing further rules on match** if matching this rule should end the evaluation.
5. Under **Conditions (all must match)** click **Add condition**, then choose a field, an operator and type a value. Add more conditions if needed; each has a **×** to remove it.
6. Under **Actions** click **Add action**, choose what to do, and pick or type the value. Add as many as you like.
7. Click **Save rule** (or **Cancel**).

A condition with an empty value and an action with an empty value are ignored when you save, so make sure both are filled in.

## Example

> **Name** Fresh Market → Groceries. **Condition** Payee **contains** `fresh market`. **Action** Set category to **Groceries**.

## The rules table

The list shows **Priority**, **Name**, **Conditions**, **Actions**, an **Active** checkbox and **Run**, **Edit** and **Delete** buttons. Type in the **Filter…** boxes above the table to narrow it as you type.

- **Active**: untick to switch a rule off without deleting it.
- **Run**: previews what this single rule would change on the account chosen under **Run rules now** (see [Run rules now](run-rules-now.md)). It works even on an inactive rule.
- **Edit**: loads the rule into the form, titled "Edit" plus its name.
- **Delete**: asks "Delete rule "X"?".

## Limits

Rules are saved per person. If you were given read-write access to someone's account, use the **Managing** drop-down to edit their rules; see [Share an account](../accounts/share-an-account.md#managing-someone-elses-categories-and-payees).
