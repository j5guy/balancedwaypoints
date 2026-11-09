// The instance's own outgoing mail server — optional, and separate from the
// per-user servers in userMailer.js. It exists for messages that don't belong
// to one person's mail account (password-reset links), and as the fallback for
// notifications (reminders, weekly summary, backup alerts) when the recipient
// hasn't set up their own server — see userMailer.js's allowSystem option.
// A person's own server always wins; invoices never use this one.
//
// Where the settings come from, first that applies:
//  1. Environment (SMTP_HOST + MAIL_FROM, plus SMTP_PORT/SMTP_USER/SMTP_PASS/
//     SMTP_SECURE): for hosted or compose-managed installs. When these are set
//     the Admin > Mail Server page shows them read-only.
//  2. Admin > Mail Server (stored in the database, password encrypted).
// Neither set: no system mail, and password reset falls back to the person's own
// mail server or an admin-generated link.
const nodemailer = require('nodemailer');
const settingsDb = require('../database/settings');
const logger = require('../../utils/logger');
const { pinTransportOptions, requireTls, SEND_TIMEOUTS } = require('./safeTransport');

function fromEnv() {
    const host = (process.env.SMTP_HOST || '').trim();
    const from = (process.env.MAIL_FROM || '').trim();
    if (!host || !from) return null;
    const port = parseInt(process.env.SMTP_PORT, 10) || 587;
    return {
        host, port, from,
        secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
        user: (process.env.SMTP_USER || '').trim(),
        pass: process.env.SMTP_PASS || ''
    };
}

// { source: 'env' | 'database', host, port, secure, user, pass, from } or null.
async function resolve() {
    const env = fromEnv();
    if (env) return { source: 'env', ...env };
    const db = await settingsDb.getMailSettings();
    if (db && db.host && db.from) return { source: 'database', ...db };
    return null;
}

// A server saved from Admin > Mail Server (or typed into its Test form, which has no `source`) must use STARTTLS
// when it isn't implicit TLS; a server from SMTP_HOST is the operator's own and keeps nodemailer's default.
const transportOptions = (cfg) => ({
    host: cfg.host,
    port: cfg.port,
    secure: !!cfg.secure,
    ...SEND_TIMEOUTS,
    ...(cfg.source === 'env' || !cfg.user ? {} : { requireTLS: requireTls({ port: cfg.port, secure: !!cfg.secure }) }),
    auth: cfg.user ? { user: cfg.user, pass: cfg.pass || '' } : undefined
});

// A host from SMTP_HOST is the operator's own choice and may be a private mail relay; a host saved from
// Admin > Mail Server (or typed into its Test form, which has no `source`) is checked like a user's.
async function safeOptions(cfg, options) {
    return cfg.source === 'env' ? options : pinTransportOptions(options);
}

async function isConfigured() {
    return !!(await resolve());
}

async function sendSystemMail(message) {
    return (await sendSystemMailDetailed(message)).ok;
}

// Same, but says why it failed: { ok, reason }. reason is null when no system
// mail server is configured at all.
async function sendSystemMailDetailed({ to, subject, html }) {
    const cfg = await resolve();
    if (!cfg) return { ok: false, reason: null };
    let transporter;
    try {
        transporter = nodemailer.createTransport(await safeOptions(cfg, transportOptions(cfg)));
    } catch (err) {
        logger.error(`System mail to ${to} failed: ${err.message}`);
        return { ok: false, reason: err.message };
    }
    try {
        await transporter.sendMail({ from: cfg.from, to, subject, html });
        return { ok: true };
    } catch (err) {
        logger.error(`System mail to ${to} failed: ${err.message}`);
        return { ok: false, reason: err.message };
    } finally {
        transporter.close();
    }
}

// For the admin page's Test button: checks the login works, then sends a real
// message so a wrong From address or a blocked relay shows up too.
async function sendTest(cfg, to) {
    let transporter;
    try {
        transporter = nodemailer.createTransport({ ...(await safeOptions(cfg, transportOptions(cfg))), connectionTimeout: 8000, greetingTimeout: 8000 });
    } catch (err) {
        return { ok: false, message: err.message };
    }
    try {
        await transporter.verify();
        await transporter.sendMail({
            from: cfg.from,
            to,
            subject: 'Balanced Waypoints: mail server test',
            html: '<p>This is a test message from Balanced Waypoints. Your mail server settings work.</p>'
        });
        return { ok: true };
    } catch (err) {
        return { ok: false, message: err.message };
    } finally {
        transporter.close();
    }
}

module.exports = { resolve, isConfigured, sendSystemMail, sendSystemMailDetailed, sendTest };
