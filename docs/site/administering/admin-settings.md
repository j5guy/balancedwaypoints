---
title: Admin settings
summary: HTTPS, the link address for emails and the default timezone on the Admin > Settings page.
order: 140
---

# Admin settings

Open **Admin > Settings**. It is grouped into **General** (the email link address and the default timezone), **HTTPS** (TLS) and **Logging & metrics** ([log export and metrics](logging-and-metrics.md)); the links at the top jump between them.

## TLS / HTTPS

"Plain HTTP by default. Upload a certificate and private key to have this app terminate HTTPS itself, on the same port — no reverse proxy required."

- The state line reads **Off — served over plain HTTP.** or **Enabled** with the certificate's subject and validity dates.
- To enable: choose the **Certificate (.pem)** and **Private key (.pem)** (each up to 64 KB) and click **Enable TLS** (the button reads **Replace certificate** while TLS is already on). The pair is validated first; a mismatch or a bad file shows an error. A page confirms and redirects you to the `https://` address built from `WEB_FQDN` and `PORT`, so make sure `WEB_FQDN` is right.
- To turn it off click **Disable TLS**. The server restarts on plain HTTP.
- The certificate and key are kept under `/app/.secrets/tls`. Renew by uploading a new pair.

Whether the app listens with TLS is remembered in `/app/.data`; see [Persistent storage](persistent-storage.md#where-the-admin-settings-are-stored).

## Email link address

Where links in emails (weekly summary, schedule reminders, backup alerts, password resets) point. Enter a full address such as `https://budget.example.com` or `http://192.168.1.50:5570` and click **Save**. Leave blank to use the environment default (shown). People can set their own under **My Account > Email notifications**, which wins. It must be an `http://` or `https://` address without a username, query string or fragment, and takes effect immediately.

## Default timezone

Used for everyone who hasn't picked their own under **My Account > General**. Choose a **Timezone** and **Save**, or leave **Environment default** to use `DEFAULT_TIMEZONE` (default `America/New_York`). This affects what "today" means in the register and dates in emails.

:::note Server time for background jobs
Scheduled jobs (automatic schedule entries at 00:05, backups, weekly emails, the update check) run on the server's own clock, which Balanced fixes to `America/New_York`, whatever default timezone you choose here.
:::
