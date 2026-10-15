---
title: Create a schedule or a rule from a transaction
summary: Turn a register entry into a recurring schedule or an auto-categorizing rule in a couple of clicks.
order: 56
---

# Create a schedule or a rule from a transaction

## Create a schedule

1. Click **📅** on a transaction row (or **📅 Create schedule from this** inside the full form's edit view). Split transactions can't be used ("Split transactions can't be turned into a schedule yet").
2. In **Create a schedule** ("From this register entry.") check the pre-filled fields: **Name**, **Amount**, **Next date** (you choose; required), **Payee**, **Category** (or **Transfers to** for a transfer), **Repeat every** a number of **Day(s)**, **Week(s)**, **Month(s)** or **Year(s)** (default every 1 month), and **Notes**.
3. Tick **Auto-enter into the register when due (otherwise just a reminder)** if you want it posted automatically.
4. Click **Create schedule**.

If a similar schedule already exists (same payee and direction, or same transfer account), you'll see `This looks similar to the existing schedule "X" (next due DATE). Click Create again to add this one anyway.` Click **Create schedule** again to proceed.

For a specific weekday or day of the month, autopay, splits or email reminders, fine-tune the schedule on the [Schedules page](../schedules/index.md) afterwards.

## Create a rule

1. Click **✎** on a transaction, then **📋 Create rule from this**.
2. In **Create a rule** set a **Name**, **Priority**, and the condition: **If** the **Field** (Payee, Notes or Amount (cents)) **Operator** (contains, equals, starts with, greater than, less than) **Value**. By default it matches the payee containing this transaction's payee, or, with no payee, the notes.
3. Under **Then**, choose an **Action**: **Set category to** (pick a **Category**), **Rename payee to** or **Add tag** (type a **Value**).
4. Click **Create rule**.

If an existing rule has the same condition you'll be warned, and can click **Create rule** again to add it anyway. This quick form makes a rule with one condition and one action; for more, edit it on the [Rules page](../rules/index.md).
