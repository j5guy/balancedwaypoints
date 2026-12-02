// The arithmetic behind the Plan page: how often something happens, and what it comes to per day, week, month and so on.
// One file for both sides: the browser loads it as a script (window.BWPlanMath) and the server requires it (the
// suggestions and the tests), so the page and the API can never disagree about what "bi-weekly" is worth.
//
// Money is whole cents throughout. A yearly figure is exact (amount x times per year, both whole numbers); every other
// period is that yearly figure divided by the period's own count and rounded to the nearest cent, the same method the
// spreadsheet this page replaces used (a $75 weekly item is $325.00 a month: 75 x 52 / 12).
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.BWPlanMath = factory();
})(typeof window !== 'undefined' ? window : this, function () {
    // How many times a year each frequency happens. A year is 365 days and 52 weeks, as in the spreadsheet.
    const PER_YEAR = {
        daily: 365,
        weekly: 52,
        biweekly: 26,
        semimonthly: 24,
        fourweekly: 13,
        monthly: 12,
        bimonthly: 6,
        quarterly: 4,
        semiannual: 2,
        yearly: 1
    };

    const FREQUENCY_LABELS = {
        daily: 'Daily',
        weekly: 'Weekly',
        biweekly: 'Bi-weekly',
        semimonthly: 'Twice a month',
        fourweekly: 'Every 4 weeks',
        monthly: 'Monthly',
        bimonthly: 'Every 2 months',
        quarterly: 'Quarterly',
        semiannual: 'Twice a year',
        yearly: 'Yearly'
    };

    // The columns of the breakdown, in the order they are shown.
    const PERIODS = ['daily', 'weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'];

    const SECTIONS = ['income', 'transfer', 'expense'];

    const FREQUENCIES = Object.keys(PER_YEAR);

    function yearlyCents(amountCents, frequency) {
        return (Number(amountCents) || 0) * (PER_YEAR[frequency] || 0);
    }

    // What an amount that repeats at `frequency` comes to in `period`.
    function periodCents(amountCents, frequency, period) {
        const perPeriod = PER_YEAR[period];
        if (!perPeriod) return 0;
        return Math.round(yearlyCents(amountCents, frequency) / perPeriod);
    }

    // All six columns for one amount.
    function breakdown(amountCents, frequency) {
        const out = {};
        PERIODS.forEach((period) => { out[period] = periodCents(amountCents, frequency, period); });
        return out;
    }

    // An item counts once it is switched on. `included: false` is the what-if switch: it stays in the list but out of
    // every total.
    function counts(item) {
        return !!item && item.included !== false && !item.dismissed;
    }

    // Per-section column totals (the sum of the rounded row figures, so every column adds up exactly as shown) plus
    // what is left: income less transfers less expenses.
    function summarize(items) {
        const empty = () => { const o = {}; PERIODS.forEach((p) => { o[p] = 0; }); return o; };
        const sections = { income: empty(), transfer: empty(), expense: empty() };
        (items || []).forEach((item) => {
            if (!counts(item) || !sections[item.section]) return;
            const row = breakdown(item.amountCents, item.frequency);
            PERIODS.forEach((p) => { sections[item.section][p] += row[p]; });
        });
        const left = empty();
        PERIODS.forEach((p) => { left[p] = sections.income[p] - sections.transfer[p] - sections.expense[p]; });
        return { ...sections, left };
    }

    // The frequency that best describes `timesPerYear`, or null when none is within a couple of percent (a schedule
    // that repeats every 10 days, say).
    function frequencyForTimesPerYear(timesPerYear) {
        if (!(timesPerYear > 0)) return null;
        let best = null;
        let bestGap = Infinity;
        FREQUENCIES.forEach((key) => {
            const gap = Math.abs(timesPerYear - PER_YEAR[key]) / PER_YEAR[key];
            if (gap < bestGap) { best = key; bestGap = gap; }
        });
        return bestGap <= 0.02 ? best : null;
    }

    // Lines are matched across plans by section and name (ignoring case and surrounding spaces), so "Netflix" in one plan
    // lines up with "netflix" in another.
    function lineKey(item) {
        return `${item.section}|${String(item.name || '').trim().toLowerCase()}`;
    }

    // One row per distinct line across `plans` ([{ id, name, items }]), for the chosen period:
    //   { key, section, name, values: { [planId]: { cents, counted } }, differs }
    // A plan that has no such line has no entry in `values` (absent, which is not the same as $0.00). A line switched off
    // in a plan is present but counts as 0 there. Two lines with the same name in one plan are added together. `differs` is
    // true when the plans do not all give the same amount, an absent line counting as 0.
    function compareLines(plans, period) {
        const rows = new Map();
        (plans || []).forEach((plan) => {
            (plan.items || []).filter((item) => !item.dismissed).forEach((item) => {
                const key = lineKey(item);
                if (!rows.has(key)) rows.set(key, { key, section: item.section, name: String(item.name || '').trim(), values: {}, differs: false });
                const row = rows.get(key);
                const value = row.values[plan.id] || { cents: 0, counted: false };
                if (counts(item)) {
                    value.cents += periodCents(item.amountCents, item.frequency, period);
                    value.counted = true;
                }
                row.values[plan.id] = value;
            });
        });
        const order = { income: 0, transfer: 1, expense: 2 };
        const list = [...rows.values()].sort((a, b) => (order[a.section] - order[b.section]) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
        list.forEach((row) => {
            const amounts = plans.map((plan) => (row.values[plan.id] ? row.values[plan.id].cents : 0));
            row.differs = amounts.some((cents) => cents !== amounts[0]);
        });
        return list;
    }

    return { PER_YEAR, FREQUENCY_LABELS, PERIODS, SECTIONS, FREQUENCIES, yearlyCents, periodCents, breakdown, counts, summarize, frequencyForTimesPerYear, lineKey, compareLines };
});
