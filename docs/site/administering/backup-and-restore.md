---
title: Backup and restore
summary: Schedule whole-site backups, run one now, download them, restore, and what a backup does and doesn't contain.
order: 142
---

# Backup and restore

Balanced has two kinds of backup. **Site backups** (this page) cover the whole database and are made by an administrator. **Personal backups** cover one person's own data and are made from **My Account > Backups** ([Back up and restore your data](../account/backups.md)).

## Admin > Backups

Open **Admin > Backups**.

### Backup location

Backups, site and personal, are always written to `/app/backups` inside the container. There is no destination setting in the app, and no environment variable changes the path. The sample compose file maps that folder to the `backups-data` volume, or to the host path in `BACKUP_HOST_DIR`.

To keep backups on a NAS, a USB disk or another folder on the host, mount that folder **at `/app/backups` itself**, not at a folder inside it. Either set `BACKUP_HOST_DIR` (in your shell or a `.env` file next to `docker-compose.yml`) and leave the compose file alone:

```bash
BACKUP_HOST_DIR=/mnt/budgetbackup
```

or **replace** the backups line in the app service's `volumes:` (keep a single line for `/app/backups`; with two, only one of them is used):

```yaml
    volumes:
      - /mnt/budgetbackup:/app/backups
```

Then run `docker compose up -d` and click **Check location**. It should say "Location is available and writable."

The folder must be:

- **mounted on the host before the container starts.** If you mount or remount a network share or USB disk while Balanced is running, restart the app with `docker compose up -d --force-recreate app` so the container sees the new mount.
- **writable by the container's `app` user, uid 999** (check with `docker compose exec app id app`). Each time the container starts it runs as root and hands `/app/backups` to that user with `chown -R`. On a local disk that is all you need. On a network share that doesn't allow `chown` (NFS with root squashing, or SMB/CIFS), the container stops at start-up instead, so set the owner on the share or in its mount options (for example `uid=999,gid=999` for SMB/CIFS).


If **Check location** reports an error, see [If Check location fails](#if-check-location-fails).

### Upgrading from a version before 1.5.15

Before 1.5.15, **Admin > Backups** and **My Account > Backups** had a **Destination path** box. 1.5.15 removes it and ignores any saved value. If your backups were set to a host folder, check where they go now:

- **You entered a path outside `/app/backups`** (for example `/backups`, with your folder mounted there). From 1.5.3 on, that path was refused and backups went to `/app/backups` instead, while **Recent runs** still showed **Success**. Your host folder has had no new backups since you updated to 1.5.3 or later.
- **You mounted a folder inside `/app/backups`** (for example `/app/backups/nas`) and entered that path. Until 1.5.15 that worked. From 1.5.15 backups go to `/app/backups` itself, not to the subfolder.
- **You left Destination blank** and use `BACKUP_HOST_DIR`. Nothing changes.

In the first two cases:

1. Copy the backups made since then out of the container before you change the mount, so they don't end up hidden under it:

   ```bash
   docker compose cp app:/app/backups/. /mnt/budgetbackup/
   ```

   Already changed the mount? The earlier files are still in the `backups-data` volume. Find its full name with `docker volume ls | grep backups-data`, then copy them across with the Balanced image:

   ```bash
   docker run --rm --entrypoint cp -v <volume-name>:/from -v /mnt/budgetbackup:/to \
     ghcr.io/j5guy/balancedwaypoints:latest -a /from/. /to/
   ```

2. Mount your folder at `/app/backups` as shown in [Backup location](#backup-location), remove the old mount line (for `/backups`, `/app/backups/nas` and so on), and run `docker compose up -d`.
3. Click **Check location**, then **Run backup now** and check that the new file appears in your host folder.

Personal backups use the same folder, so this covers **My Account > Backups** too.

### If Check location fails

Check location looks for `/app/backups`, checks that it's a folder, and writes and deletes a small test file there. Every backup run does the same check first and records the message in **Recent runs**.

- **`"/app/backups" doesn't exist or isn't reachable (...)`**: the mount is missing or broken. Check the `volumes:` line and `BACKUP_HOST_DIR`.
- **`"/app/backups" exists but isn't a directory.`**: a file is mounted there instead of a folder.
- **`"/app/backups" isn't writable (EACCES)`** or **`(EROFS)`**: the container's user can't write there, or the share is mounted read-only.
- **`"/app/backups" isn't writable (EIO)`**: an input/output error from the host. The disk or share behind the mount isn't working. See [Troubleshooting](../help/troubleshooting.md#server-and-data).

### Schedule

Choose **Frequency** (**Off — manual only**, **Daily**, **Weekly**), **Time of day**, **Day of week** (weekly) and **Keep this many backups** (1 to 100; older ones are deleted automatically after each run). Times follow the server clock (America/New_York). Click **Save**. If a scheduled backup fails every admin is emailed (via their own mail server, or the site's).

### Run, download, delete

**Run backup now** creates a file immediately. **Backup files** lists **File**, **Size** and **Created** with **Download**, **Restore** and **Delete**. **Recent runs** shows the history (**When**, **Action**, **Trigger**, **Status**, **Detail**).

### Restore

- **Restore** on a listed file, or **Restore from an uploaded file** then **Restore from upload** (uploads up to 250 MB).
- A restore **replaces** every collection in the file with its contents: "This replaces all current data with the contents of the backup." It can't be undone, so take a fresh backup first. If a restore fails part-way, Balanced puts the earlier data back and the message says so; if that also fails, it says which collections are affected, and you should restore an earlier backup. Everyone should expect to log in again afterward.

## What is in a backup

A site backup is a gzip-compressed JSON file named `balancedwaypoints-backup-site-<timestamp>.json.gz`. It contains every collection **except** backup history and pending password-reset links: users (including password hashes and each person's encryption salt), accounts, transactions, budgets, payees, rules, schedules, settings (including LDAP and mail settings) and so on.

Sensitive text fields (notes, payee details, customer details, SimpleFIN and mail passwords, the LDAP bind password) are stored **encrypted** in the backup exactly as in the database. That means:

- A backup can only be read by an install with the **same session secret**. Set a [recovery passphrase](#disaster-recovery-passphrase) so every backup carries the secret, locked with it, and a brand-new machine can get it back from the backup file, from the browser. See [Data encryption](data-encryption.md).
- The rest (amounts, dates, account and category names, password hashes) is readable. Store backup files as carefully as the database itself, and copy them **off** the server.
- Backups are files on the same disk as your data by default. A backup that sits only on the server doesn't protect you from losing the server.

Settings kept in `/app/.data` (HTTPS on/off, log export, metrics) and the TLS certificate are not part of a backup.

## Disaster recovery passphrase

The session secret is stored on the server, so a lost machine takes it along with the data, and a backup without it can't be read. To make recovery on a brand-new machine possible with **nothing but a backup file**, set a recovery passphrase **before** you need it:

1. Open **Admin > Backups > Disaster recovery**.
2. Enter a passphrase of at least 12 characters twice and click **Set recovery passphrase**.
3. Write the passphrase down somewhere that isn't this server (a password manager, a printed page in a safe). Balanced doesn't store it and can't recover it.
4. Click **Run backup now**. From now on, every site backup carries the session secret sealed under your passphrase (scrypt key derivation, AES-256-GCM). The status line on the page says "Set on ..." when it is in place, or "Not set" or "Out of date" when it isn't.

Without the passphrase the secret can't be got out of a backup. That is the point: someone who steals only a backup file still can't read the encrypted fields. A weak passphrase makes that easier for them, so pick a long one. Personal backups (My Account > Backups) don't carry the secret and can only be restored on the same install.

## Restore onto a new server

You need the backup file and the [recovery passphrase](#disaster-recovery-passphrase). Everything is done in the browser: nothing to type on the server.

1. Install a fresh Balanced ([Install with Docker](install-with-docker.md)) and open it.
2. On the welcome page, or the **Sign up** page, click **Restore from a backup**. (The link is there only while nobody has signed up yet.)
3. Choose your backup file, or pick one from **Backups already on this server** if you mounted your old backup folder at `/app/backups`.
4. Type the **recovery passphrase** and click **Restore**. Balanced opens the recovery envelope inside the backup, saves the original session secret on this server, and restores your data. It takes about as long as the file is big.
5. You're sent to the login page. Sign in with your **existing account**: the restore brought your users back, so there's no new account to create.

The page can also read a backup file that was made without a recovery passphrase, as long as this server already has the original session secret (see below); leave the passphrase box empty then.

If the passphrase is wrong, or the file can't be read, nothing is changed and the page says why, so you can try again. If a restore fails part-way, your data and the secret go back as they were.

### Restoring over an install that is already set up

If you signed up first, or you want to bring back an older backup, use **Admin > Backups**. **Restore from upload** and the **Restore** button on a listed file work as before. If the backup was made with a different session secret, the page asks for the **Recovery passphrase** and takes the secret out of the file the same way. Because the secret changes, everyone, you included, is signed out afterward, and you're taken to the login page.

### Without a recovery passphrase

A backup made without one doesn't carry the secret, so it can only be read with a copy of the original:

1. Install a fresh Balanced and let it start once.
2. Put the original secret in place: set the `sessionSecret` environment variable to the old value, or copy the file in:

   ```bash
   # on the old server, while it still exists
   docker compose cp app:/app/.secrets/session-secret ./session-secret
   # on the new server
   docker compose cp ./session-secret app:/app/.secrets/session-secret
   docker compose restart app
   ```

3. Restore the backup from **Restore from a backup** or **Admin > Backups**.

Without the right secret the restore looks as if it worked, but only the pages with nothing encrypted (Budget, Accounts, Rules) show data, and every register, payee list and invoice stays empty. Balanced checks for this: if the file can't be read with this install's secret, the restore is refused, whatever was there before is left as it was, and the message says "it was made with a different session secret" (and, when the file carries a recovery envelope, asks for the recovery passphrase).

If `sessionSecret` is set as an environment variable (in `docker-compose.yml`, say), it wins over the file, and the browser can't change it: the restore page tells you so before touching anything. Remove the variable (or put the recovered value there) and restart.

:::warning docker compose down -v deletes the secret
`docker compose down -v` removes the volumes, **including the secrets volume**, so the next start makes a brand-new secret and a restored backup can't be read again. Restore again (or copy the original secret back) each time (or keep it in the `sessionSecret` variable or a `SECRETS_HOST_DIR` folder, which survive `down -v`).
:::

For a [full copy of the folders](persistent-storage.md#move-to-a-new-server) no restore is needed.
