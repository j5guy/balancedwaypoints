---
title: Tags
summary: Label transactions with free-form tags and let rules add them.
order: 52
---

# Tags

A tag is a short label such as `vacation` or `tax-deductible` you can attach to any transaction. Tags don't affect balances or the budget. They are visible as small badges in the register's **Tags** column and can be filtered there.

## Add tags to a transaction

- In the quick-add row, type into **Tags** (placeholder `tag, tag`). Separate several tags with commas.
- In the full form, use the **Tags** field the same way.
- In the register you can also click a transaction's **Tags** cell and edit it in place.

A tag you type that doesn't exist yet is created automatically. A tag name can be up to 40 characters and must be unique. Capitalization counts when a tag is created, so `Vacation` and `vacation` can end up as two different tags; pick one style and stick to it.

## Filter by tag

Type part of a tag name into the **Tags** filter box under the register's headings. See [Filter, sort and reorder](../register/filter-and-sort.md).

## Delete a tag

Deleting a tag removes it from every transaction and every schedule (including single-occurrence edits of a schedule) that carried it.

Renaming or deleting a tag also updates the [rules](../rules/conditions-and-actions.md) that add it: a rename changes the name in the rule, and deleting the tag removes the rule's **Add tag** action, so the old tag is not created again by the next import or bank sync.

## Tags from rules, schedules and imports

- A rule action **Add tag** adds a tag to matching transactions during import, bank sync or **Apply rules**. See [Conditions and actions](../rules/conditions-and-actions.md).
- Schedules carry tags to the transactions they post; see [Create a schedule](../schedules/create-a-schedule.md).

## Limits

There is no page for renaming or deleting tags; they are managed by typing them where you use them. Tags can't be placed on transfers.
