---
title: Filter, sort and reorder
summary: Narrow the register as you type, change the sort order and drag rows into your own order.
order: 49
---

# Filter, sort and reorder

## Filter

The row just under the column headings has a **Filter…** box for **Date**, **Payee**, **Category**, **Notes**, **Tags** and **Amount**. Type in one or more and the rows narrow instantly (it works on what is already loaded; nothing is re-fetched).

- Matching is "contains" and not case sensitive.
- **Date** matches the date as it is displayed (for example `3/14` finds March 14 in US format).
- **Amount** matches the number with two decimals, including the sign: `-45.00`, or just `45`.
- **Category** also matches the words `split` and `transfer`.
- Click **✕** at the end of the row to clear every filter.

While any filter is active you can't drag-reorder rows (the handle's tooltip says "Clear filters to reorder"). Upcoming rows aren't filtered.

## Sort

Open **⚙ Table settings** and choose **Sort by**:

- **Date, newest first** (the default)
- **Date, oldest first**
- **Manual (custom order)**

Transactions on the same date keep the order they were entered in (imported files keep the file's order). The setting is saved to your account and applies to every register. With "oldest first" the upcoming rows move to the bottom; otherwise they are at the top.

## Reorder by dragging

Drag a row by its **⠿** handle to put it where you want, for example to line a register up with your bank's order within a day. Dropping saves the order, and the first time you do it **Sort by** switches to **Manual** so your arrangement sticks. In manual mode the **Balance** column is recalculated from the order you see, top to bottom.

New transactions in manual mode are slotted in by their date relative to the existing order. Editing a transaction without changing its date leaves it where you put it; changing its date moves it to the place that date belongs.

## Limit how far back the register loads

See [Table settings](table-settings.md#limit-how-far-back-it-loads) to load only the last few days, months or years.
