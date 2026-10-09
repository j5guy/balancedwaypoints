const licenseDb = require('../database/license');
const client = require('./client');
const { isOfflineToken, verifyOfflineLicense } = require('./offline');
const { appName } = require('../../config/licensing');
const logger = require('../../utils/logger');

// Whether a cached license doc currently grants access. Deliberately does
// NOT factor in lastValidationReachable/lastValidatedAt: if the licensing
// service is unreachable, this simply keeps returning whatever the last
// successful check-in said (see revalidate() below, which only overwrites
// status on a check-in that actually completed) — a self-hosted install
// isn't punished for a transient network blip or the licensing service
// being briefly down. A trial's expiresAt is still enforced purely from the
// local cache, so a trial can't be extended by cutting off network access.
function isLicenseActive(doc, now = Date.now()) {
    if (!doc || !doc.key || doc.status !== 'active') return false;
    if (doc.type === 'trial' && doc.expiresAt && new Date(doc.expiresAt).getTime() < now) return false;
    return true;
}

// Runs at startup and on a daily schedule (see scheduler.js). Re-validates
// whatever key this install already has. Does NOT auto-request a trial —
// a trial requires an email (see startTrial below, and
// ../../licensing/routes/api.js's /trial, which rejects a request without
// one), collected from a real person on the /license screen. An install
// with no key yet just stays gated at /license until someone submits an
// email there.
async function revalidate() {
    // Creates the singleton doc (and its instanceId) on first-ever call —
    // getCachedLicense below is only safe to dereference after this.
    const instanceId = await licenseDb.getOrCreateInstanceId();
    const cached = await licenseDb.getCachedLicense();

    // An offline license was already verified (and its expiry, if any, is
    // re-checked on every request by isLicenseActive) at activation time —
    // there is nothing to check in with, ever, by design.
    if (cached.key && isOfflineToken(cached.key)) return;

    if (!cached.key) return;

    try {
        const result = await client.validateKey(cached.key, instanceId);
        if (result && result.key) {
            await licenseDb.saveValidatedLicense(result);
        } else {
            // Licensing service responded but doesn't recognize this key for
            // this app (404/403) — an explicit answer, not a network
            // failure, so it's safe to mark it no longer active.
            await licenseDb.saveValidatedLicense({
                key: cached.key, type: cached.type, status: 'revoked',
                email: cached.email, expiresAt: cached.expiresAt, addons: []
            });
        }
    } catch (err) {
        logger.error('License validation unreachable: ' + err.message + (err.cause ? ` (${err.cause})` : ''));
        await licenseDb.markUnreachable();
    }
}

// Called from routes/api/license.js when the user submits a key on the
// /license screen — unlike revalidate(), errors here should surface to the
// user rather than fail silently into "unreachable".
async function activate(key) {
    if (isOfflineToken(key)) {
        const payload = verifyOfflineLicense(key, appName);
        const result = {
            key,
            type: payload.type,
            status: 'active',
            email: payload.email,
            expiresAt: payload.expiresAt ? new Date(payload.expiresAt) : null,
            addons: Array.isArray(payload.addons) ? payload.addons : []
        };
        await licenseDb.saveValidatedLicense(result);
        return result;
    }

    const instanceId = await licenseDb.getOrCreateInstanceId();
    const result = await client.validateKey(key, instanceId);
    if (!result || !result.key || !result.valid) {
        throw new Error((result && result.error) || 'That license key is not valid.');
    }
    await licenseDb.saveValidatedLicense(result);
    return result;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Called from routes/api/license.js when someone submits an email on the
// /license screen to start a trial — the only way a trial gets issued. The
// licensing service never hands a key back here; it only emails one to the
// address given, so there is nothing to cache yet. The user proves that
// address is real (and this install gets licensed) by pasting the emailed
// key into the activate form, same as a purchased key. Re-submitting an
// email that's already had a trial is rejected server-side with no
// self-service resend — see ../../licensing/routes/api.js's /trial.
async function startTrial(email) {
    const trimmed = String(email || '').trim();
    if (!trimmed || !EMAIL_RE.test(trimmed)) {
        throw new Error('Enter a valid email address.');
    }
    const instanceId = await licenseDb.getOrCreateInstanceId();
    const result = await client.requestTrial(instanceId, trimmed);
    if (!result || !result.ok) {
        throw new Error((result && result.error) || "Couldn't start a trial right now — try again shortly.");
    }
}

module.exports = { isLicenseActive, revalidate, activate, startTrial };
