const usersDb = require('../database/users');
const userMailer = require('../mail/userMailer');
const weeklyReportEmail = require('../mail/weeklyReportEmail');
const logger = require('../../utils/logger');
const timezoneSettings = require('../settings/timezone');
const appUrl = require('../settings/appUrl');

// A pass that is still running when the next one is due would send the same people the report twice, so the later one
// is skipped (the same guard the auto-enter job has).
let running = false;

async function runWeeklyReportEmails() {
    if (running) return;
    running = true;
    try {
        await runOnce();
    } finally {
        running = false;
    }
}

async function runOnce() {
    const users = await usersDb.list();
    const recipients = users.filter((u) => u.preferences && u.preferences.weeklyReportEmail);
    if (recipients.length === 0) return;

    // Each recipient's report is now their own — accounts/spending are
    // per-user (models/account.js's owner field), so a global "the
    // household's report" no longer means anything.
    let sentCount = 0;
    for (const user of recipients) {
        // One person's failure (building their report, a bad stored value) must not cost everyone after them theirs.
        try {
            const { subject, html } = await weeklyReportEmail(
                user._id,
                timezoneSettings.resolveTimezone(user.preferences && user.preferences.timezone),
                appUrl.resolveBaseUrl(user.preferences && user.preferences.appBaseUrl)
            );
            const sent = await userMailer.sendMailAsUser(user, { subject, html, allowSystem: true });
            if (sent) sentCount++;
        } catch (err) {
            logger.error(`Weekly report email for user ${user._id} failed: ${err.message}`);
        }
    }
    logger.info(`Weekly report email: sent to ${sentCount}/${recipients.length} opted-in user(s).`);
}

module.exports = runWeeklyReportEmails;
