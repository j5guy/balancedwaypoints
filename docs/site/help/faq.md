---
title: FAQ
summary: Answers to common questions about how Balanced works, privacy, security and limits.
order: 142
---

# FAQ

## About Balanced

### What is Balanced Waypoints?
A self-hosted envelope budgeting app: you give every dollar a category before you spend it, with a register per account, rules, schedules, reports and optional bank sync, running on your own server and database.

### Does it connect to my bank?
Optionally. You can import CSV, OFX or QFX files from your bank, or connect a [SimpleFIN bridge](../import-sync/bank-sync-simplefin.md) so new transactions arrive automatically every four hours. Nothing is required.

### Can I import from YNAB, Quicken or Mint?
If they can export CSV, OFX or QFX, yes. See [Import](../import-sync/import-csv-or-ofx.md).

### Does it support other currencies?
Amounts are shown with one currency symbol, `$` unless the administrator sets `CURRENCY_SYMBOL`. There's no conversion and no multi-currency accounts (Stripe sync is USD only).

### Can I rename a category?
There's no rename button yet. Create a new category and merge the old one into it with [Clean up categories](../budget/clean-up-categories.md).

### How do credit cards work?
Add the card as an **on-budget** account (type **Credit card**). Categorize purchases to the card's register as usual. Each purchase lowers its category's **Available** and the card's balance goes more negative, and **Ready to Assign** doesn't change, because the debt already comes out of your pool. Pay the card with a [transfer](../register/transfers.md) from checking.

### Can my partner and I share a budget?
Each person has their own login, their own accounts and their own envelope budget. You can [share individual accounts](../accounts/share-an-account.md) read-only or read-write, and someone with a read-write share also helps maintain your categories, payees and rules. There is no single jointly assigned budget.

### Does it work on a phone?
It opens on a tablet or phone but is designed for a desktop browser.

### What does a license cost and what does it include?
A self-hosted install needs a license key; a Lifetime license is a one-time purchase. Business mode is included, at no extra cost. See [License](../administering/license.md) and the live demo at `demo-launcher.allthewaypoints.com/balanced` to try it first.

## Data and privacy

### Where is my data stored?
In the MongoDB database on your own server, plus backup files you make. Sensitive free text is [encrypted](../administering/data-encryption.md).

### Can backups go to a NAS or a USB drive?
Yes. Balanced always writes backups to `/app/backups` inside the container, so mount your NAS share or drive there in `docker-compose.yml` and click **Check location**. There's no folder setting in the app. See [Backup location](../administering/backup-and-restore.md#backup-location).

### What does Balanced send over the internet?
- **Licensing**: your key and an install id are checked with the licensing service when you activate and daily.
- **Update check**: Balanced asks the ghcr.io registry for the newest image version.
- **Help tickets**: only when you click **Send ticket**.
- **SimpleFIN** and **Stripe**: only if you connect them.
- **Email**: through the SMTP server you configure.
- Home and vehicle accounts open **Zillow** or **KBB** only when you click the link.

Your transactions are never sent to us.

### How do I delete my data?
Ask an administrator to delete your user under **Admin > Users**, which removes everything you own. Your own backup files on the server must be deleted separately. See [Manage users](../administering/manage-users.md).

### How do I get my data out?
**My Account > Backups > Download my data** gives a readable JSON file. See [Export your data](../import-sync/export-your-data.md).

## Security

### Is Balanced secure?
What it does:

- Passwords are stored as bcrypt hashes. Sessions use HTTP-only cookies; form posts are protected against CSRF; a strict Content Security Policy blocks inline scripts.
- Login, sign-up, password-reset and the API are rate limited, and repeated wrong passwords for one account make each further try wait longer.
- Notes, payee details, customer details and saved passwords are encrypted at rest with per-person keys.
- Each person's data is isolated; sharing is explicit and per account.

What to know honestly:

- **Sign-up is open by default.** Anyone who can reach the server can create an account (it gets its own empty budget). Set `DISABLE_SIGNUP: "true"` to close it, and keep the server private, on a VPN, or behind an authenticating proxy.
- There is **no two-factor authentication** and no audit log.
- LDAP over `ldaps://` verifies certificates unless `LDAP_TLS_INSECURE=true` is set.
- Sessions are kept in memory and last 12 hours since last use. Resetting a password ends that person's sessions on every browser, and **Sign out other devices** (My Account > General) or an administrator's **Sign Out All Sessions** does too.
- If `/metrics` is enabled without a token it is open to anyone who can reach the server.
- Once a license is active, only an administrator can replace the key.
- Backups contain password hashes and readable amounts; store them securely. Anyone with the database **and** the `.secrets` folder can read everything.
- Whoever holds your database **and** the session secret (the `.secrets` folder) can read the encrypted fields; see [Data encryption](../administering/data-encryption.md).

### Can I turn off sign-up?
Yes: set `DISABLE_SIGNUP: "true"` in the compose file. Only the first account can then sign up; create others with `createUser.js` or LDAP.

## Running it

### How do I update?
`docker compose pull && docker compose up -d`. See [Updates](../administering/updates.md).

### Does it run on a Raspberry Pi?
Yes (64-bit OS; Pi 4 needs MongoDB 4.4.18). See [Raspberry Pi](../administering/raspberry-pi.md).

### Where do I report a bug or ask for a feature?
Send a ticket from the **Help** page. Tickets go to our support system, Answered. See [Contact support](contact-support.md). You can also email support@allthewaypoints.com.
