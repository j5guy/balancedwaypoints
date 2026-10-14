---
title: Licensing
space: administration
path: balanced-licensing
parent: balanced-waypoints-admin
published: true
app: balanced
tags: docker, install, self-hosted, hosted
sidebar_position: 6
---

# Licensing System 

Balanced Waypoints is source-available under the Elastic License 2.0 — a self-hosted install still
needs a license key to unlock the app, enforced by a gate that runs before every request. This page
explains exactly how that gate, key validation, and offline licenses work.

## Where it lives

| Concern | File |
|---|---|
| Instance identity, licensing server URL(s) | `config/licensing.js` |
| Cached license state (one document per instance) | `models/license.js` |
| Reading/writing the cached state | `services/database/license.js` |
| Talking to the licensing service | `services/licensing/client.js` |
| Business logic (validate, activate, "is this active?") | `services/licensing/gate.js` |
| Offline token verification | `services/licensing/offline.js` |
| Periodic revalidation | `services/licensing/scheduler.js` |
| Request-time enforcement | `middleware/license.js`, `middleware/accessGate.js` |
| UI/API surface | `controllers/licenseController.js`, `routes/licensePages.js`, `routes/api/license.js` |
| Client-side forms | `public/js/license.js`, `public/js/adminLicense.js` |

## The cached license document

There's exactly one `License` document per instance (`_id: 'singleton'`), holding an `instanceId` (a
UUID generated on first access, identifying this install to the licensing service), the `key`, its
`type` (`lifetime`/`admin`), `status` (`active`/`expired`/`revoked`/`unknown`), `email`,
`expiresAt`, and revalidation bookkeeping (`lastValidatedAt`, `lastValidationReachable`). Every
request that isn't for `/license`, `/api/license`, or `/api/auth/csrf-token` reads this cached
document — the licensing service is never called synchronously on the request path.

## Revalidation loop

`services/licensing/scheduler.js` runs `gate.revalidate()` once immediately at boot, then daily at
1:30am via `node-cron`. `revalidate()`:

1. Ensures an `instanceId` exists (creating the singleton document on first-ever call).
2. If the cached key is an **offline token** (see below), does nothing — offline licenses are verified
   once, locally, at activation time, and never checked in with the server again.
3. If there's no key at all, does nothing — the instance stays gated at `/license`, and *does not*
   request one on its own.
4. Otherwise, calls `client.validateKey(cached.key, instanceId)` and handles the result:
   - **Valid** (the response includes a `key`) → overwrite the cached `status`/`type`/`expiresAt` via
     `saveValidatedLicense`, which also sets `lastValidatedAt` and `lastValidationReachable: true`.
   - **Definitively invalid** (the service responded but without a `key` — its own way of saying "not
     recognized," which `client.js` maps from a 404/403) → mark `status: 'revoked'`, keeping the same
     key/type/email/expiresAt otherwise.
   - **Unreachable** (network error, timeout, non-definitive failure) → `markUnreachable()` sets
     `lastValidationReachable: false` and leaves `status`/`expiresAt` untouched.

That last branch is the entire grace-period mechanism: there's no separate grace-period timer or
countdown. `services/licensing/client.js`'s `post()` walks each URL in `config/licensing.js`'s
`serverUrls` list in turn (10-second timeout each; `serverUrls` supports comma-separated **mirrors of
the same service**, not alternate services, via the `LICENSE_SERVER_URL` env var), treating a 404/403
as a definitive answer returned immediately and anything else that fails as retriable, falling through
to the next URL in the list.

## Is the license active right now?

`gate.isLicenseActive(doc, now)` is a small pure function, checked on every gated request:
- `false` if there's no document, no key, or `status !== 'active'`.
- Deliberately **ignores** `lastValidationReachable`/`lastValidatedAt`. A self-hosted install that
  loses network access to the licensing service keeps running on its last good verdict indefinitely —
  there's no forced lockout from a licensing-service outage or a firewalled/air-gapped host, as long as
  the last successful check said "active." The only way to lock out an already-active license is an
  explicit revoke the service actually confirms.

## Activation and checkout

- **Activating a key** (`gate.activate(key)`): if the key is an offline token, verified entirely
  locally via `offline.verifyOfflineLicense` (see below); otherwise `client.validateKey` is called, and
  the result is only cached if the response includes both a `key` and `valid: true` — otherwise it
  throws with the service's own error message (or a default), so the activation UI can show an actual
  error instead of silently treating it as "unreachable." This is the path used both by a fresh install entering a purchased key, and by
  an admin replacing the key on record from Admin > License.
- **Checkout**: `licenseController.js#checkout` redirects to a hosted Stripe checkout URL obtained from
  `client.startCheckout(email)`; on failure it redirects back to `/license` with an error message
  rather than throwing.

There's no key-normalization step for a plain key on the client (unlike an offline token's payload,
which is case-sensitive — see `licenseController.js#activate`'s comment on this).

## Offline licenses

An offline license is a self-contained signed token, prefixed `AWPOFFLINE.`, checked via
`services/licensing/offline.js`:
- `isOfflineToken(key)` — checks the prefix.
- `verifyOfflineLicense(token, expectedApp)` — the token is three dot-separated parts
  (`AWPOFFLINE.<payload>.<signature>`). The payload is verified against a public key loaded from the
  `LICENSE_OFFLINE_PUBLIC_KEY_JWK` environment variable (a JWK, parsed and turned into a `crypto`
  public key) using `crypto.verify`, then checked that `payload.app` matches this app's identity
  (`balancedwaypoints`, from `config/licensing.js`) and that `payload.expiresAt` (if present) hasn't
  passed.

Offline licenses never make a network call, ever — not at activation, not on the daily revalidation
loop (step 2 above short-circuits before any network attempt). Only their locally-embedded expiry, if
any, is re-checked on every request via `isLicenseActive`. This is the path for air-gapped or
network-restricted self-hosted deployments.

## No shared secret

An earlier version of this class of app sent a shared `x-license-secret` header on every licensing
call. It was removed on purpose: that secret was identical across every customer's install, baked into
software distributed to run on hardware the app authors don't control, so any single leaked
self-hosted install would have compromised the licensing service for everyone. The licensing service's
`/api/validate` endpoint is public today, protected instead by rate limiting on the
service's own side.

## Enforcement

`middleware/accessGate.js` is a one-line re-export of `requireLicense` from `middleware/license.js`,
mounted in `server.js` before every router. `requireLicense` allowlists three prefixes —
`/license`, `/api/license`, and `/api/auth/csrf-token` (the CSRF-token endpoint the license page's own
form needs before it can call the activation API) — so the activation flow works while gated. For
every other path, it loads the cached license doc and calls `isLicenseActive`; if inactive, it returns
a JSON 402 for `/api/*` paths or redirects to `/license` otherwise — including the login page, since a
fully logged-out visitor shouldn't be able to tell the app is even functional.

This file is deliberately the **single swap point** between this open-source repository (which
enforces the gate unconditionally, with no environment-variable bypass) and a privately-hosted cloud
fork of the app, which would replace this one file with a check against a separate subscription/account
system instead. Self-hosted users only ever see the unconditional variant.

See [Overview](overview.md) for the hosted-vs-self-hosted split this licensing system exists to
support, and [Using the App](using-the-app.md#self-hosted-license-activation) for what activation looks
like from the UI.
