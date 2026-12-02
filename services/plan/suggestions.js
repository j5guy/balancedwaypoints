// What the Plan page offers to add on its own: one line per active recurring schedule, plus the repeating payees and
// transfers it can spot in the register. Nothing here is saved; the person picks what to add (see
// controllers/planController.js), and the amounts are worked out again on the server when they do.
const Transaction = require('../../models/transaction');
const Account = require('../../models/account');
const schedulesDb = require('../database/schedules');
const payeesDb = require('../database/payees');
const { effectiveOccurrence } = require('../schedules/occurrenceOverrides');
const { PER_YEAR, frequencyForTimesPerYear } = require('../../public/js/planMath');

const DAY_MS = 24 * 60 * 60 * 1000;

// How far back the register is read. Long enough for three payments of something twice a year.
const LOOKBACK_DAYS = 460;

// How far apart (in days) neighboring payments are for each cadence the register scan recognizes. A yearly payment
// cannot be told from a one-off inside this window, so yearly (and anything rarer) is left to schedules.
const CADENCES = [
    { frequency: 'weekly', min: 5, max: 9 },
    { frequency: 'biweekly', min: 12, max: 16 },
    { frequency: 'monthly', min: 26, max: 35 },
    { frequency: 'bimonthly', min: 55, max: 66 },
    { frequency: 'quarterly', min: 82, max: 100 },
    { frequency: 'semiannual', min: 170, max: 200 }
];

const MIN_PAYMENTS = 3;
// At least this share of the gaps between payments must fit the cadence.
const MIN_REGULAR_SHARE = 0.6;
// A payment is "still going" if the last one is no older than this many gaps.
const STALE_AFTER_GAPS = 1.6;
// Amounts within this fraction of each other count as the same amount; wider than that the line is a variable bill.
const SAME_AMOUNT_SPREAD = 0.1;

const median = (numbers) => {
    const sorted = [...numbers].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

// `days` are whole day numbers (ms / 86400000), one per payment day, oldest first. Returns the cadence they follow
// ({ frequency, gapDays }) or null when they do not follow one closely enough.
function detectCadence(days) {
    if (!Array.isArray(days) || days.length < MIN_PAYMENTS) return null;
    const gaps = [];
    for (let i = 1; i < days.length; i++) gaps.push(days[i] - days[i - 1]);
    const typical = median(gaps);
    const cadence = CADENCES.find((c) => typical >= c.min && typical <= c.max);
    if (!cadence) return null;
    const regular = gaps.filter((g) => g >= cadence.min && g <= cadence.max).length / gaps.length;
    if (regular < MIN_REGULAR_SHARE) return null;
    return { frequency: cadence.frequency, gapDays: typical, maxGap: cadence.max };
}

// The amount to plan for, from the payments' absolute amounts, oldest first: the latest when they are steady, else the
// average of the last six (a bill that moves with the season) with `variable` set.
function planAmount(amounts) {
    const last = amounts[amounts.length - 1];
    const recent = amounts.slice(-6);
    const lo = Math.min(...recent);
    const hi = Math.max(...recent);
    if (hi <= lo * (1 + SAME_AMOUNT_SPREAD)) return { amountCents: last, variable: false };
    return { amountCents: Math.round(recent.reduce((a, b) => a + b, 0) / recent.length), variable: true };
}

// Turns register rows into suggestions. Pure so it can be tested without a database.
//   rows:     { date, amountCents, payee, transferAccount, transferId, account } (ids as strings)
//   payees:   Map payeeId -> name        accounts: Map accountId -> name
//   today:    a Date
function fromRegister(rows, { payees, accounts, today = new Date() }) {
    const todayDay = Math.floor(today.getTime() / DAY_MS);

    // The bill leg of an autopay pair carries the payee; its draft leg is a transfer that is already counted by it.
    const billTransferIds = new Set(rows.filter((r) => r.payee && r.transferId).map((r) => String(r.transferId)));

    // key -> { name, section, days: Map day -> cents }
    const groups = new Map();
    const add = (key, name, section, date, cents) => {
        if (!groups.has(key)) groups.set(key, { name, section, byDay: new Map() });
        const group = groups.get(key);
        const day = Math.floor(new Date(date).getTime() / DAY_MS);
        group.byDay.set(day, (group.byDay.get(day) || 0) + cents);
    };

    rows.forEach((row) => {
        if (row.payee) {
            const name = payees.get(String(row.payee));
            if (!name) return;
            const incoming = row.amountCents > 0;
            add(`reg:payee:${row.payee}:${incoming ? 'in' : 'out'}`, name, incoming ? 'income' : 'expense', row.date, Math.abs(row.amountCents));
        } else if (row.transferAccount && row.amountCents < 0 && !billTransferIds.has(String(row.transferId))) {
            const from = accounts.get(String(row.account)) || 'account';
            const to = accounts.get(String(row.transferAccount)) || 'account';
            add(`reg:transfer:${row.account}:${row.transferAccount}`, `${from} to ${to}`, 'transfer', row.date, Math.abs(row.amountCents));
        }
    });

    const suggestions = [];
    groups.forEach((group, key) => {
        const days = [...group.byDay.keys()].sort((a, b) => a - b);
        const cadence = detectCadence(days);
        if (!cadence) return;
        if (todayDay - days[days.length - 1] > cadence.maxGap * STALE_AFTER_GAPS) return;
        const { amountCents, variable } = planAmount(days.map((d) => group.byDay.get(d)));
        if (!amountCents) return;
        suggestions.push({
            sourceType: 'register',
            sourceKey: key,
            name: group.name,
            section: group.section,
            amountCents,
            frequency: cadence.frequency,
            variable,
            basis: `${days.length} payments, about every ${Math.round(cadence.gapDays)} days`
        });
    });
    return suggestions;
}

// The plan line a schedule works out to: which section, what amount and how often. Longer-than-yearly schedules and
// odd steps (every 10 days) are expressed as a yearly total so the plan still adds up.
function fromSchedule(schedule) {
    const next = effectiveOccurrence(schedule, schedule.nextDate);
    const raw = !next.skip && Number.isFinite(next.amountCents) ? next.amountCents : schedule.amountCents;
    const section = schedule.transferAccount ? 'transfer' : raw > 0 ? 'income' : 'expense';
    const perYear = timesPerYear(schedule.frequency);
    let frequency = frequencyForTimesPerYear(perYear);
    let amountCents = Math.abs(raw);
    if (!frequency) {
        frequency = 'yearly';
        amountCents = Math.round(amountCents * (perYear || 0));
    }
    return {
        sourceType: 'schedule',
        sourceKey: `schedule:${schedule._id}`,
        name: schedule.name,
        section,
        amountCents,
        frequency
    };
}

function timesPerYear(frequency) {
    if (!frequency) return 0;
    if (frequency.kind === 'dayOfMonth') return 12;
    if (frequency.kind === 'ordinalWeekday') return 12 * Math.max(1, (frequency.ordinals || []).length);
    const interval = Math.max(1, frequency.interval || 1);
    const base = { days: 365, weeks: 52, months: 12, years: 1 }[frequency.unit];
    return base ? base / interval : 0;
}

const isLive = (schedule, now) => schedule.active && !schedule.oneOff && (!schedule.endDate || new Date(schedule.endDate) >= now);

const lower = (text) => String(text || '').trim().toLowerCase();

// Every suggestion for an owner that is not already in the plan (by key, or by the same name, since a line typed in by
// hand is the same thing). `existing` is { keys: string[], names: string[] }.
async function build(ownerId, existing, today = new Date()) {
    const taken = new Set(existing.keys);
    const names = new Set(existing.names.map(lower));

    const [schedules, payeeList, accountList] = await Promise.all([
        schedulesDb.list(ownerId),
        payeesDb.list(ownerId),
        Account.find({ owner: ownerId }).select('name').lean().exec()
    ]);

    const live = schedules.filter((s) => isLive(s, today));
    const scheduleItems = live.map(fromSchedule);
    const schedulePayees = new Set(live.filter((s) => s.payee).map((s) => String(s.payee._id || s.payee)));
    const scheduleNames = new Set(scheduleItems.map((s) => lower(s.name)));

    const since = new Date(today.getTime() - LOOKBACK_DAYS * DAY_MS);
    const rows = await Transaction.find({ owner: ownerId, date: { $gte: since } })
        .select('date amountCents payee transferAccount transferId account').lean().exec();
    const payees = new Map(payeeList.map((p) => [String(p._id), p.name]));
    const accounts = new Map(accountList.map((a) => [String(a._id), a.name]));
    const registerItems = fromRegister(rows.map((r) => ({
        date: r.date, amountCents: r.amountCents, payee: r.payee && String(r.payee), transferAccount: r.transferAccount && String(r.transferAccount),
        transferId: r.transferId && String(r.transferId), account: String(r.account)
    })), { payees, accounts, today }).filter((item) => {
        // A schedule already covers a payee that posts through it, and the schedule's line is the better source.
        const payeeId = item.sourceKey.startsWith('reg:payee:') ? item.sourceKey.split(':')[2] : null;
        return !(payeeId && schedulePayees.has(payeeId)) && !scheduleNames.has(lower(item.name));
    });

    const open = (item) => !taken.has(item.sourceKey) && !names.has(lower(item.name));
    return {
        schedules: scheduleItems.filter(open),
        register: registerItems.filter(open).sort((a, b) => b.amountCents * PER_YEAR[b.frequency] - a.amountCents * PER_YEAR[a.frequency])
    };
}

module.exports = { build, fromRegister, fromSchedule, detectCadence, planAmount, timesPerYear, isLive };
