---
title: Email and password resets
summary: Set up the site mail server and understand how password resets and notifications are delivered.
order: 138
---

# Email and password resets

Balanced sends these emails: **password resets**, **schedule reminders**, the **weekly summary**, **backup-failure alerts** and **invoices** (Business mode).

## Who sends what

| Email | Sent through |
|---|---|
| Password reset requested on the login page | The **site mail server** if configured, otherwise the person's own server; nothing if neither |
| Schedule reminders, weekly summary, backup-failure alerts | The person's **own** mail server first, otherwise the site mail server |
| Invoices | Only the sender's own mail server |

## Set up the site mail server

Open **Admin > Mail Server**. Fill in **Host**, **Port** (default 587), **Use TLS (usually on for port 465)**, **Username (blank if none)**, **Password** (leave blank to keep the saved one, as long as the host, port, TLS setting and username are unchanged; otherwise type it again) and **From address** (required). Without TLS from the start, a login is only sent after the connection upgrades with STARTTLS (except on port 25). Click **Save**. **Send test email to me** sends a real message to your own address using the values in the form (or the current settings if the form is empty). **Clear** removes the saved settings.

Or set it with environment variables in the compose file: `SMTP_HOST`, `MAIL_FROM` (both required), and optionally `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`. When these are set the page shows "These settings come from environment variables... so they can't be edited here" but you can still send a test message.

## Password resets

1. A person clicks **Forgot your password?**. If a mail server is available, a one-time link (valid one hour) is emailed. They can ask for a new link at most every two minutes, and each IP address is limited to 5 requests an hour.
2. With **no** mail server, nobody gets an email. Open **Admin > Users**, **Edit** the person, click **Generate Link** and send them the link yourself.

LDAP accounts can't reset passwords in Balanced.

## Links in emails

Links point at the address resolved from, in order: the person's own setting, **Admin > Settings > Email link address**, then `APP_BASE_URL`, then `WEB_PROTOCOL://WEB_FQDN:PORT`. If links go to `localhost` or the wrong port, set the admin address. See [Admin settings](admin-settings.md#email-link-address).

## Test it

Use **My Account > Email notifications > Send test weekly summary**. It reports which mail server delivered the message and which address its links use.

## Troubleshooting

- **No emails arrive.** Check there is a mail server (site or personal), that the notification address is set and that your provider allows SMTP logins (Gmail needs an app password). The container's log (`docker compose logs app`) shows send failures.
- **Test says the address "points to a private or internal network".** Mail server hosts saved in Balanced (Admin > Mail Server or a person's own) must resolve to public addresses. For a relay on your network, set `ALLOW_PRIVATE_OUTBOUND=true` or configure it with `SMTP_HOST` (environment servers aren't checked).
- **Test says the connection failed.** Verify host, port and the TLS setting: ports 465 usually need TLS on, 587 usually off. A server that doesn't offer STARTTLS can't be used with a login unless it is port 25 or `ALLOW_PRIVATE_OUTBOUND=true` is set (the setting for a relay on your own network).
- **"Enter the password again to use a different server."** The saved password isn't reused for a different host, port, TLS setting or username. Type the password and Save or Test again.
