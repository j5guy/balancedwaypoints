---
title: First steps after installing
summary: "A checklist for a fresh server: first admin, link address, email, backups and updates."
order: 134
---

# First steps after installing

Work through this once, right after [installing](install-with-docker.md).

0. **Back up the session secret** (the `.secrets` folder) as soon as it exists: see [Data encryption](data-encryption.md#where-the-keys-come-from).
1. **Open Balanced** at the address from `docker compose logs app`.
2. **Create the first account.** Click **Get started** and sign up. (Moving from another server instead? Click **Restore from a backup** and skip to step 4: your accounts come back with the restore. See [Restore onto a new server](backup-and-restore.md#restore-onto-a-new-server).) The first account ever created is made an administrator automatically. (To have one waiting, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in the compose file; the password is only used to create the account if it doesn't exist yet.) You can also create one from the command line: [Command-line tools](command-line-tools.md).
3. **Decide who may sign up.** Sign-up is open by default; set `DISABLE_SIGNUP: "true"` to close it after the first account. Keep the server on a private network, behind a VPN or an authenticating reverse proxy unless you want that. See [Security notes](../help/faq.md#is-balanced-secure).
4. **Set the link address** for emails: **Admin > Settings > Email link address**, set to what people type to reach Balanced ([Admin settings](admin-settings.md)).
5. **Set the default timezone**: **Admin > Settings > Default timezone**.
6. **Set up a site mail server** (optional, recommended): **Admin > Mail Server**, so password resets and notifications work ([Email and password resets](email-and-password-resets.md)). Use **Send test email to me**.
7. **Schedule backups**: **Admin > Backups**, choose daily or weekly, and copy the files off the machine regularly ([Backup and restore](backup-and-restore.md)). Set a **recovery passphrase** there too, so a backup alone is enough to restore on a new machine. Back up the `.secrets` folder too ([Data encryption](data-encryption.md)).
8. **HTTPS**: put a reverse proxy in front or upload a certificate ([Reverse proxy and HTTPS](reverse-proxy-and-https.md)), then set `WEB_PROTOCOL: https`.
9. **LDAP** (optional): **Admin > LDAP** ([Sign in with LDAP](ldap-sign-in.md)).
10. **Check for updates** now and then: **Admin > Updates** ([Updates](updates.md)).

If you use built-in HTTPS, log export or metrics, also read [Persistent storage](persistent-storage.md#where-the-admin-settings-are-stored).
