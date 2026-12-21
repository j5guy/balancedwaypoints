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

Drag a row by its **⠿** handle to put it where you want, for example to line a register up with your bank's order within a day. Dropping saves the order, and the first time you do it **Sort by** switches to **Manual** so your arrangement sticks. Manual order always shows the newest at the top, and the **Balance** column is recalculated from that order.

If you drag while sorted **oldest first**, the register switches to Manual and turns over to newest first. Your arrangement is kept: the row you dropped just below another (later, in oldest first) now sits just above it.

Before version 1.11.5, dragging while sorted oldest first saved the order upside down and left the running balances wrong. To fix that, turn the history limit off, set **Sort by** to **Newest first**, then drag any row and drag it back. Then check the order of rows that share a date.

If your register [only loads recent history](table-settings.md#limit-how-far-back-it-loads), dragging rearranges the loaded rows and leaves older ones where they are.

Before version 1.11.3, dragging with limited history could put all the older transactions above the recent ones. To fix that, turn the history limit off, set **Sort by** to **Newest first**, then drag any row and drag it back.

New transactions in manual mode are slotted in by their date relative to the existing order. Editing a transaction without changing its date leaves it where you put it; changing its date moves it to the place that date belongs.

## Limit how far back the register loads

See [Table settings](table-settings.md#limit-how-far-back-it-loads) to load only the last few days, months or years.
