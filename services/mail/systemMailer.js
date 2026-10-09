// The instance's own outgoing mail server — optional, and separate from the
// per-user servers in userMailer.js. It exists for messages that don't belong
// to one person's mail account (today: password-reset links). Off unless
// SMTP_HOST and MAIL_FROM are set; reminders and summaries never use it, they
// keep going out through each person's own server.
const nodemailer = require('nodemailer');
const logger = require('../../utils/logger');

function resolve() {
    const host = (process.env.SMTP_HOST || '').trim();
    const from = (process.env.MAIL_FROM || '').trim();
    if (!host || !from) return null;
    const port = parseInt(process.env.SMTP_PORT, 10) || 587;
    const user = (process.env.SMTP_USER || '').trim();
    const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465;
    return {
        options: { host, port, secure, auth: user ? { user, pass: process.env.SMTP_PASS || '' } : undefined },
        from
    };
}

const isConfigured = () => !!resolve();

async function sendSystemMail({ to, subject, html }) {
    const cfg = resolve();
    if (!cfg) return false;
    const transporter = nodemailer.createTransport(cfg.options);
    try {
        await transporter.sendMail({ from: cfg.from, to, subject, html });
        return true;
    } catch (err) {
        logger.error(`System mail to ${to} failed: ${err.message}`);
        return false;
    } finally {
        transporter.close();
    }
}

module.exports = { isConfigured, sendSystemMail };
