---
title: Command-line tools
summary: "The helper scripts in the container: create users, migrate data and repair settings."
order: 146
---

# Command-line tools

The scripts live in `/app/scripts`. Run them against the running container with `exec`:

```bash
docker compose exec app node scripts/<name>.js [arguments]
```

Scripts that read or write encrypted data need the session secret in their environment. A shell started with `exec` doesn't have it (the container's start-up script reads it from `/app/.secrets/session-secret` and exports it only for the server). Use `run` instead, which goes through the same start-up script, or pass the value yourself:

```bash
docker compose run --rm app node scripts/migrateToOwnerKeys.js
# or, against the running container:
docker compose exec app sh -c 'sessionSecret="$(cat /app/.secrets/session-secret)" node scripts/migrateToOwnerKeys.js'
```

(If you set the `sessionSecret` variable in the compose file you don't need either trick.) **Back up the database before any script that changes data.**

| Script | What it does |
|---|---|
| `createUser.js <email> --password <pw> [--admin]` | Creates a local account, or promotes an existing one with `--admin`. Handy before anyone can reach the sign-up page, or to recover admin access. |
| `bootstrapAdmin.js` | Run automatically at every start: creates the `ADMIN_EMAIL` account when both `ADMIN_EMAIL` and `ADMIN_PASSWORD` are set. An existing account is not changed (so an administrator you demoted stays demoted); it is promoted, with a warning in the log, only if the server has no administrator at all. |
| `encryptExistingData.js` | One-time: encrypts notes and payee details written before field encryption existed. Safe to re-run. |
| `migrateToOwnerKeys.js [--apply]` | Moves data from the shared encryption key to per-person keys. Dry run without `--apply`. **Stop the app first** when applying. |
| `migrateToOwnership.js <owner-email>` | One-time, for installs that predate per-person data: assigns every existing document to one user. |
| `convertToTransfers.js "<category A>" "<category B>" "<account A>" "<account B>" [--apply]` | Pairs transactions that were categorized as stand-ins for transfers (for example "To Savings" and "From Savings") into real transfers. Dry run unless `--apply`; names must match exactly. |
| `recoverSecret.js <backup file> [--yes]` | The command-line version of what **Restore from a backup** does in the browser (you normally don't need it): opens the recovery envelope in a site backup with your recovery passphrase and saves the session secret to `.secrets/session-secret` (keeping a copy of the one it replaces). Run it before restoring, then restart. See [Restore onto a new server](backup-and-restore.md#restore-onto-a-new-server). |
| `dedupeScheduledTransactions.js [--apply]` | Removes schedule occurrences that were posted more than once (it keeps a reconciled row, else the oldest, and removes both sides of a transfer). Dry run without `--apply`; restart the app afterward. Run it when the "Needs attention" banner asks you to. |
| `normalizeSyncedDates.js [--apply]` | One-time cleanup for transactions imported by bank sync before 1.9.4, which kept the bank's time of day, so an evening purchase on the last day of a month sat on the next day and in the next month's budget. Gives each one the calendar day it fell on in its owner's time zone (the person's own setting, else the admin default). Dry run without `--apply` (per person: how many rows, how many move to another day); `--apply` changes only the date. Back up first: budget and report numbers for the affected months change to match the register. |
| `fixBadBudgetMonths.js [--apply]` | Finds budget amounts saved under a month that doesn't exist (such as `2026-13`), which never show on any month page but still reduce Ready to Assign in the months after them. Dry run without `--apply`; `--apply` deletes them and gives the amount back to Ready to Assign. Only needed if an API script or a typo in an address wrote one before 1.6.3. |
| `fixCategoryGroupIndex.js` | One-time repair: drops old unique indexes that weren't scoped by owner. |
| `clearLdapBindPassword.js` | Clears an LDAP bind password that can't be decrypted (copied from another server) so the LDAP page loads again; re-enter the password afterward. |

Most installs only ever need `createUser.js`.
