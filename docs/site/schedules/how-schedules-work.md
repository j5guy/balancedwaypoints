---
title: How schedules work
summary: What a schedule is, how upcoming dates are worked out and what posts when.
order: 71
---

# How schedules work

## The idea

A schedule stores a template (account, amount, payee, category, tags, notes) and a repeat rule. From that Balanced works out each **occurrence**: the dates the item falls on. An occurrence is not a real transaction until it is **posted**.

## Three ways an occurrence becomes real

1. **Auto-enter.** If **Auto-enter into the register when due** is ticked, Balanced posts it for you. A background job runs shortly after midnight (00:05 server time) and also when the server starts. It posts the schedule's next occurrence if its date is today or earlier, then moves the schedule on to the following occurrence.
2. **You post it.** Open the register, expand the upcoming rows, click **⋯** and **Post transaction** (today, its scheduled date, or a custom date). See [Edit, skip or post one occurrence](edit-one-occurrence.md).
3. **One-time entries** you made with a future date post themselves. See [One-time schedules](one-time-schedules.md).

If auto-enter is off, the schedule is only a **reminder**: it shows as **Due soon** on the Schedules page, appears as a **Due** row in the register, and can email you. See [Auto-enter vs. reminder](auto-enter-and-reminders.md).

:::note Catching up after downtime
If the server was off, the automatic job posts every missed occurrence the next time it runs, dated on their scheduled dates.
:::

:::warning Per-occurrence edits and auto-enter
Edits and skips you make to a single occurrence are honored by the automatic job as well.
:::

## What gets posted

The new transaction has the schedule's payee, category (or splits), tags and notes, is dated on the scheduled date, and keeps a link back to the schedule. A transfer schedule posts a pair of linked entries; an autopay schedule can post a linked pair too. See [Transfer schedules](transfer-schedules.md) and [Autopay](autopay.md).

## Where schedules show up

- **Schedules** page: the list of all your schedules.
- A register's **upcoming rows** and **Forecast chart**.
- Dashboard **Account Forecast** widgets.
- Email reminders, if you turned them on for the schedule.
