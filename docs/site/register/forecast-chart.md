---
title: The Forecast chart
summary: A chart of this account's balance in the recent past and projected future, with low-balance warnings.
order: 55
---

# The Forecast chart

The **Forecast** card on a register draws the account's balance over time: a solid line for what has happened and a dashed line for what your schedules project. A vertical line marks **Today**. Hover over the chart to see each day's balance (projected points are labeled "(projected)"). Click **Hide** / **Show** on the card to collapse or expand it.

## What it uses

- The **past** part walks day by day back from today over the history window, working backwards from the real balance as of today (entries dated after today are not in it).
- The **future** part adds each upcoming scheduled occurrence, including transfers into the account, one-time entries and any occurrence changes you made, plus entries you already posted with a later date (a bill posted early, say), each on its own date.
- The window comes from your register [Table settings](table-settings.md): **Show history within** (default 3 months) and **Show upcoming within** (default 14 days). The chart uses those numbers even when the boxes are unticked.

## Low-balance warning

In the account's edit form (**✎ Account settings**):

- **Warning threshold (optional)**: when the projected balance would fall below this, the chart shades the area below the threshold, drops a marker where it first dips below, and lists each day as `⚠ Below $X on DATE — projected balance $Y`. Leave blank for no warning. Zero is a valid threshold, distinct from blank.
- **Warning color**: the color of the shading, markers and messages. Pick it with the color picker; only a plain `#rrggbb` color is accepted.
- **Forecast chart maximum (optional)**: caps the top of the chart so one large balance doesn't squash the rest. Points above the cap are drawn at the top edge, a note says how many were clipped, and hover still shows the real balance.
- **Show the Forecast chart expanded by default on this account's register**: whether it starts open.

The threshold is ignored for **Credit card**, **Loan** and **Other** accounts, where a negative balance is normal.

## Home and vehicle accounts

These show **Value History** instead: a line through each value you've entered. See [Home and vehicle accounts](../accounts/home-and-vehicle.md).

## Dashboard version

The same projection is available as a dashboard widget; see [Dashboard widgets](../dashboard/widgets.md#account-forecast).
