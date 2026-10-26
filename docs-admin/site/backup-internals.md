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

`runBackup(ctx, {trigger, triggeredBy})`: resolve the destination (setting, else the default `<app>/backups`; see Destination confinement below), create the default folder if needed, probe writability (writes and deletes a temp file), dump, gzip, write the file, apply retention (sort matching names, delete all but the newest `retentionCount`), and record a `BackupRun`. Failures are recorded and returned, not thrown. The whole dump is held in memory.

## Destination confinement

File names are locked to a pattern, and the destination folder is too: it must be `DEFAULT_DIR` (`<app>/backups`, the `BACKUP_HOST_DIR` mount) or a subfolder. Otherwise a destination would let a backup write, list, delete or restore in any folder the process can reach.

- `normalizeDestination(input)` does `path.resolve(DEFAULT_DIR, input)` (relative input is under the backups folder) and returns `null` unless the result stays inside it.
- `parseBackupSettingsInput` rejects a bad destination with a `400` before it is saved, stores the default as `null`, and limits `retentionCount` to 1 through `MAX_RETENTION_COUNT` (100).
- `checkDestination` (the **Check location** button, and every run) applies the same rule and also compares `fs.realpath` of the folder with the real backups folder, so a symlink inside it can't point outside.
- `resolveDestination` re-validates what is stored, so a value saved by an older version is ignored: it logs a warning and uses the default folder.

## Restoring

`restoreFromBuffer` / `restoreFromFile` gunzip, parse and call `restoreDump`:

- A site restore refuses a user-scope file; a user restore refuses a file for a different user (`meta.scope`/`meta.userId`).
- For each collection **present in the dump and known to the app**, it **deletes** the existing documents (all of them for a site restore; only the user's for a user restore) and inserts the dumped ones in batches of 500 (`ordered: false`). Collections absent from the file are left alone. It is not transactional: an error part-way leaves a mix.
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
- Retention and the default destination are per scope; the personal default is the same folder as the site's, distinguished by file name.
