---
title: Environment variables
summary: Every setting you can put in the compose file, with defaults.
order: 145
---

# Environment variables

Set these as `environment:` entries on the `app` service in `docker-compose.yml`, then run `docker compose up -d`. Names are case sensitive (note `mongoHost`, `sessionSecret`).

## Address and ports

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `5570` | Port the app listens on inside the container. Change the `ports:` mapping too. |
| `WEB_FQDN` | `localhost` | Hostname or IP people use. Used in the startup log, links in emails and the redirect after toggling HTTPS. |
| `WEB_PROTOCOL` | `http` | `http` or `https`. Set `https` only once HTTPS is really in front (see [Reverse proxy and HTTPS](reverse-proxy-and-https.md)). |
| `APP_BASE_URL` | built from the three above | Full public address for links in emails, e.g. `https://budget.example.com`. Wins over them. |
| `TRUST_PROXY` | proxies on a private network | Whose `X-Forwarded-For` Balanced believes. Blank: only a proxy on the same host, your LAN or the Docker network. A number: how many proxies sit in front (use `1` for one proxy, wherever it runs). `true`: believe the whole forwarded chain (not recommended). `false`: believe none. See [Reverse proxy and HTTPS](reverse-proxy-and-https.md). |

## Accounts and sign-in

| Variable | Default | Purpose |
|---|---|---|
| `ADMIN_EMAIL` | empty | With `ADMIN_PASSWORD`, an administrator with this email is created at start-up (an existing account with it is left as it is, and only made an administrator if the server has none). On its own it makes that address an administrator when it signs up, but **only while the server has no administrator at all**; sign-up never checks that an address is yours, so don't rely on `ADMIN_EMAIL` alone to protect or grant admin. Set both, or tick **Admin** in **Admin > Users**. |
| `ADMIN_PASSWORD` | empty | Password for that bootstrap account. Both must be set. |
| `LDAP_ENABLED` | `false` | `true` to enable LDAP. Admin > LDAP overrides these once saved. |
| `ALLOW_PRIVATE_OUTBOUND` | `false` | `true` lets bank-sync (SimpleFIN) addresses and mail server hosts (Admin > Mail Server and each person's own) point at a private-network host. Leave it off unless you run your own bridge or mail relay on your network. It also lets a mail server that doesn't offer STARTTLS be used with a login (otherwise required on every port except 25, for servers saved in Balanced). |
| `DISABLE_SIGNUP` | `false` | `true` closes `/auth/signup` once the first account exists (create others with `createUser.js` or LDAP). |
| `LDAP_TLS_INSECURE` | unset | `true` skips certificate checks for `ldaps://` and `false` forces them, in both cases overriding the **Verify the directory's certificate** checkbox on Admin > LDAP. Unset: the checkbox decides (verified by default). |
| `LDAP_URL`, `LDAP_BIND_DN`, `LDAP_BIND_PASSWORD`, `LDAP_SEARCH_BASE`, `LDAP_SEARCH_FILTER` | empty | LDAP connection settings. The filter needs `{{username}}`. |

## Database

| Variable | Default | Purpose |
|---|---|---|
| `mongoHost` | `mongo` | MongoDB host. |
| `mongoPort` | `27017` | MongoDB port. |
| `mongoDBName` | `balancedwaypoints` | Database name. |
| `mongoUser`, `mongoPass` | empty | Credentials (the bundled MongoDB has none). |
| `MONGO_URI` | empty | A full connection string (for example `mongodb+srv://` for Atlas); used instead of the five above. |

## Secrets

| Variable | Default | Purpose |
|---|---|---|
| `sessionSecret` | generated and stored in `/app/.secrets/session-secret` | The master secret. See [Data encryption](data-encryption.md). Setting it yourself overrides the file. |

## Email

| Variable | Default | Purpose |
|---|---|---|
| `SMTP_HOST` | empty | Site mail server host. With `MAIL_FROM`, makes **Admin > Mail Server** read-only. |
| `MAIL_FROM` | empty | From address, e.g. `Balanced Waypoints <noreply@example.com>`. Required with `SMTP_HOST`. |
| `SMTP_PORT` | `587` | Port. |
| `SMTP_USER`, `SMTP_PASS` | empty | Login, if needed. |
| `SMTP_SECURE` | `true` only for port 465 | `true` or `false`: TLS from the start. |

## Display and time

| Variable | Default | Purpose |
|---|---|---|
| `DEFAULT_TIMEZONE` | `America/New_York` | Timezone for people who haven't picked one. Admin > Settings overrides it. |
| `CURRENCY_SYMBOL` | `$` | The symbol shown before amounts on screens and in emails. A label only, with no conversion. Write `"$$"` in compose files to get a single `$`. |
| `X_URL` | `https://x.com/allthewaypoints` | The footer's **Follow us on X** link. Set empty to hide it. |

## Other

| Variable | Default | Purpose |
|---|---|---|
| `SETTINGS_IN_DATABASE` | `false` | `true` keeps an encrypted copy of Admin > Settings in MongoDB. See [Persistent storage](persistent-storage.md). |
| `DEMO_MODE` | `false` | **Wipes the whole database nightly.** Only for demo servers. See [Demo mode](demo-mode.md). |
| `ANSWERED_URL` | `https://support.allthewaypoints.com` | Where the **Help** page sends tickets. |
| `BALANCEDWAYPOINTS_REPO_URL` | `https://github.com/j5guy/balancedwaypoints.git` | Which image the update check looks at. |
| `NODE_ENV` | `production` | Leave as is. |

The process timezone is fixed to `America/New_York` by the application for its scheduled jobs; a `TZ` variable has no effect.

## Compose-level variables

These are read by Docker Compose itself (from your shell or a `.env` next to the compose file), not passed to the app: `MONGO_IMAGE` (default `mongo:7`), `MONGO_HOST_DIR`, `UPLOADS_HOST_DIR`, `LOGS_HOST_DIR`, `BACKUP_HOST_DIR`, `SECRETS_HOST_DIR` (host folders for the volumes; see [Persistent storage](persistent-storage.md)), and `BALANCEDWAYPOINTS_IMAGE` (only in the pull override file).
