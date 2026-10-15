---
title: Clean up categories
summary: Merge categories that have the same name and bulk-delete categories that were never used.
order: 25
---

# Clean up categories

Open **Budget** and click **Clean up categories**. The **Clean Up Categories** page has two tools. Use **← Back to Budget** to return.

## Duplicate categories

Lists categories with the same name, even when they sit in different groups. This often happens after imports create categories on the fly.

1. Find the set you want to tidy. Each choice reads `Name — Group — used N times`.
2. Select the one to **keep** (the first is preselected).
3. Click **Merge into selected**.

All of the other categories in that set are folded into the one you kept: their transactions (including split lines), assigned budget amounts (added together month by month), payee default categories, rule actions that set a category and dashboard pie-chart category selections all move over, and then the other categories are deleted. If nothing is duplicated the page says **No duplicate categories found.**

:::note Not updated by a merge
Schedules, Stripe defaults and invoice lines are updated too. (Schedule split lines can't be left without a category, so deleting an unused category leaves those alone.)
:::

## Unused categories

Lists categories that have never had a transaction (direct or split).

1. Tick the categories to remove, or use **Select all** / **Deselect all**.
2. Click **Delete selected**.
3. In **Delete categories** check the list and click **Delete** (or **Cancel**). This cannot be undone.

Deleting an unused category also clears it from any payee default, rule action, assigned budget and dashboard chart selection that still pointed at it. If a category turned out to be in use by the time you confirmed, it is skipped and you'll see how many were deleted and how many were skipped.
