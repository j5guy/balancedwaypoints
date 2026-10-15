---
title: Email notifications
summary: Where notification emails go, which address their links use and the weekly summary.
order: 112
---

# Email notifications

Balanced can email you about **schedule reminders** (see [Auto-enter vs. reminder](../schedules/auto-enter-and-reminders.md)), a **weekly summary** and **failed scheduled backups**. Open **My Account > Email notifications**.

## Send notifications to

Enter the address under **Send notifications to**. For a local account it defaults to your login email. LDAP accounts have no guaranteed email from the directory, so set this yourself. Click **Save**.

## Link address in emails

The buttons in emails link back to Balanced. **Link address in emails** is where those links point. Leave it blank to use the server's default (shown in the field), or enter the address you actually open Balanced at, for example `https://budget.example.com` or `http://192.168.1.50:5570`. It must be a full web address with no username, query or fragment. Your own setting wins over the administrator's, which wins over the server's configured address.

## Weekly summary

Tick **Email me a weekly summary (spending by category, account balances)** and **Save**. Every Sunday at 8:00 a.m. (server time) you get an email with the last seven days' top ten spending categories and your open accounts' balances, with a **View full reports** button.

## Send test weekly summary

Click **Send test weekly summary** to send this week's real summary to your address right now, whether or not the weekly email is on. It reports which mail server delivered it and which address its links use, or says plainly what's missing. Save any changes first.

## How the email is sent

1. Through **your own mail server** if you set one up ([Your mail server](mail-server.md)).
2. Otherwise through the **site's mail server** if an administrator configured one.
3. If neither exists, nothing is sent.

Invoices (Business mode) only ever use your own mail server.
