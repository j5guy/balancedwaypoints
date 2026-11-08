// Restoring a site backup together with its session secret, entirely from the browser. Replaces the old
// "copy the file in, run scripts/recoverSecret.js, restart" steps: the recovery passphrase opens the envelope inside
// the backup, the secret is saved to <secrets folder>/session-secret and put to use in this running process (no
// restart), and then the data is restored. If the restore fails, the file and the running secret go back as they were.
//
// Used by the first-run page of a brand-new install (controllers/setupRestoreController.js) and by Admin > Backups.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const backupService = require('./backupService');
const usersDb = require('../database/users');
const ownerKeys = require('../../utils/ownerKeys');
const logger = require('../../utils/logger');
const { unwrapSecret, isEnvelope, fingerprint } = require('./recoveryEnvelope');

const SITE_CTX = { scope: 'site' };

// Read on every call, not at load, so a test can point it at a temporary folder.
const secretsDir = () => path.resolve(process.env.SECRETS_DIR || path.join(__dirname, '..', '..', '.secrets'));
const secretFile = () => path.join(secretsDir(), 'session-secret');

let busy = false;

// Whether this install is still empty, which is the only time the first-run page may replace everything.
async function isFreshInstall() {
    return (await usersDb.count()) === 0;
}

function peekEnvelope(buffer) {
    try {
        const dump = JSON.parse(zlib.gunzipSync(buffer).toString('utf8'));
        const envelope = dump && dump.meta && dump.meta.recovery;
        return isEnvelope(envelope) ? envelope : null;
    } catch (err) {
        return null;
    }
}

// Whether the secret in use can be changed from here: it has to live in the secrets folder (what the container's
// start-up script reads), not come from the sessionSecret environment variable, which the app can't edit and which
// would win again at the next start. Returns null when it can be changed, else a sentence saying why not.
function secretChangeProblem() {
    let onDisk = null;
    try { onDisk = fs.readFileSync(secretFile(), 'utf8').trim(); } catch (err) { /* none yet */ }
    if (process.env.sessionSecret && onDisk !== process.env.sessionSecret) {
        return 'This install gets its session secret from the sessionSecret environment variable (for example in docker-compose.yml), which can\'t be changed from the browser. Remove that variable, restart the app, and try again.';
    }
    try {
        fs.mkdirSync(secretsDir(), { recursive: true });
        fs.accessSync(secretsDir(), fs.constants.W_OK);
    } catch (err) {
        return `The folder that holds the session secret (${secretsDir()}) isn't writable, so it can't be restored from here (${err.code || err.message}).`;
    }
    return null;
}

function applySecret(secret) {
    process.env.sessionSecret = secret;
    ownerKeys.clearDerived();
    require('../../middleware/session').setSecret(secret);
}

// Writes the new secret, keeping the file it replaces next to it. Returns a function that puts everything back.
function saveSecret(secret) {
    const file = secretFile();
    const previous = process.env.sessionSecret;
    let before = null;
    try { before = fs.readFileSync(file, 'utf8'); } catch (err) { /* none yet */ }
    if (before !== null) fs.copyFileSync(file, `${file}.replaced-${new Date().toISOString().replace(/[:.]/g, '-')}`);
    fs.writeFileSync(file, secret, { mode: 0o600 });
    applySecret(secret);
    return () => {
        if (before === null) fs.rmSync(file, { force: true });
        else fs.writeFileSync(file, before, { mode: 0o600 });
        applySecret(previous);
    };
}

// What the running process caches from the restored data.
async function refreshCaches() {
    const steps = [
        ['backup schedule', () => require('./backupScheduler').reloadAll()],
        ['default timezone', () => require('../settings/timezone').reload()],
        ['email link address', () => require('../settings/appUrl').reload()]
    ];
    for (const [what, run] of steps) {
        try { await run(); } catch (err) { logger.warn(`After a restore, reloading the ${what} failed: ${err.message}`); }
    }
}

// Restores a site backup file (a gzipped Buffer). With a recovery passphrase and a backup that carries an envelope,
// the session secret is taken out of the file first, unless this install already uses it.
// Returns what backupService.restoreFromBuffer does, plus:
//   needsPassphrase  the file can't be read with this install's secret but carries an envelope
//   secretRestored   the session secret was replaced, so every session (the caller's too) has ended
async function restoreSite(buffer, { passphrase = '', trigger = 'manual', triggeredBy = null, destination = null } = {}) {
    if (busy) return { status: 'error', error: 'A restore is already running. Wait for it to finish.' };
    busy = true;
    try {
        const opts = { trigger, triggeredBy, destination };
        const envelope = passphrase ? peekEnvelope(buffer) : null;

        let secret = null;
        if (envelope) {
            try {
                secret = unwrapSecret(envelope, passphrase);
            } catch (err) {
                return { status: 'error', error: err.message, wrongPassphrase: true };
            }
        }

        const swap = !!secret && fingerprint(secret) !== fingerprint(process.env.sessionSecret);
        if (swap) {
            const problem = secretChangeProblem();
            if (problem) return { status: 'error', error: problem };
        }

        const undo = swap ? saveSecret(secret) : null;
        let result;
        try {
            result = await backupService.restoreFromBuffer(SITE_CTX, buffer, opts);
        } catch (err) {
            if (undo) undo();
            throw err;
        }
        if (result.status !== 'success') {
            if (undo) undo();
            return result;
        }

        if (swap) logger.info('Session secret restored from the backup\'s recovery envelope.');
        await refreshCaches();
        return { ...result, secretRestored: swap };
    } finally {
        busy = false;
    }
}

module.exports = { restoreSite, isFreshInstall, secretChangeProblem };
