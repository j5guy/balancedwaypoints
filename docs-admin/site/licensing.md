---
title: Licensing
summary: "How the license gate, key validation, included modules and offline tokens work."
space: administration
path: balanced-licensing
parent: balanced-waypoints-admin
published: true
app: balanced
tags: balanced, licensing
sidebar_position: 19
---

# Licensing

Balanced Waypoints is source-available (Elastic License 2.0). A self-hosted install needs a license key, enforced by a gate that runs before almost every request. Operator view: [License](/balanced-waypoints/administering/license).

## Where it lives

| Concern | File |
|---|---|
| Service URL(s), app identity (`balancedwaypoints`) | `config/licensing.js` |
| Cached license document (singleton) | `models/license.js`, `services/database/license.js` |
| Calls to the licensing service | `services/licensing/client.js` |
| Validate, activate, "is it active?" | `services/licensing/gate.js` |
| Add-on check | `services/licensing/addons.js` |
| Offline tokens | `services/licensing/offline.js` |
| Daily re-check | `services/licensing/scheduler.js` |
| Request-time gate | `middleware/license.js`, wired by `middleware/accessGate.js` |
| UI and API | `controllers/licenseController.js`, `routes/licensePages.js`, `routes/api/license.js`, `views/license/enter.ejs`, `views/admin/license.ejs`, `public/js/license.js`, `public/js/adminLicense.js` |

## The cached document

One `License` document (`_id: 'singleton'`): `instanceId` (UUID created on first use; identifies the install), `key`, `type` (`lifetime` or `admin`), `status`, `email`, `expiresAt`, `addons[]`, `lastValidatedAt` and `lastValidationReachable`. It lives in the app's own database, so it survives container recreation and is included in site backups (and replaced by a restore).

## The gate

`requireLicense` reads the cached document on every request. `isLicenseActive` is simply "has a key and `status === 'active'`". Not active → pages redirect to `/license`; `/api/*` answers `402 {error, licenseStatus}`. Exempt prefixes: `/license`, `/api/license`, `/api/auth/csrf-token` (the activation page needs a CSRF token first).

`middleware/accessGate.js` is the single place the gate is attached in `server.js`; it simply re-exports `requireLicense`.

## Talking to the licensing service

`client.js#post` tries each URL of `LICENSE_SERVER_URL` (default `https://licensing.allthewaypoints.com`, comma-separated failover list of the **same** service) with a 10-second timeout, falling through to the next one on any answer that is not the licensing app's own JSON (a network error, a 5xx, an HTML or empty page). A 403 or 404 is definitive only when it is JSON with `valid: false` (`isDefinitiveDenial`, what `/api/validate` returns for an unknown key or a key for another app): the public hostname is behind Cloudflare, which answers 403 with an HTML page for WAF blocks, bot checks and challenges, and a misrouted mirror or proxy answers 404, and those must never revoke a license. Endpoints: `POST /api/validate {app, key, instanceId}`, and `POST /api/checkout {app, email}` (buy a license). There is no shared secret: the service rate-limits instead.

## Activation and re-validation

- `gate.activate(key)`: offline tokens are verified locally; otherwise `validateKey` must return `valid` and a `key`, which is saved with type, status, email, expiry and add-ons.
- `gate.revalidate()` runs at start-up and daily at 01:30: offline keys and empty keys are skipped; a response with a `key` updates the cache; a response without one marks the stored key `revoked` only when it says `valid: false` (any other answer is treated like an unreachable service and keeps the last state); a network failure only sets `lastValidationReachable = false` (the install keeps working).
- `POST /api/license/refresh` (admin) calls `revalidate()` and reports `502` if the service was unreachable.

## Included modules

`hasAddon(name)` is true when the license is active and the name is in the `INCLUDED` set in `addons.js` (today only `business`, see [Business mode](business-mode.md)), or `type === 'admin'`, or the name is in `addons[]`. Business mode used to be a paid add-on, so `addons[]` is still stored and read, but nothing has to be bought or granted for it. There is no add-on checkout: the `GET /admin/license/addon-checkout` route and `client.startAddonCheckout` were removed in v1.5.24.

## Offline licenses

`AWPOFFLINE.<payload>.<signature>`: `payload` is base64url JSON `{app, type, email, expiresAt, addons}`, `signature` is a base64url signature over the payload text, checked with `crypto.verify(null, ...)` against the public key in `LICENSE_OFFLINE_PUBLIC_KEY_JWK` (the algorithm follows the key type, so the key must match whatever signed the token). Verification checks the signature, `app === 'balancedwaypoints'` and expiry **at activation time only**; after that the key is never re-checked, so its expiry isn't enforced later.

## Trials

The free trial was removed in v1.2.2. A previously issued trial key keeps working until the licensing service says otherwise.
