const crypto = require('crypto');
const ownerKeys = require('./ownerKeys');

// Encrypts data at rest in MongoDB with AES-256-GCM. The server needs the
// plaintext back (to show it, bind to LDAP, send mail, sync a bank), so this
// is reversible encryption, not hashing.
//
// Two formats exist side by side:
//  - v2 (per-owner): the key comes from the owner's own salt plus sessionSecret
//    (see utils/ownerKeys.js). Used whenever an owner is passed. The stored iv
//    carries a "v2." prefix, so what a value was written with is never guessed.
//  - legacy: one key derived from sessionSecret alone, no prefix. Still READ
//    everywhere (data written before per-owner keys), and still WRITTEN for
//    things that belong to no one person — the LDAP bind password — and as a
//    safety net if an owner's salt isn't loaded yet. scripts/migrateToOwnerKeys.js
//    converts stored legacy values to v2.
const V2 = 'v2.';

// Domain-separated via the HMAC label so it can never collide with
// sessionSecret's other use signing session/CSRF cookies.
function deriveLegacyKey() {
    return crypto.createHmac('sha256', process.env.sessionSecret).update('secret-encryption-key-v1').digest();
}

// A separate, domain-separated key for the legacy blind index — deliberately
// not deriveLegacyKey()'s own output, so an index can never be run backwards
// through the encryption key (or vice versa).
function deriveLegacyBlindIndexKey() {
    return crypto.createHmac('sha256', process.env.sessionSecret).update('blind-index-key-v1').digest();
}

const hmacHex = (key, value) => crypto.createHmac('sha256', key).update(String(value)).digest('hex');

// Deterministic HMAC "blind index" for a value that's encrypted at rest but
// still needs an exact-match/uniqueness lookup in MongoDB (e.g. Payee.name —
// see models/payee.js) — random-IV AES-GCM ciphertext can't be queried or
// deduped on directly. Reveals only whether two values are equal, nothing
// about the value itself. With an owner it is keyed per owner.
function hashLookup(value, ownerId) {
    if (!value) return null;
    const keys = ownerId ? ownerKeys.keysFor(ownerId) : null;
    return hmacHex(keys ? keys.idx : deriveLegacyBlindIndexKey(), value);
}

// The index as it was written before per-owner keys, for finding rows that
// haven't been migrated yet.
function hashLookupLegacy(value) {
    if (!value) return null;
    return hmacHex(deriveLegacyBlindIndexKey(), value);
}

function seal(plaintext, key, ivPrefix) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const body = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return {
        iv: ivPrefix + iv.toString('base64'),
        ciphertext: Buffer.concat([body, authTag]).toString('base64')
    };
}

function encrypt(plaintext, ownerId) {
    if (!plaintext) return { iv: null, ciphertext: null };
    if (ownerId) {
        const keys = ownerKeys.keysFor(ownerId);
        if (keys) return seal(plaintext, keys.enc, V2);
        // The owner's salt isn't loaded (a user created moments ago by another
        // instance). Writing in the legacy format is still correct and is
        // picked up by the migration script; failing the save would not be.
        require('./logger').warn(`No encryption key loaded for owner ${ownerKeys.idOf(ownerId)}; wrote legacy format`);
    }
    return seal(plaintext, deriveLegacyKey(), '');
}

function decrypt({ iv, ciphertext }, ownerId) {
    if (!iv || !ciphertext) return null;
    let key = null;
    let rawIv = iv;
    if (iv.startsWith(V2)) {
        const keys = ownerId ? ownerKeys.keysFor(ownerId) : null;
        if (!keys) throw new Error('Cannot decrypt: no key for this data\'s owner (user deleted, or key not loaded yet)');
        key = keys.enc;
        rawIv = iv.slice(V2.length);
    } else {
        key = deriveLegacyKey();
    }
    const data = Buffer.from(ciphertext, 'base64');
    const authTag = data.subarray(data.length - 16);
    const encrypted = data.subarray(0, data.length - 16);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(rawIv, 'base64'));
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

const isLegacy = (iv) => !!iv && !iv.startsWith(V2);

module.exports = { encrypt, decrypt, hashLookup, hashLookupLegacy, isLegacy };
