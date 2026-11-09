---
title: Category groups and categories
summary: Add, reorder and delete category groups and categories, including income groups.
order: 23
---

# Category groups and categories

A **category group** is a heading (Bills, Everyday, Savings goals). A **category** is an envelope inside a group (Rent, Groceries). Names must be unique within their scope: you can't have two groups of the same name and kind, or two categories with the same name in one group.

## Add a category group

1. On the **Budget** page click **Add category group**.
2. Type the **Group name**.
3. Tick **Income group (excluded from budgeting)** if this group will hold money-in categories such as Paycheck. Leave it unticked for spending.
4. Click **Save** (or **Cancel**).

## Add a category

1. On the group's heading click **+ category**.
2. Type the category name in the prompt and confirm.

The new category appears at the bottom of the group. A category can only belong to one of your own groups, and its name can't be blank. Categories can also be created on the fly from the register, the Schedules form or a CSV import (see the pages for those features); they land in the group you pick there.

## Reorder

Drag a category (or a whole group) by its **⠿** handle. The order saves automatically. Reordering isn't available for income groups, and is hidden while you are managing another person's structure.

## Delete a category

1. Click the **🗑** next to the category's name.
2. In **Delete category**, choose **Move existing transactions to** another category, or **— no category —** to leave those transactions uncategorized.
3. Type the category's exact name to confirm, then click **Delete category**.

Notes:

- Transactions that use the category in a **split** can't be left without a category. If any exist and you chose "no category", you'll see the message to pick a replacement category.
- When you move the transactions to another category, the assigned amounts move with them: each month's amount is added to the other category's own, so Ready to Assign and your total budget don't change. Payee defaults, rules, schedules, Stripe categories, invoice lines and dashboard chart selections that pointed at the category are switched to the other category too. This is the same as merging in [Clean up categories](clean-up-categories.md).
- If you choose **— no category —**, the category's assigned amounts are deleted with it (the money left in it goes back to Ready to Assign), and payee defaults and rules that pointed at it are cleared.

## Delete a group

Click **🗑** on the group heading and confirm. A group can only be deleted when it is **empty**; otherwise you'll see "Category group still has categories in it and cannot be deleted". Move or delete its categories first.

## Rename

Balanced has no rename button for groups or categories. To rename a category, create a new one with the right name, delete the old one while moving its transactions to the new one (the assigned amounts, payee defaults and rules move with them), or use [Clean up categories](clean-up-categories.md) to merge the old one into the new one.

## Archived categories

Categories can be flagged as archived (they are then hidden from category pickers), but the web interface has no archive button; archived categories only show up in the cleanup tool, reports and imports. Most people never need this.
