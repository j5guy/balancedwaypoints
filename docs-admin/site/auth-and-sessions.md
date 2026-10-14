---
title: Auth and Sessions
space: administration
path: balanced-auth-and-sessions
parent: balanced-waypoints-admin
published: true
app: balanced
tags: docker, install, self-hosted, hosted
sidebar_position: 5
---

# Auth & Sessions

How login, sessions, API keys, and account sharing work. Only two auth mechanisms exist in this
codebase — there's no OIDC/SAML/SSO support anywhere, and no Passport dependency: LDAP is driven
directly through `ldapjs`.

## Local accounts

`authController.js#signup` requires an email and an 8+ character password, hashes it with
`bcrypt.hash(password, 12)`, and creates the `User`. The **first account ever created on an instance
is automatically made admin** (`userCount === 0`), as is any signup whose email matches the
`ADMIN_EMAIL` environment variable — there's no separate "claim the instance" step beyond signing up
first. `authController.js#login` looks up the user by lowercase email, explicitly requesting the
normally-hidden `passwordHash` field (`select: false` by default on the schema — see
[Data Model → User](data-model.md#user-modelsuserjs)), and compares it with `bcrypt.compare`; a
password is deliberately not compared at all (rather than throwing) when the matched account has no
`passwordHash`, since that means it's an LDAP-provisioned account instead.

There's no self-service "forgot password" flow. If a local user loses their password, an admin resets
it directly from Admin > Users (`adminController.js#resetUserPassword`, `PUT /api/admin/users/:id/password`
in effect) — refused for LDAP-sourced accounts, since those have no local password to reset. Unlike
some other apps in this codebase, resetting a password this way does **not** set any
"must change password on next login" flag — there is no such field on `User` at all; the admin simply
tells the affected person the new password out of band.

## LDAP / Active Directory

Only active when Admin > LDAP is configured and enabled (or, before that's ever been set up, when
`LDAP_URL`/`LDAP_ENABLED`/etc. are set in the environment — `config/ldapAuth.js`'s
`resolveLdapConfig` prefers the database-stored settings and only falls back to `.env`). Unlike some
Node apps that use `passport-ldapauth`, this one drives `ldapjs` directly
(`config/ldapAuth.js#authenticateLdap`): it binds as a service account, searches for the entered
username against a configurable filter (must contain the literal placeholder `{{username}}`, e.g.
`(sAMAccountName={{username}})`), then attempts a second bind as the found entry's DN with the
submitted password to actually verify the credential. The entered username is escaped against LDAP
filter injection (RFC 4515) before being spliced into the search filter.

`authController.js#loginLdap` calls that, then pulls `sAMAccountName`/`uid` as the username and
`mail`/`cn`/`displayName` as email/display name from the directory response (directory attributes are
matched case-insensitively per RFC 4517, and ldapjs may hand back a single value as a one-element
array depending on the directory's schema — both are normalized before use). On first successful
login it creates a **local shadow `User` record** (`authSource: 'ldap'`, `ldapUsername` set) — no
`passwordHash` is ever stored for it. If the directory has no `mail` attribute, the account falls back
to a non-routable placeholder email (`<username>@ldap.local`) until the user sets a real
`notifyEmail` themselves. Every subsequent login re-authenticates against the directory and self-heals
`email`/`displayName` from whatever the directory currently reports — unless the fresh email would
collide with a different existing account, in which case the login is rejected with a 409 rather than
silently merging two accounts.

Because there's a real `User` document either way, everything downstream (sessions, admin flags,
theme preferences, account ownership/sharing) works identically regardless of which auth mode created
it.

## Establishing a session

Both paths funnel into `authController.js#establishSession`, which writes:

```js
req.session.userId = user._id;
req.session.email = user.email;
req.session.displayName = user.displayName;
req.session.isAdmin = user.isAdmin;
req.session.themeColors = user.themeColors;
req.session.homeDashboard = user.preferences.homeDashboard;
```

and calls `req.session.save()`. `themeColors` and `homeDashboard` are denormalized into the session
specifically so the locals-injector middleware (`server.js`) and the `/` redirect
(`routes/pages.js`) never need a database round-trip — both are re-synced into the session whenever
`authController.js#updatePreferences` changes them, so an edit takes effect immediately rather than
waiting for the next login.

## Session storage

`middleware/session.js` configures `express-session` with:
- `secret`: `process.env.sessionSecret` — baked into the Docker image at build time and persisted via
  a volume, with a fallback that generates one on first boot if that path turns out to be empty (see
  [Architecture → Deployment notes](architecture.md#deployment-notes)).
- `resave: false`, `saveUninitialized: false`, `rolling: true` (the cookie's expiry is refreshed on
  every request, not just at login).
- Cookie: `secure: 'auto'` (trusts `req.secure`, which reflects `X-Forwarded-Proto` behind a reverse
  proxy thanks to `server.js`'s `trust proxy: true` — correct whether this instance serves plain HTTP,
  terminates its own HTTPS, or sits behind someone else's TLS-terminating proxy), `httpOnly: true`,
  `sameSite: 'lax'`, 12-hour `maxAge`.

**No external session store is configured** — sessions live in the default in-memory `MemoryStore`.
Two practical consequences worth knowing:
- Restarting the app process logs everyone out.
- Sessions aren't shared across multiple instances — this app isn't designed to be horizontally
  scaled behind a load balancer as-is.

For a single self-hosted container (the only supported deployment shape today), neither is an issue in
practice. `middleware/auth.js#requireApiKeyOrAuth` (see [API keys](#api-keys) below) deliberately
avoids writing to `req.session` on a key-authed request for exactly this reason — doing so would make
`express-session` create and try to save a brand-new orphan session on every single poll from a
cookie-less caller, leaking memory over time.

## CSRF protection

The whole `/api` router is wrapped in `csrf-csrf`'s double-submit-cookie protection
(`middleware/csrf.js`), which the frontend satisfies by first fetching a token from
`GET /api/auth/csrf-token` (one of the few routes reachable with no active license — see
[Architecture → Middleware pipeline](architecture.md#middleware-pipeline)). The CSRF secret is
deliberately *not* tied to the session id, since `saveUninitialized: false` means an anonymous request
that never touches `req.session` gets a fresh session id on every request; the double-submit cookie
plus HMAC secret already provides CSRF protection on its own without that binding.

## Route-level guards

`middleware/auth.js` exports several guards applied per-route in `routes/*.js` and `routes/api/*.js`:
- **`requireAuth`** — checks `req.session.userId`; redirects to `/auth/login?redirect=…` if absent.
  Used on page routes.
- **`requireApiAuth`** — the JSON equivalent: 401 JSON if absent. Used on almost every `/api` route.
- **`requireAdmin`** / **`requireApiAdmin`** — checks `req.session.isAdmin`; renders a 403 error page
  (pages) or returns 403 JSON (API) if absent. `requireApiAdmin` also 401s outright if there's no
  session at all, rather than assuming `requireApiAuth` already ran.
- **`requireApiKeyOrAuth`** — see below.

## API keys

Each user can generate their own **read-only** API key from My Account > API access
(`POST /api/account/api-key`, `accountController.js#generateApiKeyForAccount`,
`utils/apiKeyCrypto.js#generateApiKey`) for hitting reporting endpoints from an external tool (e.g. a
Grafana Infinity datasource against `/api/reports/*`). The raw key (`bwp_` + 64 hex characters) is
shown exactly once at creation time; only an HMAC-SHA256 digest of it is stored
(`models/user.js`'s `apiKey.hash`, `select: false`), keyed off `sessionSecret` and domain-separated
from its other uses (session/CSRF cookie signing, `utils/secretCrypto.js`'s AES key) so it can never
collide with them. HMAC (not bcrypt, this app's password convention) is used specifically because its
determinism allows a presented key to be looked up directly by its hash — bcrypt's per-hash salt would
rule that out, and its slow cost function exists to blunt brute-forcing low-entropy human passwords,
which doesn't apply to a random 256-bit token.

`middleware/auth.js#requireApiKeyOrAuth` accepts either an existing session or an
`Authorization: Bearer <key>` header, and is deliberately scoped to `routes/api/reports.js` only
(least privilege — a leaked read-only report key can't touch transactions, accounts, or admin routes).

## Account sharing

Every user's accounts, categories, payees, tags, rules, and schedules are private by default — full
budget isolation per person on a shared instance. A user can additionally grant another user access to
one specific `Account` (`models/accountShare.js`, `services/database/accountShares.js`), as `readonly`
or `readwrite`, from that account's own page. This is deliberately narrower than a shared "household"
pool: sharing doesn't merge two people's budgets, it grants visibility/edit rights into one account.

`services/authz/actingOwner.js#resolveActingOwner` is the shared primitive nearly every write endpoint
uses to figure out whose data a request should actually operate on, based on which of two params is
present (checked on both the query string and the body, since callers hit this from GET and
POST/PUT/DELETE alike):
- **`account=<id>`** (register context — viewing or entering a transaction on a specific account,
  owned or shared): the effective owner is that account's owner, and the caller's role is whatever
  `AccountShare` (or plain ownership) grants them on it. A write with only `readonly` access is
  rejected with a 403.
- **`for=<ownerId>`** (management context — the "Managing: [owner]" switcher on the standalone
  Budget/Payees/Rules/Schedules pages): requires an existing `readwrite` share with that owner on
  *some* account, since Categories/CategoryGroups/Payees/Tags/Rules aren't per-account in the data
  model — a `readwrite` share on even one account implies full access to that owner's whole
  categorization system. `Schedule`s are the one exception that stays account-scoped even when acting
  as someone else (`services/database/accountShares.js#listWritableAccountIds`), since a schedule
  always belongs to one specific account.
- **Neither param**: the caller's own data.

`GET /api/accounts/shared-with-me` lists every account someone else has shared with the current user;
`GET /api/accounts/acting-owners` lists every owner the current user holds at least one `readwrite`
share with, populating the "Managing" dropdown. Sharing itself is managed per-account via
`GET/POST /api/accounts/:id/shares` and `PUT/DELETE /api/accounts/:id/shares/:shareId`
(`controllers/accountsController.js`), which resolve the invitee by email and upsert on
`{ account, sharedWith }` — re-sharing the same account with the same person just updates the
permission level rather than erroring on the unique index.
