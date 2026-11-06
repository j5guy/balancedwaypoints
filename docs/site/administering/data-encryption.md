---
title: Data encryption and the session secret
summary: What is encrypted at rest, how keys are derived and why the session secret must be backed up.
order: 144
---

# Data encryption and the session secret

## What is encrypted

Before they are written to MongoDB, these fields are encrypted with AES-256-GCM:

- **Notes** on transactions, split lines, schedules (and their per-occurrence edits) and accounts.
- **Payee** names, addresses, phone numbers and account numbers.
- **Customers** (email, address, phone, notes) and **invoice** notes and line descriptions (Business mode).
- Your **SimpleFIN** access link, Stripe key and your personal **SMTP** password.
- The site's **LDAP bind password** and **mail server password**.
- The copy of **Admin > Settings** kept when `SETTINGS_IN_DATABASE` is on.

Amounts, dates, account names, category names, tags and rules are **not** encrypted, so reports and budgets can be computed by the database. Disk-level encryption of the machine (LUKS, BitLocker, FileVault) is still a good idea.

## Where the keys come from

- Every person gets their own random **key salt** when their account is created (stored in their user record, never sent to a browser).
- Each person's keys are derived from the server's **session secret** and their salt. One person's data can't be decrypted with another's key.
- Deleting a user discards their salt, which makes any copy of their data in an old backup unreadable.

The **session secret** is a long random value. If you don't provide one, Balanced generates a unique one the first time the container starts and keeps it in `/app/.secrets/session-secret` (the secrets volume). Installs created from an older image may instead have the default value that image shipped with. You can also set the `sessionSecret` environment variable yourself; the variable wins.

:::note Older installs
Earlier images generated the secret once when the image was built, so installs that started from the same image version shared it. Newer images no longer do that. If you installed before this change and want a secret of your own, you can't simply swap it, because the existing encrypted fields were written with the old one.
:::

:::warning Back up the session secret with your database
There is **no way to rotate or recover** the secret. If it is lost or changed, every encrypted field becomes **permanently unreadable**: notes, payee details, customer details and saved passwords. Your backups are useless without it. Set a [recovery passphrase](backup-and-restore.md#disaster-recovery-passphrase) so every site backup carries the secret locked with it, and/or back up `/app/.secrets` (or your `sessionSecret` value) next to your database and backup files. Keep either as safe as a disk encryption key. A named volume that is deleted (`docker compose down -v`) takes the secret with it.
:::

The session secret also signs login cookies and form-protection tokens and is used to hash API keys, so changing it also signs everyone out and invalidates every API key.

## Upgrading older installs

- Data written before field encryption existed is migrated with `node scripts/encryptExistingData.js`.
- Data still using the single shared key can be moved to per-person keys with `node scripts/migrateToOwnerKeys.js --apply`. It isn't mandatory (old values keep working and new ones use the new keys), but it's required before relying on a deleted user's old data being unreadable.

Both are described in [Command-line tools](command-line-tools.md). Back up the database first and stop the app before `--apply`.

## What this doesn't protect against

Someone who can read **both** the database and the `.secrets` folder (or can run code on the server) can decrypt everything. Encryption at rest protects a stolen database dump or backup file, not a compromised server.
