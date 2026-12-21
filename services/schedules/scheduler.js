// Runs a few background jobs on cron ticks:
//  - Once a day: any active, autoEnter schedule whose nextDate has arrived
//    gets a real Transaction posted, and its nextDate advances. Non-autoEnter
//    schedules never get touched here — they only ever show up as an
//    "upcoming" reminder computed on the fly in the UI (see
//    controllers/schedulesController.js).
//  - Every 15 minutes: notifyByEmail-flagged schedules that have entered
//    their reminder window get emailed to everyone with their own SMTP
//    configured (services/jobs/scheduleReminderEmailJob.js).
//  - Weekly: an opt-in summary email (services/jobs/weeklyReportEmailJob.js).
const cron = require('node-cron');
const schedulesDb = require('../database/schedules');
const transactionsDb = require('../database/transactions');
const nextOccurrence = require('./nextOccurrence');
const { resolve: resolveOverride, resolvedDate } = require('./occurrenceOverrides');
const { advanceNextDatePastPosted } = require('./occurrenceProjection');
const { occurrenceSplitProblem } = require('./splitTotals');
const Payee = require('../../models/payee');
const Tag = require('../../models/tag');

// Safety cap on how many missed occurrences one schedule can catch up in one run.
const MAX_CATCH_UP = 400;
const runScheduleReminderEmails = require('../jobs/scheduleReminderEmailJob');
const runWeeklyReportEmails = require('../jobs/weeklyReportEmailJob');
const logger = require('../../utils/logger');

// The payee and tags a posted occurrence should carry: the ones that still exist. A schedule saved before deleting a payee
// or tag cleaned up after itself can still hold a deleted id (findDue doesn't populate), and copying it onto the
// transaction would leave a dangling reference for good. Dropped with a warning instead.
async function liveReferences(schedule, fields) {
    const tagIds = (fields.tags || []).map(String);
    const payeeId = fields.payee ? String(fields.payee) : null;
    const payee = payeeId && await Payee.exists({ _id: payeeId, owner: schedule.owner }) ? fields.payee : null;
    const liveTags = tagIds.length ? new Set((await Tag.find({ _id: { $in: tagIds }, owner: schedule.owner }).select('_id').lean().exec()).map((t) => String(t._id))) : new Set();
    const tags = (fields.tags || []).filter((id) => liveTags.has(String(id)));
    if ((payeeId && !payee) || tags.length !== tagIds.length) {
        logger.warn(`Schedule "${schedule.name}" refers to a payee or tag that no longer exists; the transaction was posted without it`);
    }
    return { payee, tags };
}

// The midnight tick and the boot-time run (or a slow run and the next tick)
// can overlap; two concurrent passes would both read the same due schedules
// and each post every occurrence. Skip a pass if one is already in flight.
// (Across processes, the unique index on Transaction is the backstop — see
// models/transaction.js and the E11000 handling below.)
let running = false;

async function runDueSchedules() {
    if (running) return;
    running = true;
    try {
        await runDueSchedulesOnce();
    } finally {
        running = false;
    }
}

async function runDueSchedulesOnce() {
    // Deliberately unscoped — this cron run is supposed to process every
    // user's due schedules in one pass (see services/database/schedules.js's
    // findDue). Each schedule already carries its own `owner`, which just
    // gets propagated onto the Transaction/update below instead of this
    // needing a per-user loop.
    const paused = await schedulesDb.pauseForClosedAccounts();
    if (paused) logger.warn(`Paused ${paused} schedule(s) that move money through a closed account.`);
    const due = await schedulesDb.findDue();
    for (const schedule of due) {
        try {
            // Moves nextDate past occurrences already posted by hand or skipped
            // (deleted) from a register, so neither is posted again.
            await advanceNextDatePastPosted(schedule);
            let date = new Date(schedule.nextDate);
            const now = new Date();
            let active = schedule.active;
            // Catches up every occurrence that has come due (e.g. after downtime).
            for (let i = 0; i < MAX_CATCH_UP && active && date <= now; i++) {
                const override = resolveOverride(schedule.occurrenceOverrides, date, schedule.frequency);
                if (!(override && override.skip)) {
                  try {
                    // A per-occurrence edit replaces the schedule's own details.
                    const fields = override || schedule;
                    // Split lines that don't add up to the amount would post a transaction whose balance and whose category
                    // spending disagree, every occurrence. Stop posting this schedule by itself (it stays as a reminder in the
                    // register's upcoming rows) and say why, instead of posting skewed data or failing at every run.
                    if (!schedule.transferAccount && occurrenceSplitProblem(fields)) {
                        await schedulesDb.update(schedule._id, { autoEnter: false }, schedule.owner);
                        logger.error(`Schedule "${schedule.name}" (${schedule._id}) was switched to reminder-only: its split lines do not add up to its amount for ${date.toISOString().slice(0, 10)}. Edit the schedule to fix it, then turn auto-enter back on.`);
                        break;
                    }
                    const live = await liveReferences(schedule, fields);
                    const postDate = resolvedDate(override, date);
                    if (schedule.transferAccount) {
                        await transactionsDb.createTransfer({
                            owner: schedule.owner,
                            fromAccount: schedule.account,
                            toAccount: schedule.transferAccount,
                            date: postDate,
                            amountCents: fields.amountCents,
                            notes: fields.notes,
                            schedule: schedule._id,
                            scheduleOccurrenceDate: date
                        });
                    } else if (schedule.autopay && schedule.autopayFromAccount) {
                        await transactionsDb.createAutopayOccurrence({
                            owner: schedule.owner,
                            account: schedule.account,
                            autopayFromAccount: schedule.autopayFromAccount,
                            date: postDate,
                            amountCents: fields.amountCents,
                            payee: live.payee,
                            category: fields.category,
                            project: fields.project,
                            splits: fields.splits,
                            tags: live.tags,
                            notes: fields.notes,
                            schedule: schedule._id,
                            scheduleOccurrenceDate: date
                        });
                    } else {
                        await transactionsDb.create({
                            owner: schedule.owner,
                            account: schedule.account,
                            date: postDate,
                            payee: live.payee,
                            amountCents: fields.amountCents,
                            category: fields.category,
                            project: fields.project,
                            splits: fields.splits,
                            tags: live.tags,
                            notes: fields.notes,
                            schedule: schedule._id,
                            scheduleOccurrenceDate: date,
                            autopay: !!schedule.autopay
                        });
                    }
                    logger.info(`Auto-entered schedule "${schedule.name}" for ${date.toISOString().slice(0, 10)}`);
                  } catch (err) {
                    // Duplicate key = another run already posted this occurrence.
                    if (err.code !== 11000) throw err;
                    logger.warn(`Schedule "${schedule.name}" already posted for ${date.toISOString().slice(0, 10)}; skipping`);
                  }
                }
                date = nextOccurrence(date, schedule.frequency);
                if (Number.isNaN(date.getTime())) {
                    // The frequency can't produce another date (a stored interval far too large, say). Retrying would
                    // fail the same way at every boot and midnight run, so switch the schedule off, once, and say so.
                    await schedulesDb.update(schedule._id, { active: false }, schedule.owner);
                    logger.error(`Schedule "${schedule.name}" (${schedule._id}) was switched off: its frequency (${JSON.stringify(schedule.frequency)}) has no valid next date. Edit the schedule to fix it.`);
                    break;
                }
                active = !schedule.endDate || date <= schedule.endDate;
                await schedulesDb.update(schedule._id, { nextDate: date, active }, schedule.owner);
            }
        } catch (err) {
            logger.error(`Failed to auto-enter schedule "${schedule.name}": ${err.message}`);
        }
    }
}

function startScheduler() {
    // Once daily, just after midnight server time.
    cron.schedule('5 0 * * *', () => {
        runDueSchedules().catch(err => logger.error('Schedule run failed: ' + err.message));
    });
    // Every 15 minutes, so toggling "email me when due" or editing a
    // schedule's date takes effect quickly rather than waiting up to a day.
    cron.schedule('*/15 * * * *', () => {
        runScheduleReminderEmails().catch(err => logger.error('Schedule reminder email run failed: ' + err.message));
    });
    // Weekly digest — Sunday mornings, server time.
    cron.schedule('0 8 * * 0', () => {
        runWeeklyReportEmails().catch(err => logger.error('Weekly report email run failed: ' + err.message));
    });
    // Also run the auto-enter check once at boot, so a schedule due while
    // the app was down (e.g. over a restart) doesn't sit un-entered until
    // the next midnight tick.
    runDueSchedules().catch(err => logger.error('Initial schedule run failed: ' + err.message));
}

module.exports = startScheduler;
module.exports.runDueSchedules = runDueSchedules;
