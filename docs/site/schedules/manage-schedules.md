---
title: Edit, turn off and delete a schedule
summary: Change a schedule's settings, toggle auto-enter, and remove a schedule.
order: 80
---

# Edit, turn off and delete a schedule

## Edit

Click **Edit** on the schedule's row. The form opens titled `Edit` plus the name with every field filled in. Change what you need and click **Save**. If you change the repeat rule, **Next date** is re-snapped to match it.

Changing a schedule's settings affects future occurrences and any per-occurrence edits you made before are kept.

## Toggle auto-enter

Use the **Auto-enter** checkbox in the table. It saves immediately.

## Delete

Click **🗑** and confirm **Delete schedule "X"?** The schedule and its future occurrences go away; transactions it already posted stay.

## Schedules can end themselves

A schedule with an **End date** is switched off once its next date passes that date, or once you delete an occurrence and every one after it, and a one-time schedule completes after its single occurrence. A switched-off recurring schedule is marked **ended** in the list; giving it a later end date (or removing the end date) switches it back on. Deleted occurrences stay deleted. All of these stay in the database; completed one-time schedules can be shown with **Show completed one-time schedules (archive)**.

## Managing someone else's schedules

With a **Managing** drop-down (read-write sharing), you see and edit only the schedules on accounts you have read-write access to. See [Share an account](../accounts/share-an-account.md#managing-someone-elses-categories-and-payees).
