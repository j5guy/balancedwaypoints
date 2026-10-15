---
title: Configuration
summary: "Where each setting lives (environment, MongoDB, the JSON file, user preferences) and which one wins."
space: administration
path: balanced-configuration
parent: balanced-waypoints-admin
published: true
app: balanced
tags: balanced, configuration
sidebar_position: 10
---

# Configuration

Balanced reads settings from four places. The list of environment variables for operators is in the public docs: [Environment variables](/balanced-waypoints/administering/environment-variables).

## 1. Environment variables

Read at start-up in `config/config.js`, `config/mongoUri.js`, `config/licensing.js`, `config/support.js`, `config/community.js` and a few services. `.env` is loaded by `dotenv` for local development only; the Docker image has none. `NODE_ENV` defaults to `production`; `TZ` is overwritten in `server.js`.

| Variable | Read in |
|---|---|
| `PORT`, `WEB_FQDN`, `WEB_PROTOCOL`, `APP_BASE_URL`, `ADMIN_EMAIL`, `DEMO_MODE`, `CURRENCY_SYMBOL`, `DEFAULT_TIMEZONE`, `BALANCEDWAYPOINTS_REPO_URL` | `config/config.js` |
| `mongoHost`, `mongoPort`, `mongoDBName`, `mongoUser`, `mongoPass`, `MONGO_URI` | `config/mongoUri.js` |
| `ALLOW_PRIVATE_OUTBOUND` | `utils/safeUrl.js` |
| `LDAP_TLS_INSECURE` | `config/ldapAuth.js` (overrides the saved `ldap.verifyCertificate`) |
| `sessionSecret` | `middleware/session.js`, `middleware/csrf.js`, `utils/secretCrypto.js`, `utils/ownerKeys.js`, `utils/apiKeyCrypto.js`, `services/settings/databaseCopy.js` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | `services/bootstrap/createInitialAdmin.js` (run by `docker-entrypoint.sh` through `scripts/bootstrapAdmin.js`) |
| `LDAP_*` | `config/ldapAuth.js` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`, `MAIL_FROM` | `services/mail/systemMailer.js` |
| `LICENSE_SERVER_URL`, `LICENSE_OFFLINE_PUBLIC_KEY_JWK` | `config/licensing.js`, `services/licensing/offline.js` |
| `TRUST_PROXY` | `server.js` |
| `SETTINGS_IN_DATABASE` | `services/settings/databaseCopy.js` |
| `ANSWERED_URL`, `X_URL` | `config/support.js`, `config/community.js` |
| `E2E_*`, `VIDEO_*`, `SHOT_*` | The video and screenshot tools only ([Testing and tooling](testing-and-tooling.md)) |

Two things are computed rather than set: `config.appBaseUrl` (`APP_BASE_URL`, else `WEB_PROTOCOL://WEB_FQDN[:PORT]`) and `config.protocol`.

## 2. MongoDB `settings` singleton

Edited from **Admin** pages and read through `services/database/settings.js`: LDAP (`ldap.*`, bind password encrypted), site mail (`mail.*`), site backup (`backup.*`), `timezone`, `appBaseUrl` and `updateCheck.intervalHours`.

Precedence rules:

- **LDAP**: if the MongoDB settings have a URL, they win entirely (even when `enabled` is false there); otherwise the `LDAP_*` variables apply.
- **Mail**: environment `SMTP_HOST` + `MAIL_FROM` win over the saved settings and make the admin page read-only.
- **Timezone**: user preference, then the admin setting, then `DEFAULT_TIMEZONE`.
- **Email link address**: user preference, then the admin setting, then `config.appBaseUrl`.

## 3. The JSON settings file

`.data/logExportSettings.json` (`services/settings/store.js`) holds `tls.enabled`, `logging` (destination, syslog, HTTP) and `metrics` (enabled, token, Pushgateway). It is read on **every** `get()` call, written synchronously on save, and, with `SETTINGS_IN_DATABASE=true`, mirrored (AES-GCM, key derived from the session secret) to MongoDB collection `appsettings` and restored on boot. The Docker sample doesn't mount `.data`, so without that variable or a volume this file is lost when the container is recreated.

TLS material is separate: `.secrets/tls/cert.pem` and `key.pem`.

## 4. Per-user data

`User.preferences`, `themeColors`, `smtp`, `backup` and `apiKey` (see [Data model](data-model.md)). Preferences are validated in `authController.updatePreferences` with whitelists and clamps (colors must match a hex pattern, column order must be a permutation of the known keys, widget types come from a fixed list, forecast windows are clamped to 1–1000, quick links are capped at 20 per account).

## Other files

`config/whatsNew.js` (public release notes, a `.js` file because `.dockerignore` drops `*.md`), `package.json` (`version` is what the footer, the update check and the release workflow use), `RELEASE_NOTES` (developer notes).
