---
title: Overview
space: balanced-waypoints
published: true
app: balanced
tags: docker, install, self-hosted, hosted
sidebar_position: 1
---

:::note Best on a desktop browser
Balanced is designed for a **desktop browser**. Budgets, registers, reports and rules show a lot of information at once,
and it needs the room of a larger screen. It will open on a tablet or a phone, but it isn't designed for them.
:::

Balanced Waypoints is envelope budgeting for people who'd rather self-host their financial data than
hand it to a subscription service. Every dollar you have gets assigned to a category before you spend
it — the same discipline as the envelope-in-a-drawer method, just with a rolling balance, split
transactions, import rules, and optional bank sync doing the bookkeeping for you. It's
Quicken/Actual-Budget-shaped, but it's your database, your backups, and your server. Every user's data
is fully isolated by default — one deployment can host any number of separate people, each with their
own private budget, with optional per-account sharing rather than a shared "household" pool.

You can use it as a hosted subscription (we run it for you — updates, backups, and uptime handled)
or self-host it yourself; the underlying project is open source under the Elastic License 2.0.

## Getting started

**Hosted:** sign up from the [Balanced product page](https://allthewaypoints.com/products/balancedwaypoints)
on allthewaypoints.com. No install required — log in and start budgeting. (Step by step: [signing up and logging in on the hosted version](using-the-app.md#hosted-signing-up-and-logging-in).)

**Self-hosted:** Docker Compose only — one self-contained file, nothing else to install first. Save the
following as `docker-compose.yml` in a new directory (for example `balancedwaypoints/`):

> **On a Raspberry Pi 4 or earlier?** Mongo crashes on boot with the default image — run the extra
> `sed` line shown right after this file before starting it. A Pi 5 doesn't need this — see
> [Raspberry Pi](#raspberry-pi) below for why.

::: details Show the docker-compose file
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
      LICENSE_SERVER_URL: ""
      LICENSE_OFFLINE_PUBLIC_KEY_JWK: ""
    ports:
      - "5570:5570"
    depends_on:
      mongo:
        condition: service_healthy
    volumes:
      - ${UPLOADS_HOST_DIR:-uploads-data}:/app/public/uploads
      - ${LOGS_HOST_DIR:-logs-data}:/app/logs
      - ${BACKUP_HOST_DIR:-backups-data}:/app/backups
      - ${SECRETS_HOST_DIR:-secrets-data}:/app/.secrets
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

networks:
  default:
```
:::

**Raspberry Pi 4 or earlier**, run this first — it pins Mongo to a version that runs on your hardware,
right in the compose file, so every later `docker compose up -d` (including updates) keeps using it:

```bash
sed -i 's|:-mongo:7}|:-mongo:4.4.18}|' docker-compose.yml
```

Then start it:

```bash
docker compose up -d && docker compose logs app
```
Every setting lives as an `environment:` entry directly in that file — edit it and run
`docker compose up -d` again to apply changes. The notable ones:

- **`WEB_FQDN`/`WEB_PROTOCOL`** — the hostname/IP and scheme this app is reachable at. They set the
  URL printed in the startup log **and the links in emails** (weekly summary, reminders, password
  resets). A container can't detect its own host's LAN IP, and `WEB_FQDN` defaults to `localhost`,
  which only works on the machine running Docker — so **set `WEB_FQDN` to a name or IP your other
  devices can reach**, and `WEB_PROTOCOL` to `https` once TLS is on (see below). The app's port is
  added to links automatically (e.g. `http://192.168.1.50:5570`).
- **`APP_BASE_URL`** — optional full address for links in emails, e.g. `https://budget.example.com`.
  Wins over the three variables above. Use it behind a reverse proxy, where the port the container
  listens on isn't the one people use. You can also set it from inside the app — see
  [Email links and notifications](#email-links-and-notifications).
- **`ADMIN_EMAIL`/`ADMIN_PASSWORD`** — set both to have an admin account ready before anyone signs up.
  Leave either blank and nothing is bootstrapped — no default/weak password is ever created; the first
  account created through `/auth/signup` is always made admin regardless of this setting (see
  [First account](#first-account) below).
- **`mongoHost`/`mongoPort`/`mongoDBName`/`mongoUser`/`mongoPass`** — point at the bundled `mongo`
  service (the default) or an external MongoDB server. Set **`MONGO_URI`** instead of that whole block
  to use a `mongodb+srv://` connection string (e.g. MongoDB Atlas).
- **`LDAP_*`** — optional, alongside local accounts, never a replacement — see
  [Auth & Sessions](auth-and-sessions.md). Can also be configured later from Admin → LDAP without a
  redeploy.

The app is standalone: it publishes straight to a host port over plain HTTP by default. Two ways to
get HTTPS, either or neither:

1. **Self-service** — once the app is running, go to Admin → Settings and upload a certificate and
   private key. The app terminates HTTPS itself from then on, on the same port, no container restart
   needed (it swaps its own listener). Disable it the same way to go back to plain HTTP.
2. **Your own reverse proxy** — put Traefik, Caddy, nginx, or anything else you already run in front
   instead, and leave TLS off here — see [Reverse Proxy Setup](/self-hosting/reverse-proxy/overview)
   for guides per proxy.

Either way, set `WEB_PROTOCOL: https` in `docker-compose.yml` afterward.

**Updating a self-hosted install:**

```bash
docker compose up -d
```

The image is pulled with `pull_policy: always`, so re-running `up -d` picks up the latest release —
no separate update script.

### Customizing the compose file

Every customization you make — `environment:` values, `volumes:` paths, the Raspberry Pi `sed` edit —
lives in the `docker-compose.yml` on your machine. **Saving a fresh copy over it wipes all of them**, and you'll need to redo each one. You never need to
replace it to update: `docker compose up -d` already pulls the latest image (see
[Updating a self-hosted install](#getting-started)). Only replace it if you specifically want
compose-file changes from a newer release, and copy your existing file aside first
(`cp docker-compose.yml docker-compose.yml.bak`) so you can see and reapply what you'd changed.

### Persistent storage

By default every stateful directory — MongoDB's data, uploaded files, logs, backups, and `.secrets`
(session secret + TLS cert/key) — is a Docker-managed **named volume**. That works, but it lives
wherever your Docker install keeps its volumes (`/var/lib/docker/volumes/...` on Linux), not somewhere
you'd think to look for it, back up, or copy to a new machine.

**Recommended:** point each one at a host path instead, so your data is somewhere you control. Create
the directories first:

```bash
mkdir -p /opt/balancedwaypoints/data/{mongo,uploads,logs,backups,secrets}
sudo chown 999:999 /opt/balancedwaypoints/data/mongo   # the mongo image runs as uid 999, not root
```

Then edit the `volumes:` entries in your `docker-compose.yml` — replace the left side of each entry
(the part before the colon) with the host path. In the `app` service:

```yaml
    volumes:
      - /opt/balancedwaypoints/data/uploads:/app/public/uploads
      - /opt/balancedwaypoints/data/logs:/app/logs
      - /opt/balancedwaypoints/data/backups:/app/backups
      - /opt/balancedwaypoints/data/secrets:/app/.secrets
```

and in the `mongo` service:

```yaml
    volumes:
      - /opt/balancedwaypoints/data/mongo:/data/db
```

Once nothing references them, the named volumes in the top-level `volumes:` block at the bottom of the
file (`mongo-data`, `uploads-data`, and the rest) are unused and can be deleted. Then:

```bash
docker compose up -d
```

Of these, two matter most:

- **`/opt/balancedwaypoints/data/mongo`** — your actual budget data. Losing it is losing everything.
- **`/opt/balancedwaypoints/data/secrets`** — holds `sessionSecret`, the key every field under
  [Data encryption](#data-encryption) is derived from. Losing it doesn't just log everyone out — it
  makes every already-encrypted field (payee details, every notes/memo field) **permanently
  unreadable**, independent of whether your Mongo data itself is intact. Back these two up together,
  and treat it with the same care as a disk encryption key, not as disposable app state.

**Moving to a new Docker host:** stop the stack (`docker compose down`, without `-v`), copy the whole
`/opt/balancedwaypoints/data` tree and your edited `docker-compose.yml` to the new host, and
`docker compose up -d` there — no export/import step, no re-bootstrapping. Set this up before you have
real data in it rather than after — migrating *out of* a named volume later means locating and copying
`/var/lib/docker/volumes/<project>_mongo-data/_data` (and friends) by hand instead of just `rsync`ing a
directory you already knew the path to.

### Email links and notifications

Balanced sends a few kinds of email: the **weekly summary**, **schedule reminders**, **backup-failure
alerts** and **password resets**. Each has a button or link back into the app, and two things have to be
right for those to work: the **address** the links point at, and a **mail server** to send them.

**The link address** is resolved most-specific first:

1. **The recipient's own** — My Account → Email notifications → *Link address in emails*.
2. **The admin's** — Admin → Settings → *Email link address*, for the whole instance. Changes apply
   immediately, no restart.
3. **The environment** — `APP_BASE_URL` if set, otherwise `WEB_PROTOCOL://WEB_FQDN:PORT` from
   `docker-compose.yml`.

Enter a full web address with no trailing path, e.g. `https://budget.example.com` or
`http://192.168.1.50:5570`. If links in your emails go to `localhost` or a page that doesn't load,
either `WEB_FQDN` was never set or a reverse proxy changed the address — set the admin's address (or
`APP_BASE_URL`) to what you actually type to open Balanced.

**The mail server** — each person can add their own under My Account → Mail Server (SMTP host, port,
login). If they haven't, notification emails go out through the **site mail server** instead, which an
admin sets under Admin → Mail Server (or with the `SMTP_*` variables in `docker-compose.yml`). A
person's own server always wins. Invoices are the exception: they only go through the sender's own
server, never the site's. With neither, nothing is sent.

**Check it works.** My Account → Email notifications has a **Send test weekly summary** button. It
sends your real summary to your notification address right now (whether or not the weekly email is
switched on), tells you which mail server it used and which address its links point at, and says plainly
what's missing if it can't send.

### First account

The first person to sign up (`/auth/signup`) always becomes admin, regardless of `ADMIN_EMAIL` —
signup is always open, and every account gets its own separate, empty set of accounts/categories/
budget (see [Overview](#overview) above). `ADMIN_EMAIL` only matters for
making a *later* signup an admin too, or (combined with `ADMIN_PASSWORD`) for having an admin account
bootstrapped before anyone signs up at all.

There's also a CLI bootstrap for creating an account before the web signup flow is reachable, or for
recovering admin access:

```bash
docker compose exec app node scripts/createUser.js <email> --password <password> [--admin]
```

### Data encryption

Payee name/address/phone/account-number and every notes/memo field are encrypted at rest before
they're ever written to MongoDB — see [Data Model: Encryption at rest](data-model.md#encryption-at-rest)
for exactly which fields and how. If you're upgrading an existing install from before this feature
existed, run the one-time migration after upgrading (back up your database first — this is safe to
re-run, it only touches documents that still have the old plaintext field):

```bash
docker compose exec app node scripts/encryptExistingData.js
```

`sessionSecret` (see [Deployment notes](architecture.md#deployment-notes)) has no rotation path today —
rotating it, or losing it, makes every already-encrypted field permanently unreadable, since the
encryption key is derived directly from it. Back it up alongside your database, the same way you'd
back up a disk encryption key.

### Raspberry Pi

The published `ghcr.io/j5guy/balancedwaypoints` image is multi-arch (amd64 + arm64), so a Pi runs it
the same way as everyone else — `docker compose up -d` with the `docker-compose.yml` from above. Two
things are Pi-specific:

- **64-bit OS required.** MongoDB has never shipped an armv7 (32-bit) image, so this needs Raspberry
  Pi OS (64-bit) or another arm64 Linux — not the 32-bit default some older Pi setups still run.
- **Pi 4 and earlier need an older, specifically-pinned Mongo image.** MongoDB 5.0+ requires ARMv8.2-A
  CPU extensions that the Pi 4's Cortex-A72 (and anything older) doesn't have — `mongod` warns
  `MongoDB requires ARMv8.2-A or higher` and crashes with `Illegal instruction` once it hits an
  unsupported instruction. **This requirement was later backported into 4.4 too** — `4.4.19` and
  every patch after it need ARMv8.2-A as well (see
  [SERVER-71772](https://jira.mongodb.org/browse/SERVER-71772) /
  [SERVER-55178](https://jira.mongodb.org/browse/SERVER-55178)), so a floating `mongo:4.4` tag isn't
  safe here — it can silently resolve to an affected patch. Pin the exact last-safe version instead,
  by editing the compose file you downloaded (the `sed` line from the quick start):
  ```bash
  sed -i 's|:-mongo:7}|:-mongo:4.4.18}|' docker-compose.yml
  docker compose up -d
  ```
  Because it's in the file itself, a plain `docker compose up -d` keeps working for every later update
  — no prefix to remember. Already installed and hit the crash? Run the `sed` line from your install
  directory, then `docker compose up -d` again. **Saving a fresh copy of `docker-compose.yml` over yours
  overwrites this edit** and puts `mongo:7` back — see
  [Customizing the compose file](#customizing-the-compose-file); re-run the `sed` line afterward. If Mongo already
  started once on a newer image and wrote data, `mongo:4.4.18` can't open it; on a fresh install with
  nothing worth keeping, `docker compose down -v` (which deletes the volumes) clears that.

  A Pi 5 (Cortex-A76) has the needed extensions and works fine with the default `mongo:7`, no override
  needed. Note `mongo:4.4.18` itself is past MongoDB's own end-of-life — fine for a home Pi, but not
  something to lean on long-term; move to a Pi 5 (or an external, actively-supported Mongo) when you
  can.

## Features

- **Accounts** — checking, savings, credit cards, cash, investments, loans, home/vehicle assets, and
  a generic "other" type. On-budget accounts count toward envelope math; off-budget/tracking accounts
  (investments, loans, linked-loan home/vehicle equity) still show a balance but stay out of it.
- **Transactions** — split a transaction across multiple categories, record transfers between your own
  accounts, tag transactions, and track cleared/reconciled status per row.
- **Envelope budgeting** — assign a dollar amount to each category per month, with a rolling balance
  carried forward and a running "Ready to Assign" figure across every account.
- **Categories, groups, and cleanup** — organize categories into groups (with archiving), and use the
  built-in Clean Up Categories tool to merge duplicates or bulk-remove unused ones.
- **Payees and rules** — payees with a default category and optional "Transfer to &lt;Account&gt;"
  behavior; auto-categorization/tagging rules evaluated in priority order on import.
- **Schedules** — recurring bills/paychecks that auto-enter or remind you, with per-occurrence
  overrides and optional email reminders.
- **Account sharing** — grant another user read-only or read-write access to one specific account,
  independent of full budget access.
- **Import & Bank Sync** — CSV/OFX/QFX import with duplicate detection, or link a
  [SimpleFIN](https://www.simplefin.org/) bridge for automatic periodic bank sync through the same
  dedupe and rule pipeline.
- **Reports & dashboard** — spending by category, income vs. expense, net worth over time, and a
  customizable, drag-to-reorder widget dashboard with its own forecast/low-balance and
  spending-breakdown widgets.
- **Flexible auth** — local accounts, plus optional LDAP/Active Directory, available side by side
  rather than an exclusive choice (self-hosted only).
- **Backups** — scheduled or manual, whole-site (Admin) or per-user (My Account), with retention and
  a reachability/writability check on the destination.
- **API access** — per-user read-only API keys for hitting reporting endpoints from an external tool
  (e.g. a Grafana datasource).

## FAQ / Troubleshooting

**Can I switch from hosted to self-hosted, or the other way around?**
Not automatically today — reach out and we can help you move your data.

**Can multiple people share one deployment?**
Yes — every account is fully isolated by default (its own accounts/categories/budget), with optional
per-account read-only/read-write sharing if you want to give a partner visibility into one shared
account.

**The link in my emails doesn't work (it goes to `localhost`, or the wrong port).**
Set `WEB_FQDN` in `docker-compose.yml` to a hostname or IP your devices can reach, or — behind a
reverse proxy — set the real address under Admin → Settings → *Email link address* (or each person's
own under My Account → Email notifications). Then use *Send test weekly summary* to confirm. See
[Email links and notifications](#email-links-and-notifications).

**I'm not getting any notification emails.**
Check there's a mail server: either your own (My Account → Mail Server) or the site's (Admin → Mail
Server), plus a notification address and, for the weekly summary, the opt-in box under My Account →
Email notifications. *Send test weekly summary* shows exactly which of these is missing.

**Where do I report a bug or request a feature?**
Open an issue on the [GitHub repo](https://github.com/j5guy/balancedwaypoints).

**Does this run on a Raspberry Pi?**
Yes — see [Raspberry Pi](#raspberry-pi) above.

## Learn more

- [Using the App](using-the-app.md) — a full walkthrough of every feature once you're logged in.
- [Architecture](architecture.md) — tech stack, boot sequence, and how a request flows through the app.
- [Data Model](data-model.md) — every database model and how they relate.
- [Auth & Sessions](auth-and-sessions.md) — local vs. LDAP login, sessions, API keys, and account sharing.
- [Licensing System](licensing.md) — how the self-hosted license gate and offline tokens work.
- [CSV Import & Export](csv-import-export.md) — the bulk-data import pipeline and the backup system behind admin and self-service data export.
- [Frontend](frontend.md) — what each client-side script does.
