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

Code: `controllers/authController.js`, `middleware/session.js`, `middleware/csrf.js`, `middleware/auth.js`, `middleware/rateLimit.js`, `middleware/loginThrottle.js`, `middleware/sessionGuard.js`, `config/ldapAuth.js`.

## Accounts

| Source | How created | Password |
|---|---|---|
| `local` | `POST /api/auth/signup`, `scripts/createUser.js`, the `ADMIN_EMAIL`/`ADMIN_PASSWORD` bootstrap, or demo mode | bcrypt hash (12 rounds), minimum 8 characters |
| `ldap` | First successful LDAP login | none stored; the directory is asked every time |

**Sign-up is open by default.** There is no invitation flow; `DISABLE_SIGNUP=true` allows only the very first account. Both sign-up and first directory sign-in go through `services/auth/provisionUser.js`: the first account is the administrator and takes the slot atomically (`firstUserClaim` with a unique partial index, so racing first sign-ups yield one account, or one admission with sign-up closed), and `ADMIN_EMAIL` grants admin only while `usersDb.adminExists()` is false, since an address typed at sign-up proves nothing. The `ADMIN_EMAIL` + `ADMIN_PASSWORD` bootstrap never re-promotes an existing account unless there is no administrator.

## Login flow

`POST /api/auth/login` loads the user with `+passwordHash`, compares with bcrypt (a missing hash, as for an LDAP-only user, is simply "invalid"), updates `lastLoginAt` and calls `establishSession()`, which copies `userId`, `email`, `displayName`, `isAdmin`, `authAt`, `themeColors`, `homeDashboard`, `businessMode` and `timezone` into the session. Those denormalized values let every page render without a database read; they are refreshed when preferences change.

Every attempt does one bcrypt compare (a missing account or hash is compared with a stand-in hash of the same cost made at start-up), so response time does not reveal which accounts exist.

`POST /api/auth/login-ldap` ([LDAP](#ldap)) is the second path. Both are limited to 10 attempts per 15 minutes per IP, and both also pass the [per-account growing delay](#growing-delay-after-failed-sign-ins).

## Growing delay after failed sign-ins

`middleware/loginThrottle.js` counts wrong passwords per account name, to slow a guesser who spreads attempts over many addresses (the per-IP limiter can't see that). API: `check(scope, name)` before the password is looked at, `fail(scope, name)` on a wrong password, `succeed(scope, name)` on success or a completed reset. Scope is `local` (key: the email) or `ldap` (key: the username).

| Wrong passwords in a row | Wait before the next try |
|---|---|
| 1 to 5 | none |
| 6, 7, 8, 9, 10 | 30 s, 1, 2, 4, 8 minutes |
| 11 or more | 15 minutes (the cap) |

- **Keyed on what was typed**, whether or not the account exists, so the reply can't reveal which accounts exist.
- A refused attempt during a delay returns `429` with `Retry-After` and "Too many failed sign-in attempts. Try again in …", **before** bcrypt runs, and does not extend the delay. The cap bounds how long anyone can be locked out by someone else typing their name.
- Cleared by a successful login, a completed password reset (`resetPassword`), an admin setting a password (`resetUserPassword`), or an hour with no failures.
- The first failure that starts a delay is logged at `warn` ("Sign-in delayed …"), not every refused attempt.
- **In memory** (a `Map`, capped at 10,000 names, oldest dropped first, pruned by an unref'd timer): a restart clears it and several instances each keep their own, like the per-IP limiters. The password-change form for a signed-in user is not covered.
- Adding a sign-in path? Call the same three functions and keep the same wording. The cross-app checklist is `SECURITY_CHECKLIST.md` at the repository root.

## Sessions

- `express-session` with the **default `MemoryStore`**: sessions disappear on restart, are per process and aren't shared between instances, and the session cookie is the only thing the browser holds.
- `rolling: true`, `maxAge` 12 hours, `httpOnly`, `sameSite: lax`, `secure: 'auto'` (secure whenever the request was HTTPS, directly or via `X-Forwarded-Proto`), `saveUninitialized: false`. The secret is `sessionSecret`.
- `authAt` is the time the sign-in began. `middleware/sessionGuard.js` ends older sessions on demand (see [Ending sessions](#ending-sessions)). `passwordChangedAt` is still recorded on resets but the guard doesn't read it.
- Logout destroys the session and clears `connect.sid`.

## Ending sessions

The in-memory store can't be searched by user, so sessions are ended by comparison instead of by deletion. `User.sessionsValidAfter` (a date, default null) is the cutoff; `sessionGuard` (mounted right after `sessionConfig` in `server.js`) loads it for a signed-in request and destroys the session, if `req.session.authAt` is older than the cutoff or the user no longer exists. A page request is redirected to `/auth/login`; `/api/*` gets `401 {"error": "Your session ended. Please sign in again."}`.

`revokeSessions(userId, req?)` sets the cutoff to now. When `req` is that user's own session, `authAt` is set to now so the session survives (the "other devices" case); otherwise every session ends.

| Trigger | Call | Keeps the caller's session |
|---|---|---|
| `POST /api/account/sign-out-everywhere` | `accountController.signOutEverywhere` | yes |
| `POST /api/admin/users/:id/sign-out` | `adminController.signOutUser` | only for the admin's own account |
| `PUT /api/admin/users/:id/password` | `resetUserPassword` | only for the admin's own account |
| `PUT /api/admin/users/:id` (only when the email changes) | `updateUser`, which also deletes the account's reset tokens (`passwordResetsDb.removeForUser`) so a link mailed to the old address dies | only for the admin's own account |
| `PUT /api/admin/users/:id/admin` | `setAdmin` (the old admin flag lives in their sessions) | only for the admin's own account |
| Password reset by email link | `authController.resetPassword` | n/a (not signed in) |
| `DELETE /api/admin/users/:id` | none needed: the guard ends sessions of a missing user | n/a |

- There is no self-service password change screen in Balanced, so there's no "change password, keep this device" path. A reset (email or admin) signs the person out everywhere.
- The cutoff is cached for 5 seconds per user (`CACHE_MS`), and a revoke in the same process updates the cache at once. With several instances a revoke can take up to 5 seconds to reach the others. Cost: at most one small read per user per 5 seconds.
- Sessions that began before this feature have an `authAt` but the cutoff is null/0, so they keep working until they age out.
- Adding a new place that changes credentials or access? Call `revokeSessions`. The cross-app checklist is `SECURITY_CHECKLIST.md` at the repository root.

## CSRF

`csrf-csrf` double-submit cookie `bwp.csrf` (httpOnly, `sameSite: lax`, secure on HTTPS). The token comes from `GET /api/auth/csrf-token` and must be sent in the `x-csrf-token` header on every non-GET `/api` request (`public/js/apiClient.js` does this and caches the token). The protection is mounted on the `/api` router, and also on the four plain HTML form posts outside it: `POST /admin/settings/tls` (after multer has read the fields), `POST /admin/settings/tls/disable`, `POST /help` and `POST /demo/start`. Those forms carry the token in a hidden `_csrf` field, filled by `<%= csrfToken() %>` (a view local set in `server.js` that calls `generateCsrfToken`; call it only on pages that need it, because each call sets the cookie). `getCsrfTokenFromRequest` in `middleware/csrf.js` reads the header first, then `req.body._csrf`. On a multipart form the `_csrf` input must come before the file inputs. A failure on a page route renders "Your session expired or this page was open too long" (`403`); under `/api` it is `403` JSON. The token is deliberately not tied to the session id (anonymous visitors have no session). A new form post outside `/api` needs the hidden field and `doubleCsrfProtection` on its route.

## Password reset

`forgotPassword` always replies `{ok: true}` and does the work after responding, so timing doesn't reveal accounts. For a local user with no request in the last two minutes it issues a random 256-bit token, stores only its SHA-256 (`PasswordReset`, TTL one hour), and emails a link through the system mail server if configured, otherwise the person's own SMTP. (Notification emails use the opposite order: the person's own server first.) `resetPassword` consumes the token (single use), sets a new bcrypt hash and `passwordChangedAt`, and removes other tokens for the user. Administrators can mint a link (`createResetLink`) or set a password directly.

## LDAP

`config/ldapAuth.js`: `resolveLdapConfig()` returns the MongoDB settings if an LDAP URL is saved there, otherwise the `LDAP_*` variables. A login goes through `authenticateLdap()` (which marks the directory's or configuration's failures `serverSide`: connection error or timeout, `ServiceAccountError`, ambiguous or unconfigured search, `bad-search-base`; `loginLdap` answers those with 503, logs them at error level and does not call `noteFailure`, while no-user and invalid-credentials stay 401 and count), which calls `services/ldapDirectory.js` (the `ldapts` client): it refuses a missing username or password without touching the directory (an empty password would be an "unauthenticated bind"), does a service-account bind, a subtree search with the filter (every `{{username}}` replaced by an escaped username, RFC 4515), treats no match as a refusal and more than one as an error, then binds as the found DN with the typed password. A connection or certificate problem is rethrown as `LDAP connection error: ...` (the controller matches on that text for the certificate hint); a service account that cannot bind is a `ServiceAccountError` and is logged as such rather than looking like a wrong password. `ldapts` treats any `tlsOptions` as a request for TLS, so they are only given for `ldaps://` URLs. Certificate checking is decided per connection by `ldapTlsState(config)` in `config/ldapAuth.js`: `LDAP_TLS_INSECURE=true|false` wins when set (`true` skips the check; the Admin > LDAP checkbox is then read-only), otherwise the saved `ldap.verifyCertificate` (checkbox "Verify the directory's certificate", default on) applies, so a change takes effect at the next login with no restart. A connection error that mentions a certificate returns `503` with a message pointing at the setting and is not counted as a failed password. On first login a local `User` row is created with `authSource: 'ldap'`; later logins refresh email and display name unless that would collide with another account.

## API keys

`POST /api/account/api-key` generates `bwp_` + 64 hex characters, stores an HMAC-SHA256 (keyed from the session secret) and a 12-character prefix, and returns the raw key once. `requireApiKeyOrAuth` is used **only** by `/api/reports/*`; it looks the user up by the hash, records `lastUsedAt` and sets `req.authUserId`. It does not create a session.

## Admin and demo accounts

`isAdmin` is a plain boolean on the user, changed from **Admin > Users** (never by LDAP). `isDemo` marks accounts created through demo mode and has no permission effect. See [Permissions](permissions.md).
