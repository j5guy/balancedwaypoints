---
title: Transfer schedules
summary: Schedule a recurring move of money between two of your accounts.
order: 75
---

# Transfer schedules

Use these for things like "$500 from Checking to Savings on the 1st".

1. **Schedules > Add schedule**.
2. Choose the **Account** the money leaves and enter the **Amount**. The sign doesn't matter for a transfer: the direction always runs from **Account** to **Transfer to**.
3. Tick **This is a transfer to another account** and pick **Transfer to**.
4. Set the repeat rule and **Save**.

A transfer schedule has no payee, category, tags, project or split: those fields are cleared. The two accounts must be different and owned by the same person.

## How it looks

In the register of the **source** account the upcoming row shows `→ Savings`; in the **destination** account's register the same occurrence shows `← Checking` as a positive amount, so the forecast of both accounts is right.

## When it posts

Posting (automatically or by hand) creates a linked pair of cleared transfer entries with the scheduled date and the schedule's notes. See [Transfers](../register/transfers.md). In the table the **Category** column shows **Transfer** and the **Payee** column shows `→ account`.
