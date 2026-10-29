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

Backups, site and personal, are always written to `/app/backups` inside the container. There is no destination setting in the app. The sample compose file maps that folder to the `backups-data` volume, or to the host path in `BACKUP_HOST_DIR`.

To back up to a NAS or another disk, mount it there in `docker-compose.yml`, in the app service's `volumes:`:

```yaml
    volumes:
      - /mnt/nas/balanced-backups:/app/backups
```

(or set `BACKUP_HOST_DIR=/mnt/nas/balanced-backups` and keep the line as `${BACKUP_HOST_DIR:-backups-data}:/app/backups`), then run `docker compose up -d`. The mounted folder must be writable by the container. Click **Check location** to confirm the folder exists and is writable.

If you used an older version that let you type a destination, that setting is ignored now. Anything backed up since then is in `/app/backups`; move older files across if you want them together.

### Schedule

Choose **Frequency** (**Off — manual only**, **Daily**, **Weekly**), **Time of day**, **Day of week** (weekly) and **Keep this many backups** (1 to 100; older ones are deleted automatically after each run). Times follow the server clock (America/New_York). Click **Save**. If a scheduled backup fails every admin is emailed (via their own mail server, or the site's).

### Run, download, delete

**Run backup now** creates a file immediately. **Backup files** lists **File**, **Size** and **Created** with **Download**, **Restore** and **Delete**. **Recent runs** shows the history (**When**, **Action**, **Trigger**, **Status**, **Detail**).

### Restore

- **Restore** on a listed file, or **Restore from an uploaded file** then **Restore from upload** (uploads up to 250 MB).
- A restore **replaces** every collection in the file with its contents: "This replaces all current data with the contents of the backup." It can't be undone, so take a fresh backup first. Everyone should expect to log in again afterward.

## What is in a backup

A site backup is a gzip-compressed JSON file named `balancedwaypoints-backup-site-<timestamp>.json.gz`. It contains every collection **except** backup history and pending password-reset links: users (including password hashes and each person's encryption salt), accounts, transactions, budgets, payees, rules, schedules, settings (including LDAP and mail settings), the license record and so on.

Sensitive text fields (notes, payee details, customer details, SimpleFIN and mail passwords, the LDAP bind password) are stored **encrypted** in the backup exactly as in the database. That means:

- A backup can only be read by an install with the **same session secret**. Back up the `.secrets` folder (or your `sessionSecret` value) alongside the backups. See [Data encryption](data-encryption.md).
- The rest (amounts, dates, account and category names, password hashes) is readable. Store backup files as carefully as the database itself, and copy them **off** the server.
- Backups are files on the same disk as your data by default. A backup that sits only on the server doesn't protect you from losing the server.

Settings kept in `/app/.data` (HTTPS on/off, log export, metrics) and the TLS certificate are not part of a backup.

## Restore onto a new server

1. Install a fresh Balanced ([Install with Docker](install-with-docker.md)).
2. Put the **original session secret** in place: copy the old `.secrets/session-secret` into the new `.secrets` folder, or set the `sessionSecret` environment variable, before starting.
3. Start it, then restore the backup from **Admin > Backups** (you may need a license first; the backup contains the license record).

For a [full copy of the folders](persistent-storage.md#move-to-a-new-server) no restore is needed.
