---
title: Your mail server
summary: Set up your own SMTP server so notification emails and invoices are sent from your address.
order: 113
---

# Your mail server

**My Account > My outgoing mail server** lets you send Balanced's emails through your own mail account. For example, with Gmail use host `smtp.gmail.com`, port `587` and an **app password** (not your normal password).

## Set it up

1. Fill in **Host**, **Port**, **Username** and **Password**.
2. Tick **Use TLS (usually on for port 465)** if your provider needs an encrypted connection from the start (port 465). For port 587 leave it off; the server upgrades the connection itself. Balanced insists on that upgrade (STARTTLS) before it sends your password, except on port 25, so a server that doesn't offer it can't be used with a login.
3. Optionally enter a **From address**. Otherwise your username is used.
4. Click **Test connection** to check it, then **Save**.

The password is stored encrypted and is never shown again; when you edit later, leave **Password** blank to keep the saved one ("Leave blank to keep the currently saved password"). The saved password only works for the server it was saved with: if you change the **Host**, **Port**, **Use TLS** or **Username**, Balanced asks you to enter the password again ("Enter the password again to use a different server"), for **Save** and for **Test connection**. **Clear** removes your settings.

## Where it's used

Your server is used first for schedule reminders, the weekly summary, backup-failure alerts and invoices. The site's mail server is only a fallback for the first three. See [Email notifications](email-notifications.md).

## Troubleshooting

- **"That address points to a private or internal network".** Your mail server must be reachable on the public internet. If it runs on your own network, an administrator has to set `ALLOW_PRIVATE_OUTBOUND=true` (see [Environment variables](../administering/environment-variables.md)).
- **"pass is required" or "host is required".** Every field except **From address** is required the first time.
- **Test fails with an authentication error.** Use an app password and the right port/TLS combination.
- **Test says the server doesn't support STARTTLS (or the connection is refused on port 587).** The server must either encrypt from the start (tick **Use TLS**, usually port 465) or offer STARTTLS. A server that can't do either isn't used with a login. If it is a relay on your own network, an administrator can set `ALLOW_PRIVATE_OUTBOUND=true`, which also lifts this requirement.
- **"Enter the password again to use a different server."** You changed the host, port, TLS box or username without typing the password. Type it and try again.
