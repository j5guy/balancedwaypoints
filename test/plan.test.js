const test = require('node:test');
const assert = require('node:assert/strict');
const math = require('../public/js/planMath');
const { detectCadence, planAmount, fromRegister, fromSchedule, timesPerYear } = require('../services/plan/suggestions');
const { readFields, scheduleDrift } = require('../controllers/planController');

// The Plan page replaces a spreadsheet; these are its figures.

test('a $75 weekly item is $325.00 a month and $3,900.00 a year', () => {
    assert.equal(math.periodCents(7500, 'weekly', 'monthly'), 32500);
    assert.equal(math.periodCents(7500, 'weekly', 'yearly'), 390000);
    assert.equal(math.periodCents(7500, 'weekly', 'daily'), 1068);
});

test('a bi-weekly paycheck breaks down like the spreadsheet', () => {
    const row = math.breakdown(516617, 'biweekly');
    assert.deepEqual(row, { daily: 36800, weekly: 258309, biweekly: 516617, monthly: 1119337, quarterly: 3358011, yearly: 13432042 });
});

test('a quarterly bill is a third of its cost every month', () => {
    assert.equal(math.periodCents(9486, 'quarterly', 'monthly'), 3162);
    assert.equal(math.periodCents(9486, 'quarterly', 'yearly'), 37944);
});

test('totals leave out switched-off lines and subtract transfers and expenses from income', () => {
    const sum = math.summarize([
        { section: 'income', amountCents: 100000, frequency: 'monthly' },
        { section: 'transfer', amountCents: 20000, frequency: 'monthly' },
        { section: 'expense', amountCents: 30000, frequency: 'monthly' },
        { section: 'expense', amountCents: 99999, frequency: 'monthly', included: false },
        { section: 'expense', amountCents: 5000, frequency: 'monthly', dismissed: true }
    ]);
    assert.equal(sum.income.monthly, 100000);
    assert.equal(sum.transfer.monthly, 20000);
    assert.equal(sum.expense.monthly, 30000);
    assert.equal(sum.left.monthly, 50000);
    assert.equal(sum.left.yearly, 600000);
});

test('what is left goes negative when the plan overspends', () => {
    const sum = math.summarize([
        { section: 'income', amountCents: 1000, frequency: 'weekly' },
        { section: 'expense', amountCents: 5000, frequency: 'monthly' }
    ]);
    assert.ok(sum.left.monthly < 0);
});

test('frequencyForTimesPerYear matches close counts and rejects odd ones', () => {
    assert.equal(math.frequencyForTimesPerYear(12), 'monthly');
    assert.equal(math.frequencyForTimesPerYear(365 / 14), 'biweekly');
    assert.equal(math.frequencyForTimesPerYear(365 / 30), 'monthly');
    assert.equal(math.frequencyForTimesPerYear(365 / 10), null);
    assert.equal(math.frequencyForTimesPerYear(0), null);
});

const day = (n) => 20000 + n;

test('detectCadence recognizes weekly, bi-weekly, monthly and quarterly payments', () => {
    assert.equal(detectCadence([0, 7, 14, 21, 28].map(day)).frequency, 'weekly');
    assert.equal(detectCadence([0, 14, 28, 42].map(day)).frequency, 'biweekly');
    assert.equal(detectCadence([0, 30, 61, 91, 122].map(day)).frequency, 'monthly');
    assert.equal(detectCadence([0, 91, 182, 274].map(day)).frequency, 'quarterly');
});

test('detectCadence needs three payments that keep to a pattern', () => {
    assert.equal(detectCadence([0, 30].map(day)), null);
    assert.equal(detectCadence([0, 3, 40, 41, 90].map(day)), null);
});

test('planAmount uses the latest steady amount, or the recent average for a moving bill', () => {
    assert.deepEqual(planAmount([10000, 10000, 10100]), { amountCents: 10100, variable: false });
    assert.deepEqual(planAmount([10000, 20000, 30000]), { amountCents: 20000, variable: true });
});

const TODAY = new Date(Date.UTC(2026, 11, 1));
const at = (offsetDays) => new Date(TODAY.getTime() - offsetDays * 86400000);
const payees = new Map([['p1', 'Verizon'], ['p2', 'Paycheck'], ['p3', 'Old Gym']]);
const accounts = new Map([['a1', 'Checking'], ['a2', 'Savings']]);

test('fromRegister suggests repeating payees as income or expense and skips lapsed ones', () => {
    const rows = [
        ...[0, 30, 61, 92].map((d) => ({ date: at(d), amountCents: -21517, payee: 'p1', account: 'a1' })),
        ...[1, 15, 29, 43].map((d) => ({ date: at(d), amountCents: 516617, payee: 'p2', account: 'a1' })),
        ...[200, 230, 260, 290].map((d) => ({ date: at(d), amountCents: -3000, payee: 'p3', account: 'a1' }))
    ];
    const found = fromRegister(rows, { payees, accounts, today: TODAY });
    const byName = Object.fromEntries(found.map((s) => [s.name, s]));
    assert.deepEqual(Object.keys(byName).sort(), ['Paycheck', 'Verizon']);
    assert.equal(byName.Verizon.section, 'expense');
    assert.equal(byName.Verizon.frequency, 'monthly');
    assert.equal(byName.Verizon.amountCents, 21517);
    assert.equal(byName.Paycheck.section, 'income');
    assert.equal(byName.Paycheck.frequency, 'biweekly');
});

test('fromRegister suggests a repeating transfer once, from the outgoing leg, and not an autopay draft', () => {
    const rows = [
        ...[0, 7, 14, 21].flatMap((d, i) => [
            { date: at(d), amountCents: -20000, transferAccount: 'a2', transferId: `t${i}`, account: 'a1' },
            { date: at(d), amountCents: 20000, transferAccount: 'a1', transferId: `t${i}`, account: 'a2' }
        ]),
        ...[0, 30, 61, 92].flatMap((d, i) => [
            { date: at(d), amountCents: -21517, transferAccount: 'a2', transferId: `b${i}`, account: 'a1' },
            { date: at(d), amountCents: -21517, payee: 'p1', transferAccount: 'a1', transferId: `b${i}`, account: 'a2' }
        ])
    ];
    const found = fromRegister(rows, { payees, accounts, today: TODAY });
    const transfers = found.filter((s) => s.section === 'transfer');
    assert.equal(transfers.length, 1);
    assert.equal(transfers[0].name, 'Checking to Savings');
    assert.equal(transfers[0].frequency, 'weekly');
    assert.equal(transfers[0].amountCents, 20000);
    assert.ok(found.some((s) => s.name === 'Verizon' && s.section === 'expense'));
});

test('fromSchedule sorts a schedule into a section and a frequency', () => {
    const base = { _id: 's1', name: 'Rent', nextDate: new Date(), occurrenceOverrides: [], transferAccount: null };
    const monthly = fromSchedule({ ...base, amountCents: -150000, frequency: { kind: 'interval', unit: 'months', interval: 1 } });
    assert.deepEqual([monthly.section, monthly.amountCents, monthly.frequency, monthly.sourceKey], ['expense', 150000, 'monthly', 'schedule:s1']);
    const pay = fromSchedule({ ...base, amountCents: 516617, frequency: { kind: 'interval', unit: 'weeks', interval: 2 } });
    assert.deepEqual([pay.section, pay.frequency], ['income', 'biweekly']);
    const move = fromSchedule({ ...base, amountCents: 7500, transferAccount: 'a2', frequency: { kind: 'interval', unit: 'weeks', interval: 1 } });
    assert.deepEqual([move.section, move.frequency], ['transfer', 'weekly']);
    const lastDay = fromSchedule({ ...base, amountCents: -1000, frequency: { kind: 'dayOfMonth', day: -1 } });
    assert.equal(lastDay.frequency, 'monthly');
});

test('a schedule that repeats every 10 days is planned as its yearly total', () => {
    const item = fromSchedule({ _id: 's2', name: 'Odd', nextDate: new Date(), occurrenceOverrides: [], amountCents: -1000, frequency: { kind: 'interval', unit: 'days', interval: 10 } });
    assert.equal(item.frequency, 'yearly');
    assert.equal(item.amountCents, 36500);
    assert.equal(timesPerYear({ kind: 'ordinalWeekday', ordinals: [2, -1] }), 24);
});

test('scheduleDrift reports a changed schedule, a matching one, and a missing one', () => {
    const item = { sourceType: 'schedule', amountCents: 1000, frequency: 'monthly', section: 'expense' };
    assert.equal(scheduleDrift(item, { amountCents: 1000, frequency: 'monthly', section: 'expense' }), null);
    assert.deepEqual(scheduleDrift(item, { amountCents: 1200, frequency: 'monthly', section: 'expense' }), { amountCents: 1200, frequency: 'monthly', section: 'expense' });
    assert.deepEqual(scheduleDrift(item, undefined), { missing: true });
    assert.equal(scheduleDrift({ sourceType: 'manual' }, undefined), null);
});

test('readFields checks a new line and keeps only the fields an update names', () => {
    assert.match(readFields({ section: 'bogus', name: 'x', amountCents: 1, frequency: 'monthly' }, { partial: false }).error, /section/);
    assert.match(readFields({ section: 'expense', name: '  ', amountCents: 1, frequency: 'monthly' }, { partial: false }).error, /Name/);
    assert.match(readFields({ section: 'expense', name: 'x', amountCents: -5, frequency: 'monthly' }, { partial: false }).error, /Amount/);
    assert.match(readFields({ section: 'expense', name: 'x', amountCents: 1.5, frequency: 'monthly' }, { partial: false }).error, /whole number/);
    assert.match(readFields({ section: 'expense', name: 'x', amountCents: 1, frequency: 'hourly' }, { partial: false }).error, /frequency/);
    assert.deepEqual(readFields({ amountCents: '250', included: false }, { partial: true }).fields, { amountCents: 250, included: false });
    assert.deepEqual(readFields({ name: ' Rent ', section: 'expense', amountCents: 5, frequency: 'weekly' }, { partial: false }).fields,
        { section: 'expense', name: 'Rent', amountCents: 5, frequency: 'weekly' });
});
