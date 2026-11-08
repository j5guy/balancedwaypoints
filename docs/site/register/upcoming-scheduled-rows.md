---
title: Upcoming scheduled rows
summary: See what's coming from your schedules, edit single occurrences, skip them or post them early.
order: 53
---

# Upcoming scheduled rows

Schedules (see [Schedules](../schedules/index.md)) can appear inside the register as **upcoming rows**, so you can see future bills and income with a projected balance.

## Show them

Open **⚙ Table settings**, tick **Show upcoming scheduled transactions in this register** and choose how far ahead. See [Table settings](table-settings.md#show-upcoming-scheduled-transactions).

Items that are **due** (dated today or earlier and not yet posted) are always shown, marked **Due**, right next to your real transactions, even when "Show upcoming" is off. Items dated in the future sit behind a divider reading `N upcoming transaction(s) — click to show` (or `hide`); click it to expand or collapse them. They start collapsed.

## Reading an upcoming row

- The **Date** is the date it is due. A **Due** badge (instead of **Scheduled**) means that date has arrived or passed and it hasn't been posted yet.
- A **⟳** badge marks an autopay schedule. A transfer shows **→ Account** or **← Account** as its payee.
- **Balance** is an estimate: "assumes every scheduled item between now and here happens on time".

## Edit, skip or post one occurrence

Click **⋯** at the end of an upcoming row. The **Upcoming occurrence** window opens.

**Edit** changes only the occurrence(s) you choose, never the schedule's own settings:

1. Change **Date**, **Amount**, **Payee**, **Category**, **Tags** or **Notes**. (Category must be an existing one.)
2. Under **Applies to** choose **Just this occurrence**, **This and the next N occurrences (including this one)** (N is a whole number from 1 to 1000), or **This and every occurrence after**.
3. Click **Save edit**.

Only the occurrences you chose change; the schedule's own amount (the one you see under **Edit** on the Schedules page) stays as it was. Anything that shows the **next** occurrence reflects your change: the **Amount** column of the Schedules table (hover it to see the schedule's own amount) and the email reminder. If you changed the next occurrence and every one after it, to change the amount for good edit the schedule itself.

**Delete occurrence(s)** (same **Applies to** choice) permanently skips them: "they'll never be posted or shown as upcoming again."

**Post to a real transaction** turns the occurrence into a real transaction now: pick **Today**, **Its scheduled date** or **A custom date**, then click **Post transaction**. The schedule moves on to its next occurrence.

**Delete this schedule entirely** removes the whole schedule and all future occurrences. Already-posted transactions stay.

For a **split** schedule you can only delete occurrences here: "edit the schedule itself (from the Schedules page) to change its amounts." For a **transfer** schedule you can change the amount and notes of one occurrence, but not the accounts.

## One-time entries

Entries dated in the future (see [Future-dated entries](future-dated-entries.md)) appear here too and can be edited or posted early the same way.

## Who can do this

Owners and read-write collaborators. Read-only viewers see the rows but not the **⋯** button.
