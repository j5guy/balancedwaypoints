---
title: Conditions and actions
summary: Every field, operator and action a rule can use.
order: 63
---

# Conditions and actions

## Condition fields

| Field | What it looks at |
|---|---|
| **Payee** | The payee name (after any earlier rule renamed it). |
| **Notes** | The transaction's notes text. For imports this is the memo. |
| **Amount (cents)** | The signed amount **in cents**. Spending is negative: a $45.00 purchase is `-4500`. |

## Operators

| Operator | Works with | Meaning |
|---|---|---|
| **contains** | Payee, Notes | The text appears anywhere. |
| **equals** | Payee, Notes, Amount | The whole value matches exactly. |
| **starts with** | Payee, Notes | The text matches the beginning. |
| **greater than** | Amount | Signed amount is larger (`-1000` is greater than `-4500`). |
| **less than** | Amount | Signed amount is smaller. |

Only equals, greater than and less than work with **Amount (cents)**; contains and starts with never match an amount. Text operators ignore case.

:::tip Amount tip
To match "spending over $100", the condition is **Amount (cents)** **less than** `-10000`, because larger spending is a more negative number.
:::

## Actions

| Action | Value | Effect |
|---|---|---|
| **Set category to** | Pick a category | Suggests that category. It must be one of your own categories, or the rule is refused when you save it. |
| **Rename payee to** | Type a name | Replaces the payee with that name (created if new). |
| **Add tag** | Type a tag name (at most 40 characters) | Adds the tag (created if new). Renaming that tag on the Tags page renames it here too; deleting the tag removes this action. |
| **Set project to** | Pick a project | Business mode only. Suggests that project. |

Several actions can be on one rule. If more than one rule sets a category or a payee, the last matching rule wins; see [How rules work](how-rules-work.md#priority).

## Deleting things a rule refers to

If you delete a category through **Clean up categories**, rule actions that set it are updated or removed. Deleting a project removes it from rule actions that used it. Deleting a category from the Budget page's trash button does not touch rules, so a rule may keep pointing at a category that no longer exists; edit or delete such a rule.
