const path = require('path');
const fs = require('fs');
const bcrypt = require('bcrypt');
const usersDb = require('../services/database/users');
const loginThrottle = require('../middleware/loginThrottle');
const { revokeSessions } = require('../middleware/sessionGuard');
const { LIMITS, firstProblem, checkEmail, checkPassword, checkText } = require('../utils/validate');
const { DIFFERENT_SERVER, DIFFERENT_LDAP_SERVER, sameSmtpServer, sameLdapServer } = require('../utils/storedCredential');
const settingsDb = require('../services/database/settings');
const backupRunsDb = require('../services/database/backupRuns');
const backupService = require('../services/backup/backupService');
const recoveryRestore = require('../services/backup/recoveryRestore');
const { checkPassphrase } = require('../services/backup/recoveryEnvelope');
const backupScheduler = require('../services/backup/backupScheduler');
const { checkForUpdates, getUpdateStatus } = require('../services/updates/checkForUpdates');
const updateCheckScheduler = require('../services/updates/updateCheckScheduler');
const { resolveLdapConfig, testBind, ldapTlsState } = require('../config/ldapAuth');
const logExportSettingsStore = require('../services/settings/store');
const tlsCerts = require('../services/settings/tlsCerts');
const exportTransports = require('../services/logging/exportTransports');
const pushgatewayService = require('../services/metrics/pushgateway');
const userData = require('../services/database/userData');
const systemMailer = require('../services/mail/systemMailer');
const { checkMailHost } = require('../services/mail/safeTransport');
const { UnsafeUrlError } = require('../utils/safeUrl');
const passwordResetsDb = require('../services/database/passwordResets');
const { webFQDN, webPort } = require('../config/config');
const appUrl = require('../services/settings/appUrl');
const logger = require('../utils/logger');
const { isValidTimezone, listTimezones } = require('../utils/timezone');
const timezoneSettings = require('../services/settings/timezone');

// Lazily required (not at module load) to dodge a require cycle — server.js
// self-executes and starts listening as soon as it's required, and it's the
// one requiring routes/admin.js -> this controller in the first place.
const getServer = () => require('../server');

const LOGGING_DESTINATIONS = ['none', 'syslog', 'http'];
const SYSLOG_PROTOCOLS = ['udp4', 'tcp4', 'tls4'];
const BCRYPT_ROUNDS = 12;

function serializeUser(user) {
    return {
        id: user._id,
        email: user.email,
        displayName: user.displayName,
        isAdmin: user.isAdmin,
        authSource: user.authSource,
        lastLoginAt: user.lastLoginAt,
        createdAt: user.createdAt
    };
}

async function ldapIsEnabled() {
    const cfg = await resolveLdapConfig().catch(() => null);
    return !!(cfg && cfg.enabled);
}

async function listUsers(req, res) {
    const users = await usersDb.list();
    // canCreate tells the Users page whether to offer "Add user" (not while LDAP is the sign-in source).
    res.json({ users: users.map(serializeUser), canCreate: !(await ldapIsEnabled()) });
}

// Lets an admin add a local account directly (e.g. when sign-up is turned off). Not offered while LDAP
// sign-in is enabled — accounts are provisioned from the directory at first login instead.
async function createUser(req, res) {
    if (await ldapIsEnabled()) {
        return res.status(400).json({ error: 'LDAP sign-in is enabled — accounts are created automatically when people first sign in' });
    }
    const email = String((req.body || {}).email || '').toLowerCase().trim();
    const password = String((req.body || {}).password || '');
    const displayName = String((req.body || {}).displayName || '').trim() || email.split('@')[0];
    const isAdmin = !!(req.body || {}).isAdmin;

    if (!email || !password) return res.status(400).json({ error: 'Email and password are required' });
    const problem = firstProblem(
        checkEmail(email),
        checkPassword(password),
        checkText('Display name', displayName, { max: LIMITS.displayName })
    );
    if (problem) return res.status(400).json({ error: problem });

    if (await usersDb.findByEmail(email)) return res.status(409).json({ error: 'An account with that email already exists' });

    const user = await usersDb.create({
        email, displayName, isAdmin,
        passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS),
        notifyEmail: email
    });
    logger.info(`Account created for ${email}${isAdmin ? ' (admin)' : ''} by ${req.session.email}`);
    res.status(201).json(serializeUser(user));
}

// Only email/displayName — the two profile fields also user-editable by
// LDAP self-heal (see authController.js's loginLdap) — not password,
// authSource, or ldapUsername, which stay out of admin's reach here.
async function updateUser(req, res) {
    const email = String((req.body || {}).email || '').toLowerCase().trim();
    const displayName = String((req.body || {}).displayName || '').trim();
    if (!email) return res.status(400).json({ error: 'email is required' });
    if (!displayName) return res.status(400).json({ error: 'displayName is required' });
    const problem = firstProblem(checkEmail(email), checkText('Display name', displayName, { max: LIMITS.displayName }));
    if (problem) return res.status(400).json({ error: problem });

    const conflict = await usersDb.findByEmail(email);
    if (conflict && String(conflict._id) !== String(req.params.id)) {
        return res.status(409).json({ error: 'An account with that email already exists' });
    }

    const before = await usersDb.findById(req.params.id);
    if (!before) return res.status(404).json({ error: 'Not found' });
    const user = await usersDb.update(req.params.id, { email, displayName });
    if (!user) return res.status(404).json({ error: 'Not found' });

    if (before.email !== user.email) {
        // The usual reason to change a login email is that the old mailbox is lost or no longer theirs. A reset link already
        // mailed there (the forgot-password form is public, so anyone can have one sent just beforehand) would stay valid for up
        // to an hour and let whoever reads that mailbox set a new password. End it, and end the sessions that carry the old
        // address (shown by /api/auth/me and printed in the admin log lines) so the person signs in again under the new one.
        await passwordResetsDb.removeForUser(user._id);
        await revokeSessions(user._id, req);
        logger.info(`Email for account ${user._id} changed from ${before.email} to ${user.email} by ${req.session.email}; its password reset links and sessions were ended`);
    }
    // An admin editing their own account keeps their session, so keep what it shows in step.
    if (String(user._id) === String(req.session.userId)) {
        req.session.email = user.email;
        req.session.displayName = user.displayName;
    }
    res.json(serializeUser(user));
}

async function setAdmin(req, res) {
    const isAdmin = !!(req.body || {}).isAdmin;
    if (String(req.params.id) === String(req.session.userId) && !isAdmin) {
        return res.status(400).json({ error: "You can't remove your own admin access" });
    }
    const user = await usersDb.update(req.params.id, { isAdmin });
    if (!user) return res.status(404).json({ error: 'Not found' });
    // Their open sessions carry the old admin flag, so end them; they sign in again with the new access.
    await revokeSessions(user._id, req);
    res.json(serializeUser(user));
}

// Ends every open session for one account (a lost device, a suspected stolen cookie, an employee who left).
// The person can sign in again straight away. An admin doing this to themselves stays signed in here.
async function signOutUser(req, res) {
    const target = await usersDb.findById(req.params.id);
    if (!target) return res.status(404).json({ error: 'Not found' });
    await revokeSessions(target._id, req);
    logger.info(`All sessions ended for ${target.email} by ${req.session.email}`);
    res.json({ ok: true });
}

// Lets an admin set someone else's password directly — the only way to
// recover access for a local account whose password is lost, since
// forgetting it otherwise means never being able to sign in to change it
// yourself. Refused for an LDAP-sourced account: it has no local password
// to reset (see config/ldapAuth.js) — its credential lives in the
// directory, not here.
async function resetUserPassword(req, res) {
    const password = String((req.body || {}).password || '');
    const passwordProblem = checkPassword(password);
    if (passwordProblem) return res.status(400).json({ error: passwordProblem });

    const target = await usersDb.findById(req.params.id);
    if (!target) return res.status(404).json({ error: 'Not found' });
    if (target.authSource === 'ldap') {
        return res.status(400).json({ error: 'This is an LDAP account — its password is managed by your directory, not here' });
    }

    target.passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    target.passwordChangedAt = new Date();
    await target.save();
    loginThrottle.succeed('local', target.email); // lift any sign-in delay so they can use the new password
    await revokeSessions(target._id, req); // old-password sessions end (an admin resetting their own keeps this one)
    logger.info(`Password reset for ${target.email} by ${req.session.email}`);
    res.json(serializeUser(target));
}

async function removeUser(req, res) {
    if (String(req.params.id) === String(req.session.userId)) {
        return res.status(400).json({ error: "You can't delete your own account" });
    }
    // Removes their accounts, transactions, budgets, payees, rules, schedules,
    // bank connections and shares along with the login — see
    // services/database/userData.js.
    const user = await userData.deleteUserAndData(req.params.id);
    if (!user) return res.status(404).json({ error: 'Not found' });
    // Their personal backup files on disk are left alone — deleting the
    // account shouldn't silently destroy data an admin might still want.
    backupScheduler.stopUser(req.params.id);
    res.status(204).end();
}

// For someone who can't use the emailed link (no mail server is available, or
// the message never arrived): hands the admin a one-time link to pass on. The
// person then sets their own password, so the admin never learns it.
async function createResetLink(req, res) {
    const target = await usersDb.findById(req.params.id);
    if (!target) return res.status(404).json({ error: 'Not found' });
    if (target.authSource === 'ldap') {
        return res.status(400).json({ error: 'This is an LDAP account — its password is managed by your directory, not here' });
    }
    const token = await passwordResetsDb.issue(target._id, 'admin');
    logger.info(`Password reset link generated for ${target.email} by ${req.session.email}`);
    const baseUrl = appUrl.resolveBaseUrl(target.preferences && target.preferences.appBaseUrl);
    res.json({ url: `${baseUrl}/auth/reset-password?token=${token}`, expiresInMinutes: passwordResetsDb.TOKEN_TTL_MS / 60000 });
}


// ── Site mail server (Admin > Mail Server) — see services/mail/systemMailer.js ──
function parseMailInput(body) {
    const host = String((body || {}).host || '').trim();
    const from = String((body || {}).from || '').trim();
    const user = String((body || {}).user || '').trim();
    const pass = typeof (body || {}).pass === 'string' ? body.pass : '';
    const portRaw = (body || {}).port;
    const port = portRaw === '' || portRaw === undefined || portRaw === null ? 587 : Number(portRaw);
    const secure = (body || {}).secure === undefined || (body || {}).secure === null ? port === 465 : !!body.secure;
    const tooLongMail = firstProblem(checkText('host', host, { max: LIMITS.name }), checkText('from', from, { max: LIMITS.email }), checkText('user', user, { max: LIMITS.email }), checkText('pass', pass, { max: LIMITS.text }));
    if (tooLongMail) return { error: tooLongMail };
    if (!host) return { error: 'host is required' };
    if (!from) return { error: 'A From address is required' };
    if (!Number.isInteger(port) || port < 1 || port > 65535) return { error: 'port must be between 1 and 65535' };
    return { host, port, secure, user, from, pass };
}

// Refuses a mail server on a private or internal network (SSRF); see services/mail/safeTransport.js.
async function mailHostProblem(host) {
    try {
        await checkMailHost(host);
        return null;
    } catch (err) {
        if (err instanceof UnsafeUrlError) return err.message;
        throw err;
    }
}

// Never echoes the stored password back — only whether one exists. `managedBy`
// is 'env' when environment variables are in charge and the page is read-only.
async function serializeMail() {
    const cfg = await systemMailer.resolve();
    if (!cfg) return { configured: false, managedBy: null, host: null, port: 587, secure: false, user: null, from: null, hasPassword: false };
    return {
        configured: true,
        managedBy: cfg.source === 'env' ? 'env' : null,
        host: cfg.host, port: cfg.port, secure: !!cfg.secure, user: cfg.user || null, from: cfg.from,
        hasPassword: !!cfg.pass
    };
}

async function getMailSettings(req, res) {
    res.json(await serializeMail());
}

async function updateMailSettings(req, res) {
    const current = await systemMailer.resolve();
    if (current && current.source === 'env') return res.status(400).json({ error: 'The mail server is set by environment variables on this install and can\'t be changed here' });
    const parsed = parseMailInput(req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    // A blank password keeps the stored one, but only for the same server (utils/storedCredential.js).
    if (!parsed.pass) {
        const stored = await settingsDb.getMailSettings();
        if (stored && stored.pass && !sameSmtpServer(stored, parsed)) return res.status(400).json({ error: DIFFERENT_SERVER });
    }
    const unsafe = await mailHostProblem(parsed.host);
    if (unsafe) return res.status(400).json({ error: unsafe });
    await settingsDb.setMailSettings(parsed);
    res.json(await serializeMail());
}

async function clearMailSettings(req, res) {
    const current = await systemMailer.resolve();
    if (current && current.source === 'env') return res.status(400).json({ error: 'The mail server is set by environment variables on this install and can\'t be changed here' });
    await settingsDb.clearMailSettings();
    res.json(await serializeMail());
}

// Sends a real message to the admin's own address using either the not-yet-saved
// form values or, with an empty body, what's currently active.
async function testMailSettings(req, res) {
    const admin = await usersDb.findById(req.session.userId);
    if (!admin) return res.status(404).json({ error: 'Not found' });
    const hasBody = req.body && Object.keys(req.body).length > 0;
    let cfg;
    if (hasBody) {
        const parsed = parseMailInput(req.body);
        if (parsed.error) return res.status(400).json({ error: parsed.error });
        // The active password (saved, or from SMTP_PASS) goes only to the server it belongs to, and the
        // check runs before anything touches the network.
        if (!parsed.pass) {
            const existing = await systemMailer.resolve();
            if (existing && existing.pass) {
                if (!sameSmtpServer(existing, parsed)) return res.status(400).json({ error: DIFFERENT_SERVER });
                parsed.pass = existing.pass;
            }
        }
        const unsafe = await mailHostProblem(parsed.host);
        if (unsafe) return res.status(400).json({ error: unsafe });
        cfg = parsed;
    } else {
        cfg = await systemMailer.resolve();
        if (!cfg) return res.status(400).json({ error: 'No mail server is configured' });
    }
    const result = await systemMailer.sendTest(cfg, admin.email);
    res.json(result.ok ? { ok: true, message: `Test message sent to ${admin.email}.` } : result);
}

// ── LDAP settings (Admin > LDAP) — see models/settings.js/config/ldapAuth.js ──
function parseLdapInput(body) {
    const enabled = !!(body || {}).enabled;
    const url = String((body || {}).url || '').trim();
    const bindDN = String((body || {}).bindDN || '').trim();
    const bindPassword = typeof (body || {}).bindPassword === 'string' ? (body || {}).bindPassword : '';
    const searchBase = String((body || {}).searchBase || '').trim();
    const searchFilter = String((body || {}).searchFilter || '').trim();
    const tooLongLdap = firstProblem(checkText('url', url, { max: LIMITS.text }), checkText('bindDN', bindDN, { max: LIMITS.text }), checkText('bindPassword', bindPassword, { max: LIMITS.text }), checkText('searchBase', searchBase, { max: LIMITS.text }), checkText('searchFilter', searchFilter, { max: LIMITS.text }));
    if (tooLongLdap) return { error: tooLongLdap };

    if (enabled) {
        if (!url) return { error: 'url is required' };
        if (!bindDN) return { error: 'bindDN is required' };
        if (!searchBase) return { error: 'searchBase is required' };
        if (!searchFilter) return { error: 'searchFilter is required' };
        if (!searchFilter.includes('{{username}}')) return { error: 'searchFilter must contain the {{username}} placeholder' };
    }

    // Anything but an explicit false keeps the certificate check on.
    const verifyCertificate = (body || {}).verifyCertificate !== false;

    return { enabled, url, bindDN, bindPassword, searchBase, searchFilter, verifyCertificate };
}

// Never echoes the stored bind password back — only whether one exists.
function serializeLdap(cfg) {
    const tls = ldapTlsState(cfg);
    if (!cfg) return { configured: false, enabled: false, url: null, bindDN: null, searchBase: null, searchFilter: null, hasBindPassword: false, verifyCertificate: tls.verify, verifyLockedByEnv: tls.lockedByEnv };
    return {
        configured: true,
        enabled: cfg.enabled,
        url: cfg.url,
        bindDN: cfg.bindDN,
        searchBase: cfg.searchBase,
        searchFilter: cfg.searchFilter,
        hasBindPassword: !!cfg.bindPassword,
        // What is actually in force (the environment variable can override the saved choice), and whether it did.
        verifyCertificate: tls.verify,
        verifyLockedByEnv: tls.lockedByEnv
    };
}

async function getLdapSettings(req, res) {
    const cfg = await resolveLdapConfig();
    res.json(serializeLdap(cfg));
}

async function updateLdapSettings(req, res) {
    const parsed = parseLdapInput(req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });

    // A bind password is required the first time enabling LDAP (nothing to
    // fall back to); afterwards an admin can omit it to keep the one
    // already stored, same as the SMTP settings pattern this mirrors.
    const existing = await settingsDb.getLdapSettings();
    // When LDAP_TLS_INSECURE decides the certificate check, the checkbox just mirrors it: keep the saved choice instead of
    // storing the variable's value as if an admin had picked it.
    if (ldapTlsState(existing).lockedByEnv) parsed.verifyCertificate = !existing || existing.verifyCertificate !== false;
    if (parsed.enabled && !parsed.bindPassword && !(existing && existing.bindPassword)) {
        return res.status(400).json({ error: 'bindPassword is required' });
    }
    // The stored bind password is kept only for the same server and bind DN (utils/storedCredential.js). Clearing the
    // address is allowed: settingsDb.setLdapSettings drops the password then, so nothing is left to carry over.
    if (parsed.url && !parsed.bindPassword && existing && existing.bindPassword && !sameLdapServer(existing, parsed)) {
        return res.status(400).json({ error: DIFFERENT_LDAP_SERVER });
    }

    await settingsDb.setLdapSettings(parsed, req.session.userId);
    const cfg = await resolveLdapConfig();
    res.json(serializeLdap(cfg));
}

async function resetLdapSettings(req, res) {
    await settingsDb.clearLdapSettings();
    const cfg = await resolveLdapConfig();
    res.json(serializeLdap(cfg));
}

// Tests either the not-yet-saved values in the request body, or (if the
// body is empty) whatever config is currently active — checks the service
// account bind and the search base (host reachable, credentials valid, base
// exists), not a specific user's login.
async function testLdapSettings(req, res) {
    const hasBody = req.body && Object.keys(req.body).length > 0;
    let cfg;

    if (hasBody) {
        const parsed = parseLdapInput(req.body);
        if (parsed.error) return res.status(400).json({ error: parsed.error });
        if (!parsed.bindPassword) {
            const existing = await settingsDb.getLdapSettings();
            if (!existing || !existing.bindPassword) return res.status(400).json({ error: 'bindPassword is required' });
            if (!sameLdapServer(existing, parsed)) return res.status(400).json({ error: DIFFERENT_LDAP_SERVER });
            parsed.bindPassword = existing.bindPassword;
        }
        cfg = parsed;
    } else {
        cfg = await resolveLdapConfig();
        if (!cfg) return res.status(400).json({ error: 'LDAP is not configured' });
    }

    const result = await testBind(cfg);
    res.json(result);
}

// ── Backups (Admin > Backups, site-wide) — see services/backup/backupService.js ──
// My Account > Backups is the personal-scope equivalent of everything below
// — see controllers/accountController.js, which mirrors this against
// ctx: { scope: 'user', userId: req.session.userId } instead.
const SITE_CTX = { scope: 'site' };

async function getBackupSettings(req, res) {
    const settings = await settingsDb.getBackupSettings();
    res.json({ ...settings, defaultDestination: backupService.DEFAULT_DIR, recovery: await backupService.recoveryStatus() });
}

// The recovery passphrase that lets a brand-new machine get the session secret back from a site backup (see
// services/backup/recoveryEnvelope.js). The passphrase itself is never stored.
async function setRecoveryPassphrase(req, res) {
    const { passphrase, confirm } = req.body || {};
    if (typeof passphrase !== 'string') return res.status(400).json({ error: 'passphrase is required' });
    if (passphrase !== confirm) return res.status(400).json({ error: 'The two passphrases don\'t match' });
    const problem = checkPassphrase(passphrase);
    if (problem) return res.status(400).json({ error: problem });
    // Anything that fails past this point is a real error, not a bad request, so it is left to the error handler.
    const status = await backupService.setRecoveryPassphrase(passphrase, req.session.userId);
    logger.info(`Backup recovery passphrase set by ${req.session.email}`);
    res.json(status);
}

async function updateBackupSettings(req, res) {
    const parsed = backupService.parseBackupSettingsInput(req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });

    const settings = await settingsDb.setBackupSettings(parsed, req.session.userId);
    await backupScheduler.reloadSite();
    res.json({ ...settings, defaultDestination: backupService.DEFAULT_DIR });
}

// Probes that the backups folder is present and writable (a missing or
// read-only mount is the usual cause of a failed backup).
async function checkBackupDestination(req, res) {
    res.json(await backupService.checkDestination());
}

async function runBackupNow(req, res) {
    const result = await backupService.runBackup(SITE_CTX, { trigger: 'manual', triggeredBy: req.session.userId });
    if (result.status === 'error') return res.status(422).json({ error: result.error });
    res.json(result);
}

async function listBackupRuns(req, res) {
    const runs = await backupRunsDb.listSite();
    res.json({ runs });
}

async function listBackupFiles(req, res) {
    const result = await backupService.listBackupFiles(SITE_CTX);
    res.json(result);
}

async function downloadBackupFile(req, res) {
    const { name } = req.params;
    if (!backupService.patternForScope(SITE_CTX).test(name)) return res.status(400).json({ error: 'Invalid backup filename' });

    const destination = await backupService.resolveDestination(SITE_CTX);
    const filePath = path.join(destination, name);
    fs.access(filePath, fs.constants.R_OK, (err) => {
        if (err) return res.status(404).json({ error: 'Backup file not found' });
        res.download(filePath, name);
    });
}

async function deleteBackupFile(req, res) {
    const { name } = req.params;
    try {
        await backupService.deleteBackupFile(SITE_CTX, name);
        res.status(204).end();
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
}

// Restoring is destructive (wipes and replaces every backed-up collection —
// see backupService.restoreDump) — the confirmation lives client-side
// (public/js/backupPanel.js), same convention as every other dangerous
// action in this app (e.g. deleting a user).
// With a recovery passphrase the backup's own session secret is taken out of the file first (see
// services/backup/recoveryRestore.js); `secretRestored` tells the page that everyone, this admin too, has to sign in again.
function sendRestore(res, result) {
    if (result.status === 'error') {
        return res.status(422).json({ error: result.error, needsPassphrase: !!result.needsPassphrase, wrongPassphrase: !!result.wrongPassphrase });
    }
    res.json({ restoredCollections: result.restoredCollections, secretRestored: !!result.secretRestored });
}

async function restoreFromUpload(req, res) {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const passphrase = String((req.body || {}).passphrase || '');
    sendRestore(res, await recoveryRestore.restoreSite(req.file.buffer, { passphrase, trigger: 'manual', triggeredBy: req.session.userId }));
}

async function restoreFromFile(req, res) {
    const { name } = req.params;
    const passphrase = String((req.body || {}).passphrase || '');
    let read;
    try {
        read = await backupService.readBackupFile(SITE_CTX, name);
    } catch (err) {
        return res.status(400).json({ error: err.message });
    }
    sendRestore(res, await recoveryRestore.restoreSite(read.buffer, { passphrase, trigger: 'manual', triggeredBy: req.session.userId, destination: read.destination }));
}

// ── Updates (Admin > Updates) — see services/updates/checkForUpdates.js.
// Purely informational: checks the ghcr.io registry for a newer
// version-tagged image, never touches the running deployment. Actually
// updating is a manual `docker compose pull && docker compose up -d` on the
// host — see the admin view for the exact instructions.
function serializeUpdateStatus(status) {
    return {
        installedVersion: status.installedVersion,
        checking: status.checking,
        checkedAt: status.checkedAt,
        ok: status.ok,
        latestVersion: status.latestVersion,
        latestUrl: status.latestUrl,
        publishedAt: status.publishedAt,
        updateAvailable: status.updateAvailable,
        error: status.error
    };
}

async function getUpdatesStatus(req, res) {
    res.json(serializeUpdateStatus(getUpdateStatus()));
}

async function runUpdateCheck(req, res) {
    const status = await checkForUpdates();
    logger.info(`Manual update check run by ${req.session.email}`);
    res.json(serializeUpdateStatus(status));
}

async function getUpdateCheckSettings(req, res) {
    res.json(await settingsDb.getUpdateCheckSettings());
}

async function updateUpdateCheckSettings(req, res) {
    const intervalHours = parseInt((req.body || {}).intervalHours, 10);
    if (!Number.isInteger(intervalHours) || intervalHours < 1 || intervalHours > 168) {
        return res.status(400).json({ error: 'intervalHours must be a whole number between 1 and 168' });
    }
    const settings = await settingsDb.setUpdateCheckSettings({ intervalHours });
    await updateCheckScheduler.reload();
    logger.info(`Update check interval set to ${intervalHours}h by ${req.session.email}`);
    res.json(settings);
}

// Address links in emails point at (Admin > Settings). A person can still
// override it under My Account > Email notifications; see
// services/settings/appUrl.js.
function getAppUrlSettings(req, res) {
    res.json({
        appBaseUrl: appUrl.getAdminUrl(),
        envAppBaseUrl: appUrl.getEnvUrl(),
        effective: appUrl.getDefaultUrl()
    });
}

async function updateAppUrlSettings(req, res) {
    const cleaned = appUrl.normalize((req.body || {}).appBaseUrl);
    if (cleaned === null) return res.status(400).json({ error: 'Must be a full web address like https://budget.example.com' });
    await settingsDb.setAppBaseUrlSetting(cleaned || null);
    await appUrl.reload();
    logger.info(`Email link address set to ${cleaned || '(environment default)'} by ${req.session.email}`);
    getAppUrlSettings(req, res);
}

// Instance-default timezone (Admin > Settings). Users can still override it
// under My Account > General; see services/settings/timezone.js.
function getTimezoneSettings(req, res) {
    res.json({
        timezone: timezoneSettings.getAdminTimezone(),
        envTimezone: timezoneSettings.getEnvTimezone(),
        effective: timezoneSettings.getDefaultTimezone(),
        timezones: listTimezones()
    });
}

async function updateTimezoneSettings(req, res) {
    const timezone = String((req.body || {}).timezone || '').trim();
    if (timezone && !isValidTimezone(timezone)) return res.status(400).json({ error: 'Unknown timezone' });
    await settingsDb.setTimezoneSetting(timezone || null);
    await timezoneSettings.reload();
    logger.info(`Default timezone set to ${timezone || '(environment default)'} by ${req.session.email}`);
    getTimezoneSettings(req, res);
}

// ── Log export & metrics (Admin > Log Export & Metrics) — see
// services/settings/store.js/services/logging/exportTransports.js/
// services/metrics/pushgateway.js. Unlike LDAP/backup settings above,
// this one small JSON-file-backed store is dedicated to just these two
// features (see services/settings/store.js for why), not settingsDb/Mongo.
function getLoggingSettings(req, res) {
    res.json(logExportSettingsStore.get().logging);
}

function updateLoggingSettings(req, res) {
    const destination = (req.body || {}).destination;
    if (!LOGGING_DESTINATIONS.includes(destination)) {
        return res.status(400).json({ error: 'Invalid logging destination' });
    }

    const patch = { logging: { destination } };
    if (destination === 'syslog') {
        const protocol = (req.body || {}).syslogProtocol;
        if (!SYSLOG_PROTOCOLS.includes(protocol)) {
            return res.status(400).json({ error: 'Invalid syslog protocol' });
        }
        patch.logging.syslog = {
            host: String((req.body || {}).syslogHost || '').trim() || null,
            port: parseInt((req.body || {}).syslogPort, 10) || 514,
            protocol
        };
    } else if (destination === 'http') {
        patch.logging.http = {
            url: String((req.body || {}).httpUrl || '').trim() || null,
            authHeader: String((req.body || {}).httpAuthHeader || '').trim() || null
        };
    }

    const next = logExportSettingsStore.save(patch);
    exportTransports.configure(next);
    res.json(next.logging);
}

function getMetricsSettings(req, res) {
    res.json(logExportSettingsStore.get().metrics);
}

function updateMetricsSettings(req, res) {
    const enabled = !!(req.body || {}).enabled;
    const token = String((req.body || {}).token || '').trim() || null;
    const next = logExportSettingsStore.save({ metrics: { enabled, token } });
    res.json(next.metrics);
}

function updatePushgatewaySettings(req, res) {
    const enabled = !!(req.body || {}).enabled;
    const url = String((req.body || {}).url || '').trim() || null;
    const intervalSeconds = parseInt((req.body || {}).intervalSeconds, 10) || 60;
    const next = logExportSettingsStore.save({ metrics: { pushgateway: { enabled, url, intervalSeconds } } });
    pushgatewayService.start(next);
    res.json(next.metrics);
}

// ── TLS (Admin > Settings) — self-terminated HTTPS, entirely optional. See
// services/settings/tlsCerts.js for the cert/key storage and server.js's
// startServer/restartServer for how a toggle here takes effect without a
// container restart.
const switchProtocolPage = ({ enabled, newUrl }) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="refresh" content="4;url=${newUrl}">
<title>Switching protocol — Balanced Waypoints</title></head>
<body style="font-family:sans-serif;max-width:32rem;margin:4rem auto;line-height:1.5;">
<h1>TLS ${enabled ? 'enabled' : 'disabled'}</h1>
<p>This server is restarting on <code>${newUrl}</code>. Your browser can't be redirected across schemes on this same connection, so you'll be sent there automatically in a few seconds.</p>
<p><a href="${newUrl}">Continue now</a></p>
</body></html>`;

function finishProtocolSwitch(req, res, enabled) {
    const newUrl = `${enabled ? 'https' : 'http'}://${webFQDN}:${webPort}/admin/settings`;
    res.send(switchProtocolPage({ enabled, newUrl }));
    res.on('finish', () => {
        getServer().restartServer().catch((err) => logger.error('Failed to restart server after TLS change: ' + err.message));
    });
}

function enableTls(req, res) {
    try {
        const files = req.files || {};
        const certFile = files.cert && files.cert[0];
        const keyFile = files.key && files.key[0];
        if (!certFile || !keyFile) {
            return res.redirect('/admin/settings?error=' + encodeURIComponent('Both a certificate and a private key file are required.'));
        }

        tlsCerts.validate(certFile.buffer, keyFile.buffer);
        tlsCerts.save(certFile.buffer, keyFile.buffer);
        logExportSettingsStore.save({ tls: { enabled: true } });
        logger.info(`TLS enabled by ${req.session.email}`);
        finishProtocolSwitch(req, res, true);
    } catch (err) {
        logger.error('admin/enableTls error: ' + err.message);
        res.redirect('/admin/settings?error=' + encodeURIComponent(err.message));
    }
}

function disableTls(req, res) {
    try {
        logExportSettingsStore.save({ tls: { enabled: false } });
        logger.info(`TLS disabled by ${req.session.email}`);
        finishProtocolSwitch(req, res, false);
    } catch (err) {
        logger.error('admin/disableTls error: ' + err.message);
        res.redirect('/admin/settings?error=' + encodeURIComponent('Failed to disable TLS.'));
    }
}

module.exports = {
    listUsers, createUser, updateUser, setAdmin, signOutUser, removeUser, resetUserPassword, createResetLink,
    getLdapSettings, updateLdapSettings, resetLdapSettings, testLdapSettings,
    getMailSettings, updateMailSettings, clearMailSettings, testMailSettings, setRecoveryPassphrase,
    getBackupSettings, updateBackupSettings, checkBackupDestination,
    runBackupNow, listBackupRuns, listBackupFiles, downloadBackupFile, deleteBackupFile,
    restoreFromUpload, restoreFromFile,
    getLoggingSettings, updateLoggingSettings,
    getMetricsSettings, updateMetricsSettings, updatePushgatewaySettings,
    enableTls, disableTls,
    getUpdatesStatus, runUpdateCheck, getUpdateCheckSettings, updateUpdateCheckSettings,
    getTimezoneSettings, updateTimezoneSettings,
    getAppUrlSettings, updateAppUrlSettings
};
