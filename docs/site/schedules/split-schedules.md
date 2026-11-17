---
title: Split schedules
summary: Schedule a bill that spans several categories, and adjust the amounts each month.
order: 77
---

# Split schedules

A split schedule posts a split transaction, with one line per category (and, in Business mode, per project).

1. On the schedule form click **Split into categories**.
2. For each line pick a category, enter the amount and optional note, and click **Add split line** for more. The button now reads **Remove the split**, which switches back to a single category.
3. The line amounts must add up to the schedule's **Amount**, with the same sign ("Split amounts must add up to the schedule total"). This is checked every time you save, so changing the **Amount** means changing the lines to match; the form tells you how much is left to assign (or over). Removing the split lets the amount change on its own.

If an older version left a split schedule whose lines don't add up to its amount, it no longer posts by itself: it turns into a reminder (auto-enter off) and shows in the register's upcoming rows, and **Post transaction** is refused with "This occurrence's split lines don't add up to its amount". Edit the schedule so they add up, then turn **Auto-enter** back on. Transactions it already posted are not changed.
4. **Save**.

**Tip for a bill that varies:** a monthly invoice that covers several services (hosting, for example) can be one schedule with a line per service. Each month, before the occurrence posts, edit the schedule's line amounts (and the total) to match the invoice.

An individual occurrence of a split schedule can be deleted from the register, but its amounts can't be edited there; change the schedule itself. See [Edit, skip or post one occurrence](edit-one-occurrence.md).
