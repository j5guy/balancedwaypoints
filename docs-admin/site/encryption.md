---
title: Encryption
summary: "Field-level encryption at rest: what is encrypted, key derivation, formats, blind indexes and migrations."
space: administration
path: balanced-encryption
parent: balanced-waypoints-admin
published: true
app: balanced
tags: balanced, security, encryption
sidebar_position: 11
---

# Encryption

Code: `utils/secretCrypto.js`, `utils/ownerKeys.js`, `utils/apiKeyCrypto.js`, `services/database/notesCrypto.js`, and the `prepareWrite` / `decorate` pair in each `services/database/*` module. Operator-facing summary: [Data encryption](/balanced-waypoints/administering/data-encryption).

## What is encrypted

AES-256-GCM, random 12-byte IV per value, auth tag appended to the ciphertext, both base64. Stored as `<field>Iv` and `<field>Ciphertext`.

| Model | Encrypted fields |
|---|---|
| Transaction, Schedule, Account | `notes` (and split `notes`, schedule override notes and split notes) |
| Payee | `name`, `address`, `phone`, `accountNumber` (name also has the `nameHash` blind index) |
| Customer | `email`, `address`, `phone`, `notes` |
| Invoice | `notes`, each line's `description` |
| SimplefinConnection | `accessUrl` |
| StripeConnection | `key` |
| User | `smtp.pass` |
| Settings | `ldap.bindPass`, `mail.pass` (legacy key, see below) |

Not encrypted: amounts, dates, account names, category and group names, tags, rule contents, schedule names, project and entity names, customer and invoice names and numbers. Reports and budgets aggregate these inside MongoDB.

## Keys

- `sessionSecret` is the root secret.
- Every `User` has a random 32-byte `keySalt` (select: false) created on user creation.
- `utils/ownerKeys.js` keeps `userId → salt` in memory (`register`, `forget`) and derives, with HKDF-SHA-256 and the secret as input key material:
  - the **encryption key**: info `balanced-owner-encryption-v2`
  - the **blind-index key**: info `balanced-owner-blind-index-v2`
- Salts are loaded at boot (`ownerKeys.start()`) and reloaded every 60 seconds. A save hook on `User` registers a new user's salt immediately. Users with no salt get one provisioned at load.
- `encrypt(plaintext, ownerId)` uses the owner's key and prefixes the IV with `v2.`. `decrypt` chooses the key by that prefix. Missing keys for a `v2.` value throw (user deleted, or keys not loaded yet).

## Legacy format

Values without the `v2.` prefix use a single shared key: `HMAC-SHA256(sessionSecret, 'secret-encryption-key-v1')`. They are still read, and `encrypt()` with no `ownerId` still writes them (this is what the site LDAP and mail passwords use, and the `SETTINGS_IN_DATABASE` copy has its own HKDF key). Legacy payee hashes use `blind-index-key-v1`; `findByName` checks both.

## Blind index

A payee's `nameHash` is `HMAC-SHA256(blindIndexKey, name)` (exact, case-sensitive). It backs the unique index and exact lookups (`findByName`, `findOrCreateByName`) because randomized ciphertext can't be compared. Payee lists are sorted in application code after decrypting.

## Other secrets

| Secret | Method |
|---|---|
| Passwords | bcrypt, 12 rounds |
| API keys | HMAC-SHA256 keyed from `sessionSecret` (`api-key-hash-v1`), only the digest stored |
| Reset tokens | SHA-256 of a random 256-bit token, 1 hour TTL |
| Session cookies, CSRF tokens | Signed/HMAC'd with `sessionSecret` |

## Migrations

| Script | Purpose |
|---|---|
| `scripts/encryptExistingData.js` | Plaintext → encrypted (legacy key). |
| `scripts/migrateToOwnerKeys.js [--apply]` | Legacy → per-owner keys. Round-trips each value before writing. Stop the app first. |

## Consequences and limits

- Losing or changing `sessionSecret` makes every encrypted field permanently unreadable; there is no rotation tool.
- Older images baked a random `session-secret` at build time, so installs that kept it share it with others on that image. Current images generate one per install at first start ([Security notes](security.md)).
- Backup files keep ciphertext as-is, so a restore needs the same secret and (for user scope) the same user ids and salts.
- A full database dump contains every user's `keySalt`. With the session secret, all data can be decrypted; the per-user keys limit blast radius from application bugs and deleted users, not a stolen secret.
- Deleting a user discards the salt, making copies of their data in old backups unreadable.
