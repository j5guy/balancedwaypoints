---
title: Future-dated entries
summary: Why a transaction entered with a future date turns into a one-time schedule, and how to work with it.
order: 54
---

# Future-dated entries

If you enter a **new** transaction (quick add or full form) with a date **after today**, Balanced doesn't add it to the register as a real transaction. It saves it as a **one-time schedule** that:

- appears among the register's [upcoming rows](upcoming-scheduled-rows.md) with the running balance projected through it (even if "Show upcoming" is switched off),
- posts itself automatically on its date (the daily auto-enter job, shortly after midnight server time), and
- is listed on the **Schedules** page with **Repeats** = "one time" until it posts. After posting, it's marked "one time — completed" and hidden unless you tick **Show completed one-time schedules (archive)**.

This applies to ordinary transactions and to transfers (a future-dated transfer is saved on the source account). Splits are preserved. It doesn't apply to home and vehicle accounts, which always post immediately.

## Why it works this way

A real transaction changes your balance and your Budget immediately. A transaction that hasn't happened yet shouldn't, so Balanced holds it as a scheduled item until its date.

## Edit or post early

Use **⋯** on the upcoming row to change the amount, date or notes, or to post it now. See [Upcoming scheduled rows](upcoming-scheduled-rows.md).

## What if I edit an existing transaction to a future date?

Editing an existing transaction keeps it a real transaction even when you move its date into the future. The scheduling behavior only applies when creating a new entry.

## Tips

- Today is determined by your timezone setting (**My Account > General**). If a date you just entered turns into a scheduled item unexpectedly, check that setting. See [General](../account/general.md).
