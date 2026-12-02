---
title: Install with Docker
summary: Run Balanced Waypoints and MongoDB with one Docker Compose file.
order: 131
---

# Install with Docker

:::tip Easiest way: the Waypoints Gateway
If you would rather click through than edit files, start the **Waypoints Gateway** with `PRESELECT=balanced docker compose up -d`. It sets up HTTPS (a built-in proxy, or settings for your own), installs Balanced and its database, and later updates Balanced with one click. The rest of this page is the manual way.
:::

Balanced runs as one container plus a MongoDB container, described by a single `docker-compose.yml`. There is no `.env` file and no setup wizard.

## What you need

- A Linux, macOS or Windows machine with **Docker** and **Docker Compose v2** (`docker compose`).
- About 1 GB of free memory and a few hundred MB of disk, plus room for your data.
- Raspberry Pi 4 or earlier? Read [Raspberry Pi](raspberry-pi.md) first.

## Install

1. Create a folder, such as `balancedwaypoints`, and save the compose file below into it as `docker-compose.yml`.
2. From that folder, start Balanced and watch its log:

```bash
docker compose up -d && docker compose logs app
```

The logs print `Balanced Waypoints server running at http://localhost:5570`. Open that address and sign up. The first account becomes the administrator ([First steps](first-steps.md)).

Every setting is an `environment:` entry in that file. Edit it and run `docker compose up -d` again to apply a change.

::: details The docker-compose.yml file to save
```yaml
services:
  app:
    image: ghcr.io/j5guy/balancedwaypoints:latest
    container_name: balancedwaypoints-app
    pull_policy: always
    restart: unless-stopped
    environment:
      PORT: "5570"
      WEB_FQDN: localhost
      WEB_PROTOCOL: http
      # APP_BASE_URL: https://budget.example.com
      ADMIN_EMAIL: ""
      ADMIN_PASSWORD: ""
      CURRENCY_SYMBOL: "$$"
      # SMTP_HOST: smtp.example.com
      # SMTP_PORT: "587"
      # SMTP_USER: ""
      # SMTP_PASS: ""
      # MAIL_FROM: "Balanced Waypoints <noreply@example.com>"
      # DEFAULT_TIMEZONE: "America/New_York"
      # DISABLE_SIGNUP: "true"
      LDAP_ENABLED: "false"
      LDAP_URL: ""
      LDAP_BIND_DN: ""
      LDAP_BIND_PASSWORD: ""
      LDAP_SEARCH_BASE: ""
      LDAP_SEARCH_FILTER: ""
      mongoHost: mongo
      mongoPort: "27017"
      mongoDBName: balancedwaypoints
      mongoUser: ""
      mongoPass: ""
      MONGO_URI: ""
    ports:
      - "5570:5570"
    depends_on:
      mongo:
        condition: service_healthy
    volumes:
      - ${UPLOADS_HOST_DIR:-uploads-data}:/app/public/uploads
      - ${LOGS_HOST_DIR:-logs-data}:/app/logs
      # Backups are always written to /app/backups. For a NAS or USB disk,
      # set BACKUP_HOST_DIR or replace the line, e.g. /mnt/budgetbackup:/app/backups
      - ${BACKUP_HOST_DIR:-backups-data}:/app/backups
      - ${SECRETS_HOST_DIR:-secrets-data}:/app/.secrets
      - ${DATA_HOST_DIR:-appdata-data}:/app/.data
    networks:
      - default

  mongo:
    image: ${MONGO_IMAGE:-mongo:7}
    container_name: balancedwaypoints-mongo
    restart: unless-stopped
    volumes:
      - ${MONGO_HOST_DIR:-mongo-data}:/data/db
    healthcheck:
      test: ["CMD-SHELL", "mongosh --quiet --eval \"db.adminCommand('ping')\" || mongo --quiet --eval \"db.adminCommand('ping')\""]
      interval: 5s
      timeout: 5s
      retries: 20
    networks:
      - default

volumes:
  mongo-data:
  uploads-data:
  logs-data:
  backups-data:
  secrets-data:
  appdata-data:

networks:
  default:
```
:::

## The settings you will most likely change

- **`WEB_FQDN`** and **`WEB_PROTOCOL`**: the hostname or IP, and the scheme, that people use. They set the address printed in the log and the links in emails. A container can't discover its own LAN address, so set `WEB_FQDN` to something your other devices can reach. See [Reverse proxy and HTTPS](reverse-proxy-and-https.md).
- **`APP_BASE_URL`**: the full public address (for example `https://budget.example.com`). Overrides the two above for email links.
- **`ADMIN_EMAIL`** / **`ADMIN_PASSWORD`**: set both to have an administrator account created at startup. Leave either blank and nothing is created. `ADMIN_EMAIL` alone is not safe with open sign-up: it makes that address an administrator when it signs up, but only while the server has no administrator, and anyone can type an address. Prefer setting both.
- **`sessionSecret`**: the master secret behind encryption and sessions. A unique one is generated on first start; back up the `.secrets` volume, or set your own value. See [Data encryption](data-encryption.md#where-the-keys-come-from).
- **`mongo*`** / **`MONGO_URI`**: point at the bundled MongoDB (default) or your own. The bundled one has no password and is only reachable inside the Docker network.
- **`SMTP_*`** and **`MAIL_FROM`**: a site mail server. See [Email and password resets](email-and-password-resets.md).

The full list is in [Environment variables](environment-variables.md).

:::tip Customizing the compose file
Everything you change lives in your `docker-compose.yml`. Saving a fresh copy over it wipes those changes. To update, you never need to replace it: see [Updates](updates.md).
:::

## Stop, start, uninstall

```bash
docker compose stop        # stop
docker compose up -d       # start / apply changes
docker compose down        # remove the containers, keep the data
docker compose down -v     # DESTRUCTIVE: also deletes the named volumes (all data)
```

Before relying on this for real data, read [Persistent storage](persistent-storage.md).
