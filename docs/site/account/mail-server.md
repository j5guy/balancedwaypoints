---
title: Your mail server
summary: Set up your own SMTP server so notification emails and invoices are sent from your address.
order: 113
---

# Your mail server

**My Account > My outgoing mail server** lets you send Balanced's emails through your own mail account. For example, with Gmail use host `smtp.gmail.com`, port `587` and an **app password** (not your normal password).

## Set it up

1. Fill in **Host**, **Port**, **Username** and **Password**.
2. Tick **Use TLS (usually on for port 465)** if your provider needs an encrypted connection from the start (port 465). For port 587 leave it off; the server upgrades the connection itself.
3. Optionally enter a **From address**. Otherwise your username is used.
4. Click **Test connection** to check it, then **Save**.

The password is stored encrypted and is never shown again; when you edit later, leave **Password** blank to keep the saved one ("Leave blank to keep the currently saved password"). **Clear** removes your settings.

## Where it's used

Your server is used first for schedule reminders, the weekly summary, backup-failure alerts and invoices. The site's mail server is only a fallback for the first three. See [Email notifications](email-notifications.md).

## Troubleshooting

- **"That address points to a private or internal network".** Your mail server must be reachable on the public internet. If it runs on your own network, an administrator has to set `ALLOW_PRIVATE_OUTBOUND=true` (see [Environment variables](../administering/environment-variables.md)).
- **"pass is required" or "host is required".** Every field except **From address** is required the first time.
- **Test fails with an authentication error.** Use an app password and the right port/TLS combination.
