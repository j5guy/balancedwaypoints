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
{ "meta": { "app": "balancedwaypoints", "scope": "site", "userId": null, "dumpedAt": "...", "recovery": { /* envelope or null */ } },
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

## Recovery envelope

`services/backup/recoveryEnvelope.js` seals the session secret under an admin's passphrase: scrypt (N 2^16, r 8, p 1, a 16-byte salt) derives a key, AES-256-GCM encrypts the secret, and the envelope `{ v, kdf, N, r, p, salt, iv, data, fp }` is stored in `settings.backup.recoveryEnvelope` (with `recoverySetAt`) by `PUT /api/admin/settings/backup/recovery` (`backupService.setRecoveryPassphrase`; passphrase 12 to 200 characters, confirmed). `fp` is a short HMAC fingerprint of the secret. The passphrase and the unwrapped secret are never stored.

`dumpDatabase` copies the envelope into `meta.recovery` of site backups only, and only if `fp` matches the secret in use (`currentRecoveryEnvelope`): an envelope made for an older secret would hand a new machine the wrong key, so it is left out and a warning is logged, and `recoveryStatus` reports it as not current on the Admin > Backups page. `unwrapSecret` refuses parameters above N 2^20, r 16 or p 4 so a crafted file can't make a guess expensive. `scripts/recoverSecret.js <file>` reads `meta.recovery`, unwraps it (passphrase from a hidden prompt or `RECOVERY_PASSPHRASE`) and writes `<secrets dir>/session-secret` (mode 0600, the replaced file kept as `session-secret.replaced-<time>`); the entrypoint reads that file at the next start unless `sessionSecret` is already set in the environment. Personal backups carry no envelope.

## Restoring

`restoreFromBuffer` / `restoreFromFile` gunzip, parse and call `restoreDump`:

- A site restore refuses a user-scope file; a user restore refuses a file for a different user (`meta.scope`/`meta.userId`).
- It first reads every collection **present in the dump and known to the app** (a file that can't be decoded is refused). A user restore then runs `checkUserFile` (`restoreValidation.js`): every document must have the restoring user as `owner` and a unique `_id` that isn't held by another owner, and every reference to an owner-scoped model (found from the schema, including inside splits; the setCategory and setProject action values of a rule are plain strings the schema cannot show, so `ruleActionLinks()` reads them and checks the ones that look like ids) must not point at a record owned by someone else. A file that fails is refused with nothing deleted. Dangling references are allowed.
- It then snapshots the existing documents (all of them for a site restore; only the user's for a user restore), and for each collection **deletes** them and inserts the dumped ones in batches of 500 (`ordered: false`). Collections absent from the file are left alone.
- A standalone MongoDB has no transactions, so a failure (a duplicate key, the `syncKey` or SimpleFIN link index) is undone by hand in `rollBack`: each collection reached is emptied and given its snapshot back, and the error says whether that worked. It is not crash-safe: if the process dies mid-restore, a mix remains.
- A site restore replaces `users` and `settings` too.
- A `BackupRun` is recorded for the restore.
- After the inserts, a site restore calls `ownerKeys.load()` so the restored people's key salts are usable at once (nothing else loads them until the once-a-minute refresh, and every encrypted field fails without its key). `nothingReadable` (`restoreReadable.js`) then tries up to 25 top-level `<name>Iv`/`<name>Ciphertext` values from the file with this install's keys; if some were encrypted and none opened, the file was written under a different `sessionSecret`, so `rollBack` puts everything back and the restore fails with the "different session secret" message. One unreadable value is not enough (a deleted person's leftovers), and a file with nothing encrypted passes. Nested values (split notes, a user's `smtp`) aren't sampled.
- `restoreDump` itself refreshes nothing else; `recoveryRestore.restoreSite` (below) reloads the backup cron tasks, cached timezone and link address afterward. Other callers of `restoreFromBuffer` do not.
- A mismatch failure carries `secretMismatch: true` and `needsPassphrase` (true when the file has a recovery envelope), so the caller can ask for the passphrase.

### Restoring with the secret (`services/backup/recoveryRestore.js`)

`restoreSite(buffer, { passphrase, trigger, triggeredBy, destination })` is what both the first-run page and Admin > Backups call; it replaces running `scripts/recoverSecret.js` and restarting. With a passphrase and a file that carries an envelope it:

1. opens the envelope (`unwrapSecret`; a wrong passphrase answers `wrongPassphrase` and changes nothing);
2. if the secret differs from the one in use (`fingerprint`), checks `secretChangeProblem()`: refuses when `process.env.sessionSecret` is set and doesn't match `<SECRETS_DIR>/session-secret` (it comes from the environment, which the app can't edit and which would win at the next start), or when the secrets folder isn't writable;
3. `saveSecret`: copies the old file to `session-secret.replaced-<time>`, writes the new one (mode 0600), then `applySecret`: sets `process.env.sessionSecret`, `ownerKeys.clearDerived()` (derived keys were built from the old secret) and `middleware/session.setSecret()` (express-session reads its secret only when created, so the session middleware is a thin wrapper that rebuilds it; this also drops every session, which were signed with the old secret). CSRF and the other secret uses already read `process.env` per call;
4. runs `backupService.restoreFromBuffer`; on any error it calls the undo from step 3, which puts the file and the running secret back;
5. on success reloads the backup schedule, default timezone and email link address.

`secretRestored: true` in the result tells the page that every session has ended. One restore runs at a time (a module flag). `SECRETS_DIR` is read on every call so tests can point it at a temporary folder.

**First-run page.** `controllers/setupRestoreController.js`: `GET /auth/restore` (page) and `GET /api/auth/setup-restore/files`, `POST /api/auth/setup-restore/upload` (multipart, `backupUpload`, 250 MB), `POST /api/auth/setup-restore/file` (`{ name, passphrase }`, a file in `/app/backups`). Every one answers 403 unless `usersDb.count() === 0` and demo mode is off, which is the same moment the first sign-up becomes the administrator, so it opens nothing a visitor could not already do. On the upload route the check is the `requireOpen` middleware, placed **before** `backupUpload.single('file')`: multer buffers the whole body in memory (up to 250 MB) before any handler runs, so a check inside the handler would let anyone who can reach an already set-up install make the process hold a quarter of a gigabyte per request before the 403. A closed install now answers 403 with `Connection: close` without multer reading anything. `oneUploadAtATime` then allows a single upload in memory at a time on a fresh install (429 otherwise; the slot is freed on `finish` or `close`). They are CSRF-checked like the rest of `/api` and limited to 20 an hour per address (`setupRestoreLimiter`). The landing and sign-up pages show the link only while the install is empty.

## Scheduling

`buildCronExpression({frequency, time, dayOfWeek})` produces `m h * * *` or `m h * * d`. `reloadSite()` and `reloadUser(id)` stop and re-arm the tasks whenever settings are saved; `reloadAll()` arms everything at boot; `stopUser(id)` runs when a user is deleted. Times are the process clock (`America/New_York`).

## Related exports

Personal "Download my data" (`services/export/personalExport.js`) is a separate, readable JSON export; see [CSV import and export](csv-import-export.md).

## Practical notes

- A backup is only restorable with the same `sessionSecret` (and, for user restores, the same user id and salt).
- Large databases mean large memory use during a backup; there is no streaming.
- Retention is per scope; personal and site backups share the same folder, distinguished by file name.
