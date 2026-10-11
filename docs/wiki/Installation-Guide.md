# Installation Guide

**Docker Compose only** — one self-contained `docker-compose.yml`, no `.env` file, no setup wizard,
no reverse proxy to stand up first.

## Quick start

> **On a Raspberry Pi 4 or earlier?** Mongo crashes on boot with the default image — run the extra
> `sed` line below before starting it. A Pi 5 doesn't need this — see
> [Raspberry Pi](#raspberry-pi) below for why.

```bash
mkdir balancedwaypoints && cd balancedwaypoints
curl -O https://raw.githubusercontent.com/j5guy/balancedwaypoints/master/dist-example/docker-compose.yml
docker compose up -d && docker compose logs app
```

**Raspberry Pi 4 or earlier**, add the `sed` line between the `curl` and `docker compose` lines — it
pins Mongo to a version that runs on your hardware, right in the compose file, so every later
`docker compose up -d` (including updates) keeps using it:

```bash
mkdir balancedwaypoints && cd balancedwaypoints
curl -O https://raw.githubusercontent.com/j5guy/balancedwaypoints/master/dist-example/docker-compose.yml
sed -i 's|:-mongo:7}|:-mongo:4.4.18}|' docker-compose.yml
docker compose up -d && docker compose logs app
```

Every setting in that file already has a working default — bundled MongoDB, plain HTTP on port
5570, no admin bootstrapped (sign up normally instead). `docker compose logs app` prints the URL to
open once the container's up.

## Configuration

Everything lives as `environment:` entries directly in the `docker-compose.yml` you downloaded —
edit the file and `docker compose up -d` again to apply changes. The file itself documents each
variable inline; the notable ones:

- **`WEB_FQDN`** — the hostname/IP this app is reachable at. Used for the startup log line and for
  links in emails — a container can't detect its own host's LAN IP, so set this yourself (it
  defaults to `localhost`, which only works on the machine running Docker).
- **`WEB_PROTOCOL`** — `http` (default) or `https`. Which scheme links in emails use — set it to
  `https` once you've enabled TLS below or put a reverse proxy in front.
- **`APP_BASE_URL`** — optional. The full address links in emails point at (weekly summary,
  schedule reminders, password reset), e.g. `https://budget.example.com`. Without it, links are
  built as `WEB_PROTOCOL://WEB_FQDN:PORT`. Set it when a reverse proxy is in front, since the port
  the container listens on isn't the one people reach it by. You can also change it without
  editing the file: an admin can set it under Admin → Settings → "Email link address", and each
  person can set their own under My Account → Email notifications (their own wins, then the
  admin's, then this variable). My Account → Email notifications →
  "Send test weekly summary" sends a real summary so you can check where its links go.
- **`ADMIN_EMAIL`/`ADMIN_PASSWORD`** — set both to have an admin account ready before anyone signs
  up. Leave either blank and nothing is bootstrapped — no default/weak password is ever created; the
  first account created through `/auth/signup` is always made admin regardless of this setting.
- **`mongoHost`/`mongoPort`/`mongoDBName`/`mongoUser`/`mongoPass`** — point at the bundled `mongo`
  service (the default) or an external MongoDB server. Set **`MONGO_URI`** instead of that whole
  block to use a `mongodb+srv://` connection string (e.g. MongoDB Atlas).
- **`LDAP_*`** — optional, alongside local accounts, never a replacement — see
  [Admin Area](Admin-Area.md#ldap). Can also be configured later from Admin → LDAP without a
  redeploy.

## Customizing the compose file

Every customization you make — `environment:` values, `volumes:` paths, the Raspberry Pi `sed` edit —
lives in the `docker-compose.yml` on your machine. **Downloading it again with `curl` replaces that
file with a fresh copy and wipes all of them**, and you'll need to redo each one. You never need to
re-download it to update: `docker compose up -d` already pulls the latest image (see
[Updating](Updating.md)). Only re-download if you specifically want compose-file changes from a newer
release, and copy your existing file aside first (`cp docker-compose.yml docker-compose.yml.bak`) so
you can see and reapply what you'd changed.

## Persistent storage

By default every stateful directory — MongoDB's data, uploaded files, logs, backups, and the
`.secrets` directory (session secret + TLS cert/key) — is a Docker-managed **named volume**
(`mongo-data`, `uploads-data`, etc.). That works, and survives `docker compose down` / container
recreation, but it lives wherever your Docker install happens to keep its volumes
(`/var/lib/docker/volumes/...` on Linux) — not somewhere you'd think to look for it, back up, or copy
to a new machine.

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
- **`/opt/balancedwaypoints/data/secrets`** — holds `sessionSecret`, the key every
  [encrypted-at-rest](#data-at-rest) field is derived from. Losing it doesn't just log everyone out —
  it makes every already-encrypted field (payee details, every notes/memo field) **permanently
  unreadable**, independent of whether your Mongo data itself is intact. Back these two up together,
  and treat it with the same care as a disk encryption key, not as disposable app state.

**Moving to a new Docker host:** stop the stack (`docker compose down`, without `-v`), copy the whole
`/opt/balancedwaypoints/data` tree and your edited `docker-compose.yml` to the new host, and
`docker compose up -d` there — no export/import step, no re-bootstrapping. This is the main reason to
set this up before you have real data in it rather than after — migrating *out of* a named volume
later means locating and copying `/var/lib/docker/volumes/<project>_mongo-data/_data` (and friends) by
hand instead of just `rsync`ing a directory you already knew the path to.

Keep a copy of your edited `docker-compose.yml` with your data — see
[Customizing the compose file](#customizing-the-compose-file) below for why.

## TLS / HTTPS

Plain HTTP by default. Two ways to get HTTPS, either or neither:

1. **Self-service** — once the app is running, go to Admin → Settings and upload a certificate and
   private key. This app terminates HTTPS itself from then on, on the same port, no container
   restart needed (it swaps its own listener). Disable it the same way to go back to plain HTTP.
2. **Your own reverse proxy** — put Traefik, Caddy, nginx, or anything else you already run in front
   of this app instead, and leave TLS off here.

Either way, set `WEB_PROTOCOL: https` in `docker-compose.yml` afterward so links this app generates
itself use the right scheme.

## Data at rest

Payee name/address/phone/account-number, and every notes/memo field (transactions, split lines,
accounts, schedules and their occurrence overrides), are AES-256-GCM encrypted before they're ever
written to MongoDB — the same mechanism and key (`sessionSecret`) already used for the LDAP bind
password. Amounts, dates, categories, tags, and account balances are left in the clear, so budgets,
reports, and aggregations keep running inside MongoDB instead of requiring every query to decrypt
and recompute in the app.

This protects against someone reading the database files/backups directly (a stolen disk, a leaked
`mongodump`, an over-shared volume) without also having `sessionSecret`. It does **not** replace
disk/volume encryption — MongoDB Community (the bundled `mongo` image) has no encrypted storage
engine of its own, so if you want the whole data directory protected too (not just these fields),
encrypt the volume/disk it lives on at the OS level (LUKS, BitLocker, FileVault, or your cloud
provider's disk encryption).

`sessionSecret` has no rotation path today — rotating it (or losing it) makes every already-encrypted
field permanently unreadable, since the encryption key is derived directly from it. Back it up
alongside your database, the same way you'd back up a disk encryption key.

If you're upgrading an existing install from before this feature existed, run the one-time migration
after upgrading (back up your database first):

```bash
docker compose exec app node scripts/encryptExistingData.js
```

Safe to re-run — it only touches documents that still have the old plaintext field.

### Per-user keys (v0.26.0 and later)

Each person's data is encrypted under a key of their own, derived from `sessionSecret` plus a random
salt stored on their user record. One person's key can't open another's data, and deleting a user
also deletes their salt. `sessionSecret` is still required, and still has no rotation path: losing it
still makes everything unreadable. Someone who has both `sessionSecret` and the database can still
read everything. This limits the damage from a mistake, it isn't end-to-end encryption.

Upgrading needs no action: older values keep working and new writes use the new keys. To convert
what is already stored, stop the app, back up your database, then run:

```bash
docker compose run --rm app node scripts/migrateToOwnerKeys.js          # dry run: counts only
docker compose run --rm app node scripts/migrateToOwnerKeys.js --apply  # write the changes
```

Safe to re-run. Every converted value is decrypted again and compared before it is written.

## First account

The first person to sign up (`/auth/signup`) always becomes admin, regardless of `ADMIN_EMAIL` —
signup is always open, and every account gets its own separate, empty set of accounts/categories/
budget (see [README: What makes this different](https://github.com/j5guy/balancedwaypoints#what-makes-this-different-from-a-normal-self-hosted-app)).
`ADMIN_EMAIL` only matters for making a *later* signup an admin too, or (combined with
`ADMIN_PASSWORD`) for having an admin account bootstrapped before anyone signs up at all.

There's also a CLI bootstrap for creating an account before the web signup flow is reachable, or for
recovering admin access:

```bash
docker compose exec app node scripts/createUser.js <email> --password <password> [--admin]
```

## Raspberry Pi

The published `ghcr.io/j5guy/balancedwaypoints` image is multi-arch (amd64 + arm64), so a Pi runs it
the same way as everyone else — `docker compose up -d` with the downloaded `docker-compose.yml` from
the Quick start above. Two things are Pi-specific:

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
  by editing the compose file you downloaded (the `sed` line from the Quick start):
  ```bash
  sed -i 's|:-mongo:7}|:-mongo:4.4.18}|' docker-compose.yml
  docker compose up -d
  ```
  Because it's in the file itself, a plain `docker compose up -d` keeps working for every later update
  — no prefix to remember. Already installed and hit the crash? Run the `sed` line from your install
  directory, then `docker compose up -d` again. **Re-downloading `docker-compose.yml` with `curl`
  overwrites this edit** and puts `mongo:7` back — see
  [Customizing the compose file](#customizing-the-compose-file); re-run the `sed` line afterward. If Mongo already
  started once on a newer image and wrote data, `mongo:4.4.18` can't open it; on a fresh install with
  nothing worth keeping, `docker compose down -v` (which deletes the volumes) clears that.

  A Pi 5 (Cortex-A76) has the needed extensions and works fine with the default `mongo:7`, no override
  needed. Note `mongo:4.4.18` itself is past MongoDB's own end-of-life — fine for a home Pi, but not
  something to lean on long-term; move to a Pi 5 (or an external, actively-supported Mongo) when you
  can.

## Local development (no Docker)

```bash
npm install
npm run build-css      # or npm run watch-css while developing
export sessionSecret=$(node -e "console.log(require('crypto').randomBytes(64).toString('hex'))")
export mongoHost=localhost mongoPort=27017 mongoDBName=balancedwaypoints
export NODE_ENV=development
node server.js
```

The app listens on port 5570 directly, over plain HTTP.
