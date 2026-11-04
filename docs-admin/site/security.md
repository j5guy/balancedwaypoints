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
- **Sessions**: HTTP-only, `SameSite=Lax` cookies, `Secure` whenever the request is HTTPS; 12-hour rolling (idle) lifetime; endable per user on demand (`sessionsValidAfter`, [Ending sessions](auth-and-sessions.md#ending-sessions)).
- **CSRF**: double-submit token on every non-GET `/api` request and on the TLS, Help and demo-start form posts (hidden `_csrf` field).
- **Headers**: Helmet defaults plus a CSP that allows scripts and styles only from the same origin or a per-request nonce, no object embeds, no framing, no `<base>`. `upgrade-insecure-requests` only when `WEB_PROTOCOL=https`.
- **Rate limiting** (in memory, per IP): login, sign-up, forgot/reset password, a global API baseline, Help tickets and demo accounts.
- **Growing delay per account** (in memory): after 5 wrong passwords for one email or LDAP username, each further failure makes the next try wait longer, 30 seconds up to 15 minutes. Keyed on the name typed, so it can't be used to find which accounts exist ([Auth and sessions](auth-and-sessions.md#growing-delay-after-failed-sign-ins)).
- **Input validation on the server** (`utils/validate.js`, identical in every app): email format, password 8 to 128 characters, names up to 150, notes and short text up to 2000, whole-number cents within ±10 billion dollars, real dates, bounded split counts. Routes check input and answer `400` with a plain message; the schemas cap names and amounts as a second layer (`maxlength`, `centsField`), and a `ValidationError` or `CastError` that still reaches the error handler in `server.js` becomes a `400`, never a `500`. Notes and payee text are stored encrypted, so the controllers cap them (`transactionsController`, `schedulesController`, `accountsController`, `payeesController`). Details: [Input validation](request-flow-and-routes.md#input-validation).
- **Backstop and update validators**: `middleware/limitStrings.js` (after `rejectOperators`) answers `400` to a body with any single string over 20,000 characters, and `mongoose.set('runValidators', true)` in `config/mongoose.js` runs the schema validators (name `maxlength`, `centsField`, enums) on update queries too, since most writes here are `findOneAndUpdate`, which skips them by default. Other controllers check their own input: customers, invoices, entities and projects (lengths, dates, whole cents), rules (`validate`: name, at most 20 conditions and 20 actions, values up to 500), budgets (`assign`: whole cents, ObjectId), SMTP and LDAP settings (field lengths), notification email (format), SimpleFIN label (150), and the CSV import (payee 150, notes 2000, truncated rather than rejected).
- **Output encoding in the browser**: page scripts build HTML with template strings, so every value a person typed (names, labels, notes, emails, display names) goes through `BWEscape.html(...)` (`public/js/escape.js`, loaded on every page by `views/components/footer.ejs`) before it is put into markup, in text and in attribute values. Use `textContent` or `setAttribute` when building elements one at a time. Ids, numbers and class names don't need it. Never escape text for `confirm()`, `prompt()` or `textContent`.
- **Query operators**: `middleware/rejectOperators.js` (after the body parsers) answers `400` to any body or query with a key starting with `$` or named `__proto__`, `constructor` or `prototype`, up to 12 levels deep.
- **Emails**: names, notes and error text in message bodies go through `escapeHtml` from `services/mail/emailLayout.js` (the invoice email has its own `esc`).
- **CSV**: `services/csv/csvUtils.js` puts a single quote in front of text cells that start with `= + - @`, tab or carriage return when writing, and removes it when reading; the Business CSV does the same in `csvText`.
- **Text**: `checkText` rejects control characters (other than line breaks and tabs) and bidirectional override characters.
- **Sign-in**: `regenerateSession` gives a new session id at every login, signup and demo start (session fixation). Log lines have line breaks replaced, so a name can't forge a second entry.
- **Server-side requests**: SimpleFIN claim and access URLs are checked by `utils/safeUrl.js` (`https` only, refusing loopback, private, link-local and reserved addresses).
- **Tenant isolation**: every data-access function filters by `owner`; foreign ids return 404. A category, payee, tag or split-line category sent in a request body is checked with `services/database/refs.js` `unknownRef` (and projects with `projectsDb.allOwnedBy`) before a transaction, schedule, occurrence override or budget assignment is written, and a foreign or malformed id answers `400`. Shares are explicit and per account ([Permissions](permissions.md)).
- **Encryption at rest** of notes, payee and customer details and saved secrets ([Encryption](encryption.md)).
- **API keys** are hashed, only valid on report endpoints, and shown once.
- **Uploads**: held in memory only, size-limited (10 MB bank files, 250 MB restores, 64 KB certificates); backup file names are validated against a strict pattern before any path is built, so downloads/deletes can't traverse directories, and backups are always written to the fixed backups folder, with no configurable destination ([Backup internals](backup-internals.md#backup-location)).
- **Business CSV** prefixes cells that start with `=`, `+`, `-`, `@` so spreadsheets won't run them.
- **Container**: the entrypoint drops from root to an unprivileged `app` user (via `gosu`) before running Node; the bundled MongoDB isn't published on a host port.
- **Outbound calls** are limited to: GHCR (update check), the support service (Help), SimpleFIN and Stripe (if connected) and your SMTP, syslog, webhook and Pushgateway endpoints.

## Gaps and risks

1. **Encryption keys derive from one secret.** Each install now generates its own session secret at first start (older images baked a shared one; installs created from them should be treated accordingly). Anyone holding the database plus `.secrets` can decrypt everything.
2. **Sign-up is open by default.** `DISABLE_SIGNUP=true` closes it after the first account; there is no invitation flow.
3. **LDAP over TLS verifies certificates** by default. The Admin > LDAP checkbox (`ldap.verifyCertificate`) can turn that off for a self-signed directory, and `LDAP_TLS_INSECURE` in the environment overrides it either way.
4. **No two-factor authentication**, no hard account lockout (only the capped growing delay, which is in memory and so resets on restart), no audit log of admin actions.
5. **Sessions live in process memory.** A restart ends them all, and several instances don't share them. A password reset, an admin changing someone's admin flag, "Sign out everywhere" (self or admin) and deleting a user end that person's sessions on their next request ([Ending sessions](auth-and-sessions.md#ending-sessions)); otherwise they expire after 12 hours of inactivity. With several instances a revoke can take up to 5 seconds to reach the others.
6. **CSRF coverage**: `/api` is behind the CSRF middleware, and so are the four form posts outside it (`POST /admin/settings/tls`, `/admin/settings/tls/disable`, `/help`, `/demo/start`, through a hidden `_csrf` field). A new non-API POST route must add the same by hand.
7. **`trust proxy`** (changed in 1.5.21): it used to default to `true`, so a client reaching Balanced directly could send a new fake `X-Forwarded-For` with every request and sidestep every per-IP limit (sign-in, sign-up, password-reset mail, API baseline, Help and comments). It now defaults to private-network proxies only (`utils/trustProxy.js`). Still open: a proxy with a public address (for example a CDN or a proxy on another host) is not believed until `TRUST_PROXY` is set to the number of proxies, and the demo sign-up limit (`middleware/demoRateLimit.js`) still keeps its own unpruned in-memory map. Set `TRUST_PROXY` to the real number of proxies.
8. **`/metrics`** is open to anyone who can reach it once enabled without a token.
9. **Backups** include password hashes, key salts and readable amounts; the files are not encrypted. Whoever holds a backup plus the secret holds everything. A personal restore (changed in 1.5.25) does not trust the file's `meta`: `services/backup/restoreValidation.js` requires every document's `owner` to be the restoring user, refuses a duplicate `_id` or one that already exists under another owner, and refuses any reference (an account's `simplefinConnection`, a transaction's `account`, and so on, found from the schemas) to a record owned by someone else, all before anything is deleted. A site restore is an administrator's action and is not restricted this way. A hand-made personal file can still hold values the API would refuse for the person's own data (for example a transaction already `reconciled`), because a genuine backup is indistinguishable from one.
10. **Unescaped HTML in the browser.** Several scripts build rows with template strings containing names (categories, payees, rules, accounts). The CSP stops injected scripts from running, but markup injection is possible, notably by a read-write collaborator who names something with HTML. Escape on output when touching those scripts.
11. **Possible CSP/inline style conflict (unverified).** The CSP `style-src` allows only same-origin and a nonce, yet many templates and scripts use inline `style="..."` attributes. Browsers enforce that; check the browser console for refused-style messages and, if present, either move those styles into the SCSS or add `style-src-attr`.
12. **Dependency note:** `multer` is on 2.x (`^2.5.0`, the first release without the crash on an aborted upload with an asynchronous `fileFilter`; this app's filters are synchronous). Re-run `npm audit` before each release.
13. **Import commit** (fixed in 1.5.5): the account, each row's category and project are checked against the caller, rows are validated and deduplicated, and a request is limited to 5000 rows. Still open for CSV/OFX import: `{ owner, importedId }` is not a unique index, so two simultaneous imports on different servers could both insert a row. Bank sync (fixed in 1.5.16) is covered: one sync per connection per process (`runExclusive` in `services/simplefin/syncService.js`) plus a unique partial index on `{ owner, syncKey }`; `link()` answers 409 for a bank account that is already linked or an account linked to a different one, backed by a unique index on accounts.
14. **Mixed-case names**: payee and tag uniqueness is case-sensitive, so look-alikes can coexist.
15. **The update check** reveals the install's IP and version to the registry; there's no setting to disable the update check.
16. **Saved mail and LDAP passwords are tied to their server** (changed in 1.6.4). The settings forms never receive a stored password, so blank means "keep it", but that used to hold for any host: a session alone could `POST /api/account/smtp/test` (or the admin mail and LDAP tests) with another host and no password and have the saved one sent there. `utils/storedCredential.js` defines the server (mail: host, port, TLS mode, user; LDAP: address, bind DN) and Save and Test both answer 400 ("Enter the password again to use a different server") when it differs and no password is typed, before any DNS lookup or connection. It covers the My Account server, the admin site server (including an `SMTP_PASS` from the environment) and the LDAP bind password; clearing the LDAP address also drops the stored bind password. Separately, `requireTLS` is set for any server saved in Balanced that isn't implicit TLS, except port 25 (`services/mail/safeTransport.js` `requireTls`), so a server that doesn't offer STARTTLS can't receive a login in clear text; `ALLOW_PRIVATE_OUTBOUND=true` lifts it, and `SMTP_HOST` servers keep nodemailer's default. Not covered: someone with a session can still send mail through the saved server to the person's own address (the test and report buttons), and can change the notification address.

## OWASP Top 10 (2021) coverage

A review of what this build does for each category, including what it doesn't. Statuses are from reading the code; the automated tests cover the sign-in and admin guards, account sharing and session ending (see Testing and tooling), not the rest.

| # | Category | What is in place | Gaps |
|---|---|---|---|
| A01 | Broken access control | Every data lookup filters by `owner`; shared accounts go through `resolveAccountAccess` (owner / readwrite / readonly, else 404); `requireAuth` / `requireAdmin` / `requireBusiness` guards; CSRF double-submit on all of `/api` | a new non-API POST route must add the CSRF check by hand; each handler must remember to call its access check (no central policy layer) |
| A02 | Cryptographic failures | bcrypt (12 rounds); AES-256-GCM per-user keys for notes, payee and customer details and secrets; reset tokens random 256-bit, stored as SHA-256; cookies `HttpOnly`, `Secure` over HTTPS | Keys derive from one install secret; plain HTTP is the default until TLS or a proxy is set up |
| A03 | Injection | No SQL (MongoDB through Mongoose, which casts values); `middleware/rejectOperators.js` refuses `$`-operator and prototype-pollution keys in bodies and queries; regex input escaped; no shell or `child_process` use; all user text inserted into HTML goes through `BWEscape.html` (browser) or `escapeHtml` (email); EJS `<%= %>` escapes; CSP is nonce-based with no inline script; CSV exports neutralize formulas | Multipart fields (parsed by multer inside a route) are not covered by `rejectOperators` |
| A04 | Insecure design | Per-IP rate limits, growing delay per account, session revocation, server-side input limits, share roles | No MFA; automated tests cover access control (guards, sharing) but not business rules |
| A05 | Security misconfiguration | Helmet plus a nonce CSP; non-root container; unique secrets generated at first start; errors don't leak internals (`friendlyError`, generic 500) | HTTP by default; `TRUST_PROXY` unset trusts every `X-Forwarded-For` hop; demo mode is a separate switch to keep off in production |
| A06 | Vulnerable and outdated components | `npm audit` reported 0 vulnerabilities on 2026-10-15 after the 1.3.5 updates; the committed `package-lock.json` is what the Docker build installs; Express 5, Mongoose 9, bcrypt 6, Helmet 8; no third-party scripts | Audits are manual: re-run `npm audit` before each release (new advisories appear all the time); `multer` is kept on `^2.5.0` |
| A07 | Identification and authentication failures | Throttle and rate limits, 8 to 128 character passwords, new session id at every sign-in, per-user session revocation and a 12-hour idle timeout, LDAP certificates verified | No MFA; no breached-password check; no self-service password change screen |
| A08 | Software and data integrity failures | Update check only reads image tags; backup file names are validated; JSON only (no unsafe deserialization); no third-party scripts or CDNs | A restore trusts the archive an administrator uploads |
| A09 | Logging and monitoring failures | winston to console, files, syslog or webhook; sign-in failures and delays logged; line breaks stripped from log lines | No audit log of admin actions; no alerting |
| A10 | Server-side request forgery | The addresses a user can supply are SimpleFIN setup and access URLs (must be `https` and resolve to a public address, `utils/safeUrl.js`) and SMTP hosts (My Account and Admin mail server pages): `assertPublicHost` refuses private addresses on save and test, and `services/mail/safeTransport.js` checks again at every send and connects to the checked address with the certificate name verified against the host. `SMTP_HOST` from the environment is operator-set and not checked; other outbound hosts are administrator settings | DNS rebinding between the check and the SimpleFIN request (mail is pinned to the checked address); redirects are not re-checked; `ALLOW_PRIVATE_OUTBOUND=true` switches the check off |

## Hardening checklist

- Set your own `sessionSecret` before first use; back it up with the database.
- Put HTTPS in front; set `WEB_PROTOCOL: https`, `APP_BASE_URL` and `TRUST_PROXY`.
- Keep the server off the public internet, or protect it with a VPN or authenticating proxy, because of open sign-up.
- Set a `/metrics` bearer token if you enable metrics.
- Store backups off the server; treat them as sensitive.
- Run MongoDB without a published port (the default); add authentication if you expose it.
- Rotate the container image regularly ([Deployment](deployment.md)).
