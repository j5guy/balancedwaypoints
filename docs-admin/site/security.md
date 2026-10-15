---
title: Security notes
summary: "What protects the app, what to watch out for and the known gaps, listed plainly."
space: administration
path: balanced-security
parent: balanced-waypoints-admin
published: true
app: balanced
tags: balanced, security
sidebar_position: 12
---

# Security notes

This is a review of the code, not a penetration test. Gaps are listed so you can decide how to deploy; none of them are secrets.

## What is in place

- **Passwords**: bcrypt (12 rounds), minimum 8 characters. Reset tokens are random 256-bit values stored only as SHA-256, single use, one hour.
- **Sessions**: HTTP-only, `SameSite=Lax` cookies, `Secure` whenever the request is HTTPS; 12-hour rolling lifetime.
- **CSRF**: double-submit token on every non-GET `/api` request.
- **Headers**: Helmet defaults plus a CSP that allows scripts and styles only from the same origin or a per-request nonce, no object embeds, no framing, no `<base>`. `upgrade-insecure-requests` only when `WEB_PROTOCOL=https`.
- **Rate limiting** (in memory, per IP): login, sign-up, forgot/reset password, a global API baseline, Help tickets and demo accounts.
- **Tenant isolation**: every data-access function filters by `owner`; foreign ids return 404. Shares are explicit and per account ([Permissions](permissions.md)).
- **Encryption at rest** of notes, payee and customer details and saved secrets ([Encryption](encryption.md)).
- **API keys** are hashed, only valid on report endpoints, and shown once.
- **Uploads**: held in memory only, size-limited (10 MB bank files, 250 MB restores, 64 KB certificates); backup file names are validated against a strict pattern before any path is built, so downloads/deletes can't traverse directories.
- **Business CSV** prefixes cells that start with `=`, `+`, `-`, `@` so spreadsheets won't run them.
- **Container**: the entrypoint drops from root to an unprivileged `app` user (via `gosu`) before running Node; the bundled MongoDB isn't published on a host port.
- **Outbound calls** are limited to: the licensing service, GHCR (update check), the support service (Help), SimpleFIN and Stripe (if connected) and your SMTP, syslog, webhook and Pushgateway endpoints.

## Gaps and risks

1. **Encryption keys derive from one secret.** Each install now generates its own session secret at first start (older images baked a shared one; installs created from them should be treated accordingly). Anyone holding the database plus `.secrets` can decrypt everything.
2. **Sign-up is open by default.** `DISABLE_SIGNUP=true` closes it after the first account; there is no invitation flow.
3. **License activation is exempt from the license gate** so a fresh install can be activated; once a license is active only an admin session may replace the key. On an unlicensed install anyone can activate.
4. **LDAP over TLS verifies certificates** unless `LDAP_TLS_INSECURE=true` is set.
5. **No two-factor authentication**, no account lockout beyond per-IP rate limits, no audit log of admin actions.
6. **Sessions live in process memory.** A password change or user deletion doesn't end other live sessions; they expire after 12 hours of inactivity. (`passwordChangedAt` is recorded but not enforced.) Login doesn't regenerate the session id (low risk, since anonymous visitors don't get a session).
7. **CSRF coverage**: only `/api` is behind the CSRF middleware. `POST /admin/settings/tls`, `POST /admin/settings/tls/disable`, `POST /help` and `POST /demo/start` rely on `SameSite=Lax`.
8. **`trust proxy` defaults to `true`**, so if Balanced is exposed directly (no proxy), clients can spoof `X-Forwarded-For` and sidestep per-IP limits. Set `TRUST_PROXY` to the real number of proxies.
9. **`/metrics`** is open to anyone who can reach it once enabled without a token.
10. **Backups** include password hashes, key salts and readable amounts; the files are not encrypted. Whoever holds a backup plus the secret holds everything.
11. **Unescaped HTML in the browser.** Several scripts build rows with template strings containing names (categories, payees, rules, accounts). The CSP stops injected scripts from running, but markup injection is possible, notably by a read-write collaborator who names something with HTML. Escape on output when touching those scripts.
12. **Possible CSP/inline style conflict (unverified).** The CSP `style-src` allows only same-origin and a nonce, yet many templates and scripts use inline `style="..."` attributes. Browsers enforce that; check the browser console for refused-style messages and, if present, either move those styles into the SCSS or add `style-src-attr`.
13. **Dependency note:** `multer` 1.x is deprecated upstream and has had denial-of-service advisories; consider moving to 2.x.
14. **Import commit** doesn't verify that the target account (or a row's category id) belongs to the caller; the consequence is limited to the caller's own data but it should be validated.
15. **Mixed-case names**: payee and tag uniqueness is case-sensitive, so look-alikes can coexist.
16. **Update and license checks** reveal the install's IP and version to the respective services; there's no setting to disable the update check.

## Hardening checklist

- Set your own `sessionSecret` before first use; back it up with the database.
- Put HTTPS in front; set `WEB_PROTOCOL: https`, `APP_BASE_URL` and `TRUST_PROXY`.
- Keep the server off the public internet, or protect it with a VPN or authenticating proxy, because of open sign-up.
- Set a `/metrics` bearer token if you enable metrics.
- Store backups off the server; treat them as sensitive.
- Run MongoDB without a published port (the default); add authentication if you expose it.
- Rotate the container image regularly ([Deployment](deployment.md)).
