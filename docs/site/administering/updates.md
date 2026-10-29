---
title: Updates
summary: How to update Balanced, how the update check works and how to roll back.
order: 143
---

# Updates

## Update

From the folder with your `docker-compose.yml`:

```bash
docker compose pull && docker compose up -d
```

The compose file sets `pull_policy: always`, so plain `docker compose up -d` also fetches the newest image. There's no separate update script, and your volumes (data, secrets, backups) are untouched. People are signed out because sessions live in memory.

Database indexes are created automatically at start-up. Occasionally a release needs a one-time script; the release notes ([What's new](../help/whats-new.md)) say so. **Back up first** ([Backup and restore](backup-and-restore.md)) before a major version.

:::note Coming from a version before 1.5.15?
Backups now always go to `/app/backups`, and the **Destination path** box is gone. If your backups were set to a host folder, add the mount at `/app/backups` and use **Check location**. See [Upgrading from a version before 1.5.15](backup-and-restore.md#upgrading-from-a-version-before-1515).
:::

To update on a schedule, wire up your own cron entry, for example weekly: `0 3 * * 0 cd /path/to/balancedwaypoints && docker compose up -d`.

## Admin > Updates

**Admin > Updates** shows the **Running version**, the **Latest available** version, a **Status**, **Last checked**, and a **Check now** button. Balanced looks at the image registry (ghcr.io) for the highest version tag. It is informational only: nothing updates automatically.

Under **Check schedule**, **Check every** *N* **hours** (1 to 168) sets how often it checks; the check also runs at start-up. Any interval from 1 to 168 hours is honored.

When a newer version exists, every signed-in user sees **Update Available! (vX.Y.Z)** in the footer; clicking it shows the command above and tells non-administrators to tell you.

## Roll back

Set the image to a specific version instead of `latest` in your compose file (for example `ghcr.io/j5guy/balancedwaypoints:1.2.2`), remove `pull_policy: always` and run `docker compose up -d`. Restore a backup if the newer version had changed your data.

## Uninstall

`docker compose down` stops and removes the containers and keeps the data. `docker compose down -v` also deletes the named volumes (all data, backups and the session secret).
