---
title: Create a schedule
summary: Every field on the New schedule form.
order: 72
---

# Create a schedule

1. Click **Schedules** in the menu, then **Add schedule**. The **New schedule** form opens.
2. Fill in the fields below.
3. Click **Save**. (**Cancel** closes the form.)

You can also start from a transaction: see [Create a schedule from a transaction](../register/create-schedule-or-rule.md).

## Fields

| Field | What it does |
|---|---|
| **Name** | Required. Shown in the list, in upcoming rows and in reminder emails. |
| **Account** | Required. The account the item belongs to. |
| **Amount** | Required, not zero. "Negative for money out (rent, bills), positive for money in (paycheck, income)." |
| **This is a transfer to another account** | Turns it into a [transfer schedule](transfer-schedules.md). Hides payee and category. |
| **This is autopay (paid automatically by the biller)** | Marks it with a **⟳ Autopay** badge. See [Autopay](autopay.md). |
| **Drafted from account (optional)** | With autopay on: choose another of your accounts that the money is actually drafted from. |
| **Payee** | Optional. Type a name; new payees are created. |
| **Category** | Pick a category, or **+ Create new category…** (then type **New category name** and pick a **Group**). |
| **Project** | Business mode only. |
| **Tags** | Comma-separated. They carry to each posted transaction. |
| **Split into categories** | See [Split schedules](split-schedules.md). |
| **Transfer to** | Only for a transfer. |
| **Next date** | Required. The first occurrence. "Used as a starting point — automatically snapped forward to the next date matching the rule below" for weekday or day-of-month repeats. |
| **End date (optional)** | The schedule stops after this date. Hidden for one-time schedules. |
| **Remind days before** | How many days before the due date it shows as **Due soon** and (if enabled) emails you. A whole number from 0 to 365. Default 3. |
| **Repeats** | See [Repeat options](repeat-options.md). |
| **Notes** | Copied onto each posted transaction. |
| **Auto-enter into the register when due (otherwise just a reminder)** | See [Auto-enter vs. reminder](auto-enter-and-reminders.md). |
| **Email me when this is coming due (uses my mail server, or the site's; see My Account)** | Turns on [email reminders](auto-enter-and-reminders.md#email-reminders). |

Name, amount and next date are required: "Name, amount, and next date are required".

## The schedules table

Columns: **Name**, **Account**, **Payee**, **Amount**, **Category**, **Next date**, **Repeats**, **Auto-enter**. Badges next to the name show **Due soon**, **✉** (email on) and **⟳ Autopay**. Type in the **Filter…** boxes to narrow the list. The **Auto-enter** checkbox in the table can be toggled directly.

## Common mistakes

- **Wrong sign.** A bill needs a negative amount.
- **Auto-enter on a bill you'll pay manually.** You'd get a transaction whether or not you paid. Leave it off for reminders.
- **Monthly on the 31st.** Set the **Next date** to the 31st, or choose [A specific day of the month](repeat-options.md#a-specific-day-of-the-month). Shorter months use their last day.
