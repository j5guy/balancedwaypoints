---
title: Backup internals
summary: "How site and personal backups are produced and restored, and what the files contain."
space: administration
path: balanced-backup-internals
parent: balanced-waypoints-admin
published: true
app: balanced
tags: balanced, backup
sidebar_position: 16
---

# Backup internals

Code: `services/backup/backupService.js`, `services/backup/backupScheduler.js`, `services/jobs/backupJob.js`, `services/database/backupRuns.js`, `models/backupRun.js`, `public/js/backupPanel.js`, and the controllers `adminController.js` (site) and `accountController.js` (personal). Operator view: [Backup and restore](/balanced-waypoints/administering/backup-and-restore).

## Scopes

`ctx = { scope: 'site' }` or `{ scope: 'user', userId }`. The same functions serve both; the controllers differ only in the context they pass.

| | Site | User |
|---|---|---|
| Settings | `Settings.backup` | `User.backup` |
| Collections dumped | every registered Mongoose model **except** `BackupRun` and `PasswordReset` | only models that have an `owner` field, filtered to that owner |
| File name | `balancedwaypoints-backup-site-<ts>.json.gz` | `balancedwaypoints-backup-user-<userId>-<ts>.json.gz` |
| Failure email | every admin | that user |

`<ts>` is an ISO timestamp with `:` and `.` replaced by `-`. The listing, download, delete and restore endpoints accept a file name only if it fully matches the scope's pattern, so nothing outside the destination can be addressed.

## Format

A gzip-compressed JSON document:

```json
{ "meta": { "app": "balancedwaypoints", "scope": "site", "userId": null, "dumpedAt": "..." },
  "collections": { "<collection name>": [ /* MongoDB Extended JSON documents */ ] } }
```

Documents are the raw stored form (`collection.find()`), serialized with BSON EJSON so ObjectIds and dates survive. Encrypted fields are therefore ciphertext; `users` includes `passwordHash` and `keySalt`.

## Running a backup

`runBackup(ctx, {trigger, triggeredBy})`: use the backups folder (see Backup location below), create it if needed, probe writability (writes and deletes a temp file), dump, gzip, write the file, apply retention (sort matching names, delete all but the newest `retentionCount`), and record a `BackupRun`. Failures are recorded and returned, not thrown. The whole dump is held in memory.

## Backup location

File names are locked to a pattern, and the folder is fixed: `DEFAULT_DIR` (`<app>/backups`, the `/app/backups` mount, `BACKUP_HOST_DIR` in the sample compose file). There is no destination setting, so a backup can't write, list, delete or restore in any other folder the process can reach. To store backups elsewhere, change the mount in `docker-compose.yml`.

- `resolveDestination` returns `DEFAULT_DIR`. `checkDestination` (the **Check location** button) takes no input and probes that the folder exists, is a directory and is writable.
- `parseBackupSettingsInput` validates frequency, time, day of week and `retentionCount` (1 through `MAX_RETENTION_COUNT`, 100); it ignores any `destination` in the body.
- `backup.destination` still exists in `models/settings.js` and `models/user.js` only as a legacy field; nothing reads or writes it.

## Restoring

`restoreFromBuffer` / `restoreFromFile` gunzip, parse and call `restoreDump`:

- A site restore refuses a user-scope file; a user restore refuses a file for a different user (`meta.scope`/`meta.userId`).
- It first reads every collection **present in the dump and known to the app** (a file that can't be decoded is refused). A user restore then runs `checkUserFile` (`restoreValidation.js`): every document must have the restoring user as `owner` and a unique `_id` that isn't held by another owner, and every reference to an owner-scoped model (found from the schema, including inside splits) must not point at a record owned by someone else. A file that fails is refused with nothing deleted. Dangling references are allowed.
- It then snapshots the existing documents (all of them for a site restore; only the user's for a user restore), and for each collection **deletes** them and inserts the dumped ones in batches of 500 (`ordered: false`). Collections absent from the file are left alone.
- A standalone MongoDB has no transactions, so a failure (a duplicate key, the `syncKey` or SimpleFIN link index) is undone by hand in `rollBack`: each collection reached is emptied and given its snapshot back, and the error says whether that worked. It is not crash-safe: if the process dies mid-restore, a mix remains.
- A site restore replaces `users`, `settings` and `licenses` too.
- A `BackupRun` is recorded for the restore.
- Nothing refreshes in-memory state afterward: backup cron tasks, cached timezone and link address aren't re-read until restart; owner keys reload within 60 seconds.

## Scheduling

`buildCronExpression({frequency, time, dayOfWeek})` produces `m h * * *` or `m h * * d`. `reloadSite()` and `reloadUser(id)` stop and re-arm the tasks whenever settings are saved; `reloadAll()` arms everything at boot; `stopUser(id)` runs when a user is deleted. Times are the process clock (`America/New_York`).

## Related exports

Personal "Download my data" (`services/export/personalExport.js`) is a separate, readable JSON export; see [CSV import and export](csv-import-export.md).

## Practical notes

- A backup is only restorable with the same `sessionSecret` (and, for user restores, the same user id and salt).
- Large databases mean large memory use during a backup; there is no streaming.
- Retention is per scope; personal and site backups share the same folder, distinguished by file name.
