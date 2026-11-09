// Per-user outgoing mail — deliberately not a shared/admin-configured
// server (contrast fondwaypoints' config/mailer.js, a household-wide
// singleton): each person hooks up their own SMTP (their own Gmail app
// password, etc.) from the My Account page, and reminders go out through
// whichever account the recipient actually wants them sent from.
const nodemailer = require('nodemailer');
const logger = require('../../utils/logger');
const { decrypt } = require('../../utils/secretCrypto');
const systemMailer = require('./systemMailer');
const { pinTransportOptions, requireTls, SEND_TIMEOUTS } = require('./safeTransport');

function buildTransporterOptions({ host, port, secure, user, pass }) {
    const effectivePort = Number(port) || 587;
    const implicitTls = secure === null || secure === undefined ? effectivePort === 465 : !!secure;
    return {
        host,
        port: effectivePort,
        secure: implicitTls,
        requireTLS: requireTls({ port: effectivePort, secure: implicitTls }),
        ...SEND_TIMEOUTS,
        auth: { user, pass }
    };
}

// null if this user hasn't configured their own SMTP yet.
function resolveUserSmtp(user) {
    const smtp = user.smtp || {};
    if (!smtp.host || !smtp.user) return null;
    const pass = decrypt({ iv: smtp.passIv, ciphertext: smtp.passCiphertext }, user._id);
    if (!pass) return null;
    return { host: smtp.host, port: smtp.port, secure: smtp.secure, user: smtp.user, from: smtp.from, pass };
}

// Sends through this user's own configured server, to their own notifyEmail
// (falling back to their login email if that's unset). No-ops (logging why)
// if either is missing — callers (the notification jobs) just skip a user
// silently rather than treating this as an error.
// `to` overrides that recipient for messages that must go to the login address
// itself (password reset), not the notification address.
async function sendMailAsUser(user, message) {
    return (await sendMailAsUserDetailed(user, message)).ok;
}

// Same as sendMailAsUser, but says why it didn't send: { ok, to, reason }. `transient: true` marks a failure of a send
// that was actually attempted (the server rejected it, timed out, was down), which is worth trying again; its absence
// means nothing was attempted because there is no address or server to use, which only a settings change fixes.
// Used where the person is waiting on the answer (the "send test" buttons).
// allowSystem: when this person has no server of their own, fall back to the
// instance's (Admin > Mail Server / SMTP_* env) instead of skipping. Only for
// notifications — not for mail that should come from the person (invoices).
async function sendMailAsUserDetailed(user, { subject, html, to: toOverride, allowSystem = false }) {
    const cfg = resolveUserSmtp(user);
    const to = toOverride || user.notifyEmail || user.email;
    if (!to) {
        logger.info(`Email skipped for ${user.email} (no notify address set): subject="${subject}"`);
        return { ok: false, to, reason: 'No notification address is set. Enter one above and save.' };
    }
    if (!cfg) {
        if (allowSystem && await systemMailer.isConfigured()) {
            const sent = await systemMailer.sendSystemMailDetailed({ to, subject, html });
            if (sent.ok) return { ok: true, to, via: 'site' };
            return { ok: false, to, transient: true, reason: `The site's mail server rejected the message: ${sent.reason}` };
        }
        logger.info(`Email skipped for ${user.email} (no SMTP configured): subject="${subject}"`);
        return { ok: false, to, reason: 'No mail server is available. Add your own on the Mail server page, or ask an admin to set up the site mail server (Admin → Mail Server).' };
    }

    let transporter;
    try {
        transporter = nodemailer.createTransport(await pinTransportOptions(buildTransporterOptions(cfg)));
    } catch (err) {
        logger.error(`Failed to send email to ${to}: ${err.message}`);
        return { ok: false, to, reason: `Your mail server address isn't allowed: ${err.message}` };
    }
    try {
        await transporter.sendMail({ from: cfg.from || cfg.user, to, subject, html });
        return { ok: true, to, via: 'own' };
    } catch (err) {
        logger.error(`Failed to send email to ${to}: ${err.message}`);
        return { ok: false, to, transient: true, reason: `Your mail server rejected the message: ${err.message}` };
    } finally {
        transporter.close();
    }
}

// Used by the My Account "Test connection" button.
async function testUserSmtp(cfg) {
    let transporter;
    try {
        transporter = nodemailer.createTransport({
            ...(await pinTransportOptions(buildTransporterOptions(cfg))),
            connectionTimeout: 5000,
            greetingTimeout: 5000
        });
    } catch (err) {
        return { ok: false, message: err.message };
    }
    try {
        await transporter.verify();
        return { ok: true };
    } catch (err) {
        return { ok: false, message: err.message };
    } finally {
        transporter.close();
    }
}

module.exports = { resolveUserSmtp, sendMailAsUser, sendMailAsUserDetailed, testUserSmtp, buildTransporterOptions };
