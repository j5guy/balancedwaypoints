---
title: Auth and Sessions
summary: "Sign-up, login (local and LDAP), sessions, CSRF, password reset and API keys."
space: administration
path: balanced-auth-and-sessions
parent: balanced-waypoints-admin
published: true
app: balanced
tags: balanced, auth, security
sidebar_position: 6
---

# Auth and sessions

Code: `controllers/authController.js`, `middleware/session.js`, `middleware/csrf.js`, `middleware/auth.js`, `middleware/rateLimit.js`, `config/ldapAuth.js`.

## Accounts

| Source | How created | Password |
|---|---|---|
| `local` | `POST /api/auth/signup`, `scripts/createUser.js`, the `ADMIN_EMAIL`/`ADMIN_PASSWORD` bootstrap, or demo mode | bcrypt hash (12 rounds), minimum 8 characters |
| `ldap` | First successful LDAP login | none stored; the directory is asked every time |

**Sign-up is open by default.** There is no invitation flow; `DISABLE_SIGNUP=true` allows only the very first account.

## Login flow

`POST /api/auth/login` loads the user with `+passwordHash`, compares with bcrypt (a missing hash, as for an LDAP-only user, is simply "invalid"), updates `lastLoginAt` and calls `establishSession()`, which copies `userId`, `email`, `displayName`, `isAdmin`, `authAt`, `themeColors`, `homeDashboard`, `businessMode` and `timezone` into the session. Those denormalized values let every page render without a database read; they are refreshed when preferences change.

`POST /api/auth/login-ldap` ([LDAP](#ldap)) is the second path. Both are limited to 10 attempts per 15 minutes per IP.

## Sessions

- `express-session` with the **default `MemoryStore`**: sessions disappear on restart, are per process and aren't shared between instances, and the session cookie is the only thing the browser holds.
- `rolling: true`, `maxAge` 12 hours, `httpOnly`, `sameSite: lax`, `secure: 'auto'` (secure whenever the request was HTTPS, directly or via `X-Forwarded-Proto`), `saveUninitialized: false`. The secret is `sessionSecret`.
- `authAt` and `passwordChangedAt` are recorded, but nothing in this build ends older sessions after a password change; they simply age out.
- Logout destroys the session and clears `connect.sid`.

## CSRF

`csrf-csrf` double-submit cookie `bwp.csrf` (httpOnly, `sameSite: lax`, secure on HTTPS). The token comes from `GET /api/auth/csrf-token` and must be sent in the `x-csrf-token` header on every non-GET `/api` request (`public/js/apiClient.js` does this and caches the token). The protection is mounted on the `/api` router only; the two TLS form posts and `POST /help` and `POST /demo/start` are outside it and rely on the `SameSite=Lax` cookie ([Security notes](security.md)).

## Password reset

`forgotPassword` always replies `{ok: true}` and does the work after responding, so timing doesn't reveal accounts. For a local user with no request in the last two minutes it issues a random 256-bit token, stores only its SHA-256 (`PasswordReset`, TTL one hour), and emails a link through the system mail server if configured, otherwise the person's own SMTP. (Notification emails use the opposite order: the person's own server first.) `resetPassword` consumes the token (single use), sets a new bcrypt hash and `passwordChangedAt`, and removes other tokens for the user. Administrators can mint a link (`createResetLink`) or set a password directly.

## LDAP

`config/ldapAuth.js`: `resolveLdapConfig()` returns the MongoDB settings if an LDAP URL is saved there, otherwise the `LDAP_*` variables. A login does a service-account bind, a subtree search with the filter (`{{username}}` replaced by an escaped username), then a bind as the found DN with the typed password. Certificates are verified (`TLS_OPTIONS` in `config/ldapAuth.js`) unless `LDAP_TLS_INSECURE=true`. On first login a local `User` row is created with `authSource: 'ldap'`; later logins refresh email and display name unless that would collide with another account.

## API keys

`POST /api/account/api-key` generates `bwp_` + 64 hex characters, stores an HMAC-SHA256 (keyed from the session secret) and a 12-character prefix, and returns the raw key once. `requireApiKeyOrAuth` is used **only** by `/api/reports/*`; it looks the user up by the hash, records `lastUsedAt` and sets `req.authUserId`. It does not create a session.

## Admin and demo accounts

`isAdmin` is a plain boolean on the user, changed from **Admin > Users** (never by LDAP). `isDemo` marks accounts created through demo mode and has no permission effect. See [Permissions](permissions.md).
