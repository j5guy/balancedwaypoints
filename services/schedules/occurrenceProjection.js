// Server-side occurrence projection for a schedule's "upcoming" rows in the
// register. Moved server-side (rather than the client just walking
// schedule.nextDate forward, as it used to) because it now needs to
// cross-reference which occurrences already have a posted Transaction
// (models/transaction.js's scheduleOccurrenceDate) — data only the server
// can efficiently query — and merge in any occurrenceOverrides (including
// "skip" ones, which delete an occurrence outright — see models/schedule.js).
const Transaction = require('../../models/transaction');
const nextOccurrence = require('./nextOccurrence');
const { resolve: resolveOverride, resolvedDate } = require('./occurrenceOverrides');

const MAX_STEPS = 1000;

async function postedOccurrenceSet(scheduleId) {
    const rows = await Transaction.find({ schedule: scheduleId, scheduleOccurrenceDate: { $ne: null } })
        .select('scheduleOccurrenceDate').lean();
    return new Set(rows.map(r => new Date(r.scheduleOccurrenceDate).getTime()));
}

const isPastEnd = (schedule, date) => !!schedule.endDate && date > new Date(schedule.endDate);
// "Delete this and every occurrence after": a skip with no count
const skipsForever = (override) => !!override && override.skip && (override.occurrenceCount === null || override.occurrenceCount === undefined);

// Nothing is left to post or show: nextDate is past the end date, or inside a delete that never ends.
function hasEnded(schedule) {
    const date = new Date(schedule.nextDate);
    return isPastEnd(schedule, date)
        || skipsForever(resolveOverride(schedule.occurrenceOverrides || [], date, schedule.frequency));
}

// nextDate is meant to always sit at the earliest occurrence that still
// needs action (not yet posted, not deleted). Manually posting an
// occurrence out of order (e.g. skipping ahead to pay next month's bill
// early while this month's is still pending) can't just advance it by one
// step the way the old auto-enter-only cron did — so instead this walks
// forward from wherever nextDate currently is, skipping past anything
// that's already posted OR has been deleted via a "skip" override, and
// persists the result if it moved. Called both before projecting
// (self-heals a stale nextDate the next time it's viewed) and right after
// posting or deleting an occurrence.
async function advanceNextDatePastPosted(schedule, posted) {
    const set = posted || await postedOccurrenceSet(schedule._id);
    let date = new Date(schedule.nextDate);
    let steps = 0;
    let ended = false;
    while (steps < MAX_STEPS) {
        if (isPastEnd(schedule, date)) { ended = true; break; }
        const override = resolveOverride(schedule.occurrenceOverrides, date, schedule.frequency);
        if (skipsForever(override)) {
            // Stop where the delete begins. There is no date after it to walk to, and this also pulls back a
            // nextDate that an earlier version pushed far into the future.
            ended = true;
            date = new Date(override.occurrenceDate);
            break;
        }
        if (!set.has(date.getTime()) && !(override && override.skip)) break;
        date = nextOccurrence(date, schedule.frequency);
        steps++;
    }
    // Switching an ended schedule off moves it out of the register and Forecast (and a one-time one to the archive)
    const moved = date.getTime() !== new Date(schedule.nextDate).getTime();
    if (moved || (ended && schedule.active)) {
        schedule.nextDate = date;
        if (ended) schedule.active = false;
        await schedule.save();
    }
    return date;
}

// Projects every not-yet-posted, not-deleted occurrence of `schedule` from
// its (self-healed) nextDate out to `cutoff`, merging in any
// occurrenceOverrides and flagging ones at/before `asOf` as due.
//
// `viewingAccountId` is only meaningful for a transfer schedule — it's
// attached to BOTH accounts (see services/database/schedules.js's
// listActiveForAccount) but only stores one signed magnitude, so this
// normalizes it here, once, for every caller: negative on the paying side,
// positive on the receiving side, the same way
// services/database/transactions.js's createTransfer signs the two real
// Transaction legs once a transfer schedule actually posts. Both
// controllers/schedulesController.js's upcoming() (the register's "upcoming"
// rows) and services/reports/forecast.js's futureSegment() (the Forecast
// widget) call this, and both need this same normalization — centralizing
// it here means neither has to re-derive it, and neither can drift out of
// sync with the other or with how a posted transfer actually signs its
// amounts.
async function projectSchedule(schedule, cutoff, asOf = new Date(), viewingAccountId = null) {
    const posted = await postedOccurrenceSet(schedule._id);
    const frequency = schedule.frequency;
    const endDate = schedule.endDate ? new Date(schedule.endDate) : null;

    let date = await advanceNextDatePastPosted(schedule, posted);
    if (!schedule.active) return [];

    const isTransfer = !!schedule.transferAccount;
    const viewingIncomingSide = isTransfer && viewingAccountId != null &&
        String(schedule.transferAccount._id || schedule.transferAccount) === String(viewingAccountId);

    const occurrences = [];
    let steps = 0;
    while (date <= cutoff && (!endDate || date <= endDate) && steps < MAX_STEPS) {
        if (!posted.has(date.getTime())) {
            const override = resolveOverride(schedule.occurrenceOverrides, date, frequency);
            if (!override || !override.skip) {
                let amountCents = override ? override.amountCents : schedule.amountCents;
                if (isTransfer) amountCents = viewingIncomingSide ? Math.abs(amountCents) : -Math.abs(amountCents);
                const displayDate = resolvedDate(override, date);
                occurrences.push({
                    schedule,
                    occurrenceDate: new Date(date),
                    displayDate,
                    amountCents,
                    category: override ? override.category : schedule.category,
                    project: override ? override.project : schedule.project,
                    payee: override ? override.payee : schedule.payee,
                    tags: override ? override.tags : schedule.tags,
                    notes: override ? override.notes : schedule.notes,
                    splits: override ? override.splits : schedule.splits,
                    isDue: displayDate <= asOf
                });
            }
        }
        date = nextOccurrence(date, frequency);
        steps++;
    }
    return occurrences;
}

module.exports = { projectSchedule, advanceNextDatePastPosted, postedOccurrenceSet, hasEnded };
