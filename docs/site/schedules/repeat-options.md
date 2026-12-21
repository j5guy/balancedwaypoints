---
title: Repeat options
summary: Fixed intervals, "the 2nd and last Wednesday", "the 15th" and "last day of the month", plus one-time.
order: 73
---

# Repeat options

The **Repeats** drop-down on the schedule form has four choices.

## Every fixed interval

Choose **Every fixed interval**, then **Repeat every** a number and a **Unit**: **Day(s)**, **Week(s)**, **Month(s)** or **Year(s)**. Every two weeks is `2` **Week(s)**. The number must be a whole number, at most 3650 days, 520 weeks, 120 months or 100 years; anything else is refused. The **Next date** is the first occurrence and each following one is that many units later.

:::tip Month ends
Monthly and yearly schedules remember the day you set up. A schedule that starts on January 31 falls on February 28 (or 29), then March 31. One that starts on February 29 falls on February 28 in other years. To pick a different day, change the **Next date**.

Before version 1.11.4 such a schedule rolled into the next month and stayed there, for example on the 3rd. That is not undone automatically: set the **Next date** back to the day you want. The same applies to a schedule due on the 29th, 30th or 31st that had upcoming occurrences you had edited or skipped, which keeps the old behavior until you change its date.
:::

## A specific weekday of the month

Choose **A specific weekday of the month**, pick the **Weekday** (Sunday to Saturday) and tick one or more of **Which occurrence(s)**: **1st**, **2nd**, **3rd**, **4th**, **Last**. Ticking **2nd** and **Last** with Wednesday means "the 2nd and last Wednesday of every month". At least one must be ticked.

## A specific day of the month

Choose **A specific day of the month** and pick the **Day**: 1 to 31, or **Last day**. A day that doesn't exist in a short month falls back to that month's last day (the 31st in February becomes February 28 or 29).

For both of these, **Next date** is snapped forward to the first date that matches the rule, so you can type any date near the start.

## Doesn't repeat (one-time)

See [One-time schedules](one-time-schedules.md).

## End date

**End date (optional)** stops the schedule after that date; once the next occurrence would fall past it, the schedule is switched off.
