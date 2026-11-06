// Disaster recovery for the session secret. Everything encrypted at rest (payee names, notes, passwords) opens only
// with the install's session secret, and the secret lives in a Docker volume next to the data, so a lost machine
// takes both. An admin sets a recovery passphrase once; from then on every site backup carries the secret sealed
// under a key derived from that passphrase (scrypt, then AES-256-GCM). On a new machine,
// scripts/recoverSecret.js opens the envelope from any such backup with the passphrase and puts the secret back, and
// the backup then restores normally. Neither the passphrase nor the unwrapped secret is stored anywhere.
const crypto = require('crypto');

const VERSION = 1;
const MIN_PASSPHRASE = 12;
const MAX_PASSPHRASE = 200;
// 64 MiB of memory per guess: slow enough to make guessing a long passphrase from a stolen backup impractical.
const KDF = { N: 1 << 16, r: 8, p: 1 };
const MAXMEM = 256 * 1024 * 1024;

const deriveKey = (passphrase, salt, params) => crypto.scryptSync(String(passphrase).normalize('NFKC'), salt, 32, { ...params, maxmem: MAXMEM });

// A short fingerprint of the secret, kept in the envelope so a stale envelope (the secret was changed after the
// passphrase was set) can be told apart from a current one without the passphrase.
const fingerprint = (secret) => crypto.createHmac('sha256', String(secret)).update('recovery-fingerprint-v1').digest('hex').slice(0, 16);

function checkPassphrase(passphrase) {
    if (typeof passphrase !== 'string' || passphrase.length < MIN_PASSPHRASE) return `The recovery passphrase must be at least ${MIN_PASSPHRASE} characters`;
    if (passphrase.length > MAX_PASSPHRASE) return `The recovery passphrase must be ${MAX_PASSPHRASE} characters or fewer`;
    if (!passphrase.trim()) return 'The recovery passphrase can\'t be only spaces';
    return null;
}

function wrapSecret(secret, passphrase) {
    const salt = crypto.randomBytes(16);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(passphrase, salt, KDF), iv);
    const body = Buffer.concat([cipher.update(String(secret), 'utf8'), cipher.final()]);
    return {
        v: VERSION,
        kdf: 'scrypt',
        N: KDF.N, r: KDF.r, p: KDF.p,
        salt: salt.toString('base64'),
        iv: iv.toString('base64'),
        data: Buffer.concat([body, cipher.getAuthTag()]).toString('base64'),
        fp: fingerprint(secret)
    };
}

const isEnvelope = (value) => !!value && typeof value === 'object' && value.v === VERSION && value.kdf === 'scrypt'
    && ['salt', 'iv', 'data', 'fp'].every((key) => typeof value[key] === 'string');

// Returns the secret, or throws Error('Wrong recovery passphrase, or the envelope is damaged').
function unwrapSecret(envelope, passphrase) {
    if (!isEnvelope(envelope)) throw new Error('This backup has no recovery envelope');
    const params = { N: envelope.N, r: envelope.r, p: envelope.p };
    // Parameters come from the file: refuse anything that would make a guess cost far more than ours.
    if (![params.N, params.r, params.p].every(Number.isInteger) || params.N > (1 << 20) || params.r > 16 || params.p > 4) {
        throw new Error('This backup\'s recovery envelope uses settings this version won\'t accept');
    }
    try {
        const data = Buffer.from(envelope.data, 'base64');
        const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(passphrase, Buffer.from(envelope.salt, 'base64'), params), Buffer.from(envelope.iv, 'base64'));
        decipher.setAuthTag(data.subarray(data.length - 16));
        const secret = Buffer.concat([decipher.update(data.subarray(0, data.length - 16)), decipher.final()]).toString('utf8');
        if (fingerprint(secret) !== envelope.fp) throw new Error('fingerprint');
        return secret;
    } catch (err) {
        throw new Error('Wrong recovery passphrase, or the envelope is damaged');
    }
}

module.exports = { MIN_PASSPHRASE, MAX_PASSPHRASE, checkPassphrase, wrapSecret, unwrapSecret, isEnvelope, fingerprint };
