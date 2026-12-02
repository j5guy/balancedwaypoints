---
title: Plan report and CSV export
summary: A printable report of one plan, a comparison or every plan, and spreadsheet files of a plan or all of them.
order: 89
---

# Plan report and CSV export

Both are built from the plans exactly as saved. Anything you are still typing is saved first, so the report and the file never lag behind what you see.

## The report

Click **Report** on the Plan page. It opens for the tab you were on, and a **Show** menu at the top switches between:

- **Any single plan.**
- **Compare plans**, the same side-by-side view as the [Compare tab](compare-plans.md), with a sentence on which plan leaves the most.
- **All plans**: the comparison first, then the full report of every plan, each starting on its own printed page.

A report for one plan has:

- **A summary.** A sentence saying whether income covers transfers and expenses and by how much, then a table of income, transfers, expenses and what is left for every period from daily to yearly, plus the share of income that is committed. If the plan is short, it says how much you would need to cut from transfers and expenses (as a percentage), or earn, to close the gap.
- **Where the money goes.** Every transfer and expense that counts, largest first, with its amount, its cost per period and per year, and its share of income with a small bar. This is the quickest way to see where an adjustment matters most.
- **By how often it is paid.** What transfers and expenses come to when grouped by how often they repeat (weekly, monthly, quarterly and so on).
- **Not counted.** Lines switched off on the Plan page, so you can see what they would add back.

The **Daily** to **Yearly** buttons choose the period used for the per-period figures and the shares. Balanced remembers the choice, and it is shared with the Plan page.

Click **Print or save as PDF** to print, or to save a PDF using your browser's print dialog (choose "Save as PDF" as the printer). The menu, buttons and comparison controls are left off the printed page.

## Export CSV

**Export CSV** downloads a spreadsheet file that opens in Excel, Google Sheets, LibreOffice and similar programs:

- On a plan's tab it exports **that plan**, as `balancedwaypoints-plan-<name>-<date>.csv`.
- On the **Compare** tab, or with **Export all plans**, it exports **every plan** in one file, as `balancedwaypoints-plans-<date>.csv`.
- On the report page the button follows what you are showing: one plan, or all plans for the comparison and all-plans views.

A plan follows the layout of a budget worksheet:

1. A **Plan:** row with the plan's name.
2. An **Income:** block, a **Transfers:** block and an **Expenses:** block. Each has a header row (Name, Amount, Frequency, Daily, Weekly, Bi-Weekly, Monthly, Quarterly, Yearly, Counted), one row per line, and a **Total** row.
3. A **Left over** block: income less transfers and expenses for each period.

The all-plans file has each plan in that layout one after another, then a **Comparison:** block with one row per plan and period (Plan, Period, Income, Transfers, Expenses, Left over, Share of income committed), which is easy to turn into a pivot table or chart.

Amounts are plain numbers with two decimals, with no currency symbol, so a spreadsheet can add them up. A line you switched off is still listed with **Counted** set to **No**, and is left out of the totals, as on the page. A suggestion you turned down is not included. Names that begin with `=`, `+`, `-` or `@` get a single quote in front, so a spreadsheet shows them as text instead of running them as a formula.

If you are managing someone else's plans with the **Managing** menu, the report and the files are for their plans.
