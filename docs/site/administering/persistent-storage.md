---
title: Persistent storage
summary: What each volume holds, how to keep your data in folders you control, and how to move to a new server.
order: 133
---

# Persistent storage

## What lives where

| Container path | Compose variable (host folder) | Holds |
|---|---|---|
| MongoDB `/data/db` | `MONGO_HOST_DIR` | **Your budget data.** Losing it loses everything. |
| App `/app/.secrets` | `SECRETS_HOST_DIR` | The **session secret** (`session-secret`) every encrypted field is derived from, plus the TLS certificate and key if you enable HTTPS. |
| App `/app/backups` | `BACKUP_HOST_DIR` | Backup files made by [Backup and restore](backup-and-restore.md). This is the only place backups are written; to back up to a NAS or USB disk, mount it here ([Backup location](backup-and-restore.md#backup-location)). |
| App `/app/logs` | `LOGS_HOST_DIR` | `combined.log` and `error.log`. |
| App `/app/public/uploads` | `UPLOADS_HOST_DIR` | Reserved for uploads; unused by current features. |
| App `/app/.data` | `DATA_HOST_DIR` | `logExportSettings.json`: the settings from **Admin > Settings** for HTTPS on/off, log export and metrics. |

By default each is a Docker **named volume**, stored wherever your Docker keeps volumes. That works, but it's hard to find, back up or move.

## Keep data in folders you control

```bash
mkdir -p /opt/balancedwaypoints/data/{mongo,uploads,logs,backups,secrets,appdata}
sudo chown 999:999 /opt/balancedwaypoints/data/mongo   # the mongo image runs as uid 999
```

Then edit the `volumes:` lines in `docker-compose.yml`, replacing the part before the colon:

```yaml
    volumes:       # in the app service
      - /opt/balancedwaypoints/data/uploads:/app/public/uploads
      - /opt/balancedwaypoints/data/logs:/app/logs
      - /opt/balancedwaypoints/data/backups:/app/backups
      - /opt/balancedwaypoints/data/secrets:/app/.secrets
      - /opt/balancedwaypoints/data/appdata:/app/.data
```

```yaml
    volumes:       # in the mongo service
      - /opt/balancedwaypoints/data/mongo:/data/db
```

Run `docker compose up -d`. The named volumes at the bottom of the file are then unused and can be removed from it. Set this up **before** you have real data; migrating out of a named volume later means copying from `/var/lib/docker/volumes/...` by hand.

Back up the **mongo** and **secrets** folders together and treat the secrets folder like a disk encryption key: see [Data encryption](data-encryption.md).

## Where the admin settings are stored

HTTPS on/off, log export and metrics from **Admin > Settings** are kept in `/app/.data`, which the compose file mounts as the `appdata-data` volume (or `DATA_HOST_DIR`), so they survive updates. If you started from an older compose file that doesn't have that line, add `- ${DATA_HOST_DIR:-appdata-data}:/app/.data` to the app's `volumes:` (and `appdata-data:` under `volumes:` at the bottom), or set `SETTINGS_IN_DATABASE: "true"` to keep an encrypted copy of these settings in MongoDB instead; they are restored at start-up before the server begins listening.

## Move to a new server

1. `docker compose down` (without `-v`) on the old server.
2. Copy the whole data folder tree and your edited `docker-compose.yml` to the new server.
3. `docker compose up -d` there. No export or import is needed.

If you only have a [site backup](backup-and-restore.md) instead of the folders, install a fresh Balanced and click **Restore from a backup** on its welcome page: with your recovery passphrase it brings back the data and the session secret together, with nothing to type on the server. Without a passphrase the install needs the **same session secret** first (copy `/app/.secrets/session-secret`, or set the `sessionSecret` variable); see [Restore onto a new server](backup-and-restore.md#restore-onto-a-new-server). Otherwise encrypted fields can't be read.

## Uninstall

`docker compose down -v` removes the containers **and** named volumes: all data, backups and the session secret. Leave off `-v` to keep them.
