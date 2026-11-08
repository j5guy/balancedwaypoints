const Transaction = require('../../models/transaction');
const accountsDb = require('../database/accounts');
const schedulesDb = require('../database/schedules');
const { projectSchedule } = require('../schedules/occurrenceProjection');

// Calendar-unit stepping, same idea as services/schedules/nextOccurrence.js
// but for the forecast's own future window (weeks/months/years out from
// today) rather than a schedule's own recurrence — the two are unrelated
// concepts that happen to share the same unit vocabulary.
function addUnits(date, amount, unit) {
    const d = new Date(date);
    if (unit === 'weeks') d.setUTCDate(d.getUTCDate() + amount * 7);
    else if (unit === 'years') d.setUTCFullYear(d.getUTCFullYear() + amount);
    else if (unit === 'days') d.setUTCDate(d.getUTCDate() + amount);
    else d.setUTCMonth(d.getUTCMonth() + amount); // 'months' default
    return d;
}

function dayKey(date) {
    return date.toISOString().slice(0, 10);
}

// The past segment below walks day-by-day, so an unreasonably large window
// (e.g. someone requesting 50 years back) would turn into a very long loop
// — this bounds it regardless of the requested unit/amount combination,
// same spirit as occurrenceProjection.js's own MAX_STEPS guard.
const MAX_PAST_DAYS = 3650; // ~10 years

// The last instant of today (UTC, the same day boundary dayKey uses). Rows dated after it are "future-dated": already
// posted (a bill posted ahead of its date, or typed in with a later date) but not yet in effect.
function endOfTodayUtc() {
    const end = new Date();
    end.setUTCHours(23, 59, 59, 999);
    return end;
}

// Posted rows dated after today for this account. accountsDb.balanceFor counts them (it sums every row), so the
// forecast takes them back out to get the balance as of today and puts them back on their own dates.
const futureDatedTransactions = (accountId, ownerId) => Transaction
    .find({ owner: ownerId, account: accountId, date: { $gt: endOfTodayUtc() } })
    .select('date amountCents').sort({ date: 1 }).lean();

// Past segment: one point per calendar day from (today - pastAmount
// pastUnit) to today, using real posted transactions. Anchored off
// the balance as of today (accountsDb.balanceFor, the same formula as the Accounts
// page and services/reports/netWorth.js, minus rows dated after today) and walked backward by the
// window's own transactions, rather than forward from the account's
// starting balance — cheaper, and avoids re-summing the account's entire
// history for what's usually just a short window.
async function pastSegment(accountId, pastAmount, pastUnit, balanceTodayCents, ownerId) {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    let start = addUnits(today, -pastAmount, pastUnit);
    const minStart = new Date(today);
    minStart.setUTCDate(minStart.getUTCDate() - MAX_PAST_DAYS);
    if (start < minStart) start = minStart;

    const txns = await Transaction.find({ owner: ownerId, account: accountId, date: { $gte: start, $lte: endOfTodayUtc() } })
        .select('date amountCents').lean();
    const byDay = new Map();
    let sumInWindow = 0;
    for (const t of txns) {
        const key = dayKey(new Date(t.date));
        byDay.set(key, (byDay.get(key) || 0) + t.amountCents);
        sumInWindow += t.amountCents;
    }

    const rows = [];
    let running = balanceTodayCents - sumInWindow; // balance as of the day before `start`
    for (let d = new Date(start); d <= today; d.setUTCDate(d.getUTCDate() + 1)) {
        const key = dayKey(d);
        running += byDay.get(key) || 0;
        rows.push({ date: key, balanceCents: running, projected: false });
    }
    return rows;
}

// Future segment: one point per projected schedule occurrence (not one per
// day — daily granularity isn't meaningful when nothing's happening between
// occurrences) out to a cutoff derived from the requested future window.
// Reuses projectSchedule (models/schedule.js's occurrenceOverrides,
// already-posted occurrences, AND transfer-schedule sign normalization are
// all handled there — see occurrenceProjection.js) rather than re-deriving
// any of that — this is the same projection the register's "upcoming" list
// uses (controllers/schedulesController.js's upcoming()), just summed into
// a running balance server-side instead of left as a raw occurrence list.
// listActiveForAccount finds a transfer schedule from EITHER side (the
// paying account or the receiving one), so passing accountId through to
// projectSchedule here is what makes money transferring INTO this account
// actually show up as an increase in its forecast, not just schedules that
// pay out of it.
async function futureSegment(accountId, futureAmount, futureUnit, balanceTodayCents, futurePosted, ownerId) {
    const asOf = new Date();
    const cutoff = addUnits(asOf, futureAmount, futureUnit);

    const scheduleDocs = await schedulesDb.listActiveForAccount(accountId, ownerId);
    const occurrences = [];
    for (const schedule of scheduleDocs) {
        const projected = await projectSchedule(schedule, cutoff, asOf, accountId);
        occurrences.push(...projected);
    }
    // Rows already posted with a later date take effect on that date, like a projected occurrence. projectSchedule
    // leaves out an occurrence that is already posted, so nothing is counted twice.
    for (const t of futurePosted) {
        const date = new Date(t.date);
        if (date <= cutoff) occurrences.push({ displayDate: date, amountCents: t.amountCents });
    }
    occurrences.sort((a, b) => a.displayDate - b.displayDate);

    let running = balanceTodayCents;
    return occurrences.map((o) => {
        running += o.amountCents;
        return { date: dayKey(o.displayDate), balanceCents: running, projected: true };
    });
}

// Returns a plain array (not { rows }) — same convention as
// incomeVsExpense.js/netWorth.js, wrapped into { rows } by the controller.
async function forecast({ accountId, pastAmount = 10, pastUnit = 'days', futureAmount = 6, futureUnit = 'months', ownerId }) {
    const currentBalanceCents = await accountsDb.balanceFor(accountId, ownerId);
    if (currentBalanceCents === null) return [];

    // The balance counts rows dated in the future; the line has to start from what the account holds today.
    const futurePosted = await futureDatedTransactions(accountId, ownerId);
    const balanceTodayCents = currentBalanceCents - futurePosted.reduce((sum, t) => sum + t.amountCents, 0);

    const [past, future] = await Promise.all([
        pastSegment(accountId, pastAmount, pastUnit, balanceTodayCents, ownerId),
        futureSegment(accountId, futureAmount, futureUnit, balanceTodayCents, futurePosted, ownerId)
    ]);
    return [...past, ...future];
}

module.exports = forecast;
