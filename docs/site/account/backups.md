---
title: Back up and restore your data
summary: Back up just your own data on a schedule or on demand, restore it, and download a readable copy.
order: 116
---

# Back up and restore your data

**My Account > Backups** backs up **only your own data** (accounts, transactions, budgets, rules, schedules, payees, tags and anything else you own), never anyone else's. An administrator can also back up the whole site; see [Backup and restore (administrators)](../administering/backup-and-restore.md).

## Backup location

Backups are files saved on the server, in the backups folder shown on the page. You can't choose a different folder here. To keep them on a NAS or another disk, an administrator mounts that location as `/app/backups` in the server's `docker-compose.yml` (see [Backup and restore](../administering/backup-and-restore.md#backup-location)). Click **Check location** to confirm the folder exists and is writable. If it reports an error, tell your administrator ([If Check location fails](../administering/backup-and-restore.md#if-check-location-fails)).

## Schedule

- **Frequency**: **Off — manual only**, **Daily** or **Weekly**.
- **Time of day**, and for weekly, **Day of week**. Times follow the server's clock (America/New_York).
- **Keep this many backups** (1 to 100): older ones are deleted automatically once this limit is passed.

Click **Save**. "On failure, you'll be emailed (via your own configured mail server) with the error", or via the site's mail server if you have none.

## Run now

Click **Run backup now**. The new file appears under **Backup files** (**File**, **Size**, **Created**), each with **Download**, **Restore** and **Delete** buttons. **Recent runs** lists the last runs with their **When**, **Action**, **Trigger**, **Status** and **Detail**.

## Restore

- From a listed file: click **Restore** and confirm.
- From a file on your computer: under **Restore from an uploaded file** choose the file and click **Restore from upload**.

"This replaces your data with the contents of the backup — it can't be undone." Only a backup of your own account can be restored. A file made for another person is refused, and so is any file containing records that belong to someone else or that link to someone else's accounts, bank connections, or the categories and projects a rule sets. A refused restore changes nothing. If a restore fails part-way (for example because two records clash), Balanced puts your data back as it was and tells you so. Take a fresh backup first if unsure.

## Download my data

**Download my data** gives a readable JSON copy of everything you own, to keep or move elsewhere. It isn't a restorable backup. See [Export your data](../import-sync/export-your-data.md).

:::warning Keep backups safe
Backup files hold your data in the same encrypted form the database does (notes and payee details stay encrypted), but amounts, dates and categories are readable. Treat them like your financial records and store copies off the server too.
:::
