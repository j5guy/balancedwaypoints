// Emails a notifyByEmail-flagged schedule's own owner (if they've configured
// their own SMTP — see services/mail/userMailer.js) once it enters its
// reminder window. Schedules are per-user now (models/schedule.js's owner
// field) — this used to email every household member regardless of who the
// schedule belonged to; now it's just the one person who created it.
//
// A reminder is recorded as sent (lastNotifiedForDate) only when the email really went out. A failed send is tried
// again, at most once an hour while the due date is still ahead; one that can't be attempted at all (no mail server,
// no address) is left unrecorded so it goes out as soon as a server exists. A reminder the person asked for must not be
// lost silently because a mail server was down at one moment.
const schedulesDb = require('../database/schedules');
const usersDb = require('../database/users');
const userMailer = require('../mail/userMailer');
const scheduleReminderEmail = require('../mail/scheduleReminderEmail');
const { effectiveOccurrence } = require('../schedules/occurrenceOverrides');
const logger = require('../../utils/logger');
const appUrl = require('../settings/appUrl');

const RETRY_AFTER_MS = 60 * 60 * 1000;

// Schedule + due date + reason already logged, so a missing mail server isn't reported again every 15 minutes.
const logged = new Set();

function logOnce(schedule, key, message) {
    const id = `${schedule._id}:${new Date(schedule.nextDate).getTime()}:${key}`;
    if (logged.has(id)) return;
    logged.add(id);
    logger.warn(message);
}

// A pass that is still running when the next tick comes (a slow mail server) would read the same unrecorded schedules and
// email them again, so the later one is skipped, like the auto-enter job does.
let running = false;

async function runScheduleReminderEmails(now = new Date()) {
    if (running) return;
    running = true;
    try {
        await runOnce(now);
    } finally {
        running = false;
    }
}

async function runOnce(now) {
    // No reminders for schedules on a closed account
    await schedulesDb.pauseForClosedAccounts();
    const candidates = await schedulesDb.findNotifiable(now);
    // lastNotifiedForDate dedups by exact nextDate value — once nextDate
    // itself advances (auto-enter) or is edited, this naturally re-arms.
    const due = candidates.filter((s) => {
        if (s.lastNotifiedForDate && s.lastNotifiedForDate.getTime() === new Date(s.nextDate).getTime()) return false;
        // After a failed send: wait before retrying, and stop once the due date has passed.
        if (s.lastNotifyAttemptAt && (now - s.lastNotifyAttemptAt < RETRY_AFTER_MS || new Date(s.nextDate) < now)) return false;
        return true;
    });
    if (due.length === 0) return;

    for (const schedule of due) {
        // One schedule's failure (an unreadable user, a bad stored value) must not stop the ones behind it, and being
        // first in line again at every pass would keep it from ever getting past.
        try {
            await remindAbout(schedule, now);
        } catch (err) {
            logger.error(`Schedule reminder for "${schedule.name}" (${schedule._id}) failed: ${err.message}`);
            await schedulesDb.update(schedule._id, { lastNotifyAttemptAt: now }, schedule.owner).catch(() => {});
        }
    }
}

async function remindAbout(schedule, now) {
    const owner = await usersDb.findById(schedule.owner);
    // An occurrence that was deleted ("skip" override) is not coming due, so there is nothing to remind about.
    const skipped = effectiveOccurrence(schedule, schedule.nextDate).skip;
    if (!owner || skipped) {
        await schedulesDb.update(schedule._id, { lastNotifiedForDate: schedule.nextDate }, schedule.owner);
        return;
    }

    const { subject, html } = scheduleReminderEmail(schedule, appUrl.resolveBaseUrl(owner.preferences && owner.preferences.appBaseUrl));
    const result = await userMailer.sendMailAsUserDetailed(owner, { subject, html, allowSystem: true });
    if (result.ok) {
        logger.info(`Schedule reminder for "${schedule.name}": sent for owner ${owner.email}.`);
        await schedulesDb.update(schedule._id, { lastNotifiedForDate: schedule.nextDate, lastNotifyAttemptAt: null }, schedule.owner);
    } else if (result.transient) {
        logger.warn(`Schedule reminder for "${schedule.name}" could not be sent to ${owner.email}: ${result.reason}. Will try again within the hour.`);
        await schedulesDb.update(schedule._id, { lastNotifyAttemptAt: now }, schedule.owner);
    } else {
        logOnce(schedule, 'unsendable', `Schedule reminder for "${schedule.name}" not sent for owner ${owner.email}: ${result.reason} It will be sent once that is fixed.`);
    }
}

module.exports = runScheduleReminderEmails;
