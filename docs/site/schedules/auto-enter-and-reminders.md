---
title: Auto-enter vs. reminder, and email reminders
summary: Choose whether a schedule posts itself or only reminds you, and get an email when it's coming up.
order: 74
---

# Auto-enter vs. reminder, and email reminders

## Auto-enter

Tick **Auto-enter into the register when due (otherwise just a reminder)** and Balanced posts the transaction itself on the due date (see [How schedules work](how-schedules-work.md)). Use this for things that always happen: a paycheck, rent, a standing transfer. You can toggle it any time from the **Auto-enter** checkbox in the schedules table.

A split schedule whose split lines do not add up to its amount is not auto-entered: it is switched to reminder-only until you fix it (see [Split schedules](split-schedules.md)).

## Reminder only

With auto-enter off the schedule never creates a transaction by itself. Instead:

- Within **Remind days before** of the due date, it shows a **Due soon** badge on the Schedules page.
- It appears in the register's upcoming rows, marked **Scheduled** and then **Due** when the date arrives.
- You post it when you actually pay: **⋯ > Post transaction**.

## Email reminders

Tick **Email me when this is coming due (uses my mail server, or the site's; see My Account)**. The ✉ badge appears next to the name. When the schedule enters its reminder window (due date minus **Remind days before**) Balanced emails **you**, the schedule's owner, once per occurrence, with the name, due date, amount, account and notes (as that occurrence will post, so an amount you changed in the register with **This and every occurrence after** is the one shown, and nothing is sent for an occurrence you deleted) plus a **View schedules** button. Balanced checks every 15 minutes. A reminder counts as sent only once the mail server has accepted it. If it fails (the server was down, or rejected the message), Balanced tries again about once an hour until the due date; if you have no mail server yet, nothing is lost: the reminder goes out on the next check after you or an administrator set one up.

The email goes to your notification address (**My Account > Email notifications**), through your own mail server (**My Account > Mail Server**) if you have one, otherwise through the site's mail server if an administrator set one up. With neither, nothing is sent. See [Email notifications](../account/email-notifications.md) and [Your mail server](../account/mail-server.md).

:::note Wording
The checkbox label mentions "everyone", but a reminder is sent only to the person who owns the schedule.
:::
