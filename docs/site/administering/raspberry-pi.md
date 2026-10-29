---
title: Raspberry Pi
summary: Run Balanced on a Raspberry Pi 4 or 5, and the MongoDB version a Pi 4 needs.
order: 132
---

# Raspberry Pi

The published image `ghcr.io/j5guy/balancedwaypoints` is multi-architecture (amd64 and arm64), so a Pi runs it the same way as any other machine: [Install with Docker](install-with-docker.md). Two things are specific to the Pi.

## 64-bit OS required

MongoDB has never shipped a 32-bit ARM image. Use Raspberry Pi OS (64-bit) or another arm64 Linux.

## Pi 4 and earlier need an older MongoDB

MongoDB 5.0 and later (and 4.4.19 and later) need CPU features the Pi 4 and older don't have; the database crashes with `Illegal instruction`. Pin MongoDB to `4.4.18` by editing the compose file you downloaded:

```bash
sed -i 's|:-mongo:7}|:-mongo:4.4.18}|' docker-compose.yml
docker compose up -d
```

Because the change is in the file itself, later `docker compose up -d` runs keep using it. A floating `mongo:4.4` tag isn't safe, since it may resolve to an affected patch release.

- Already hit the crash? Run the `sed` line from your install directory and `docker compose up -d` again.
- Saving a fresh copy of the compose file overwrites this edit; repeat the `sed` line.
- If MongoDB already started once on a newer image and wrote data, `4.4.18` can't open it. On a fresh install with nothing worth keeping, `docker compose down -v` clears the volumes.
- A **Pi 5** has the required CPU features and works with the default `mongo:7`.

## Backups on a USB drive

To keep backups on a USB drive, mount the drive at a fixed folder on the Pi (for example `/mnt/budgetbackup`, through `/etc/fstab` so it's there after a reboot), then mount that folder at `/app/backups`: see [Backup location](backup-and-restore.md#backup-location). If the drive is unplugged or remounted while Balanced runs, **Check location** reports an error such as `EIO`. Plug it back in, remount it, then run `docker compose up -d --force-recreate app`.

:::note End of life
MongoDB 4.4.18 is past MongoDB's own end of life. That's fine for a home Pi, but plan to move to a Pi 5 or an external, supported MongoDB when you can.
:::
