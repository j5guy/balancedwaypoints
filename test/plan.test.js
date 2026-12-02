const test = require('node:test');
const assert = require('node:assert/strict');
const math = require('../public/js/planMath');
const { detectCadence, planAmount, fromRegister, fromSchedule, timesPerYear } = require('../services/plan/suggestions');
const { readFields, scheduleDrift, fileSlug } = require('../controllers/planController');
const { planToCsv, plansToCsv, HEADER } = require('../services/plan/csvExport');
const { freeName } = require('../services/database/plans');
const { parse } = require('csv-parse/sync');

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

test('planToCsv lays the plan out like the spreadsheet, with totals that skip switched-off lines', () => {
    const csv = planToCsv([
        { section: 'income', name: 'Paycheck', amountCents: 516617, frequency: 'biweekly' },
        { section: 'expense', name: 'Rent', amountCents: 150000, frequency: 'monthly' },
        { section: 'expense', name: 'Gym', amountCents: 3000, frequency: 'monthly', included: false },
        { section: 'transfer', name: 'Savings', amountCents: 7500, frequency: 'weekly' },
        { section: 'expense', name: 'Turned down', amountCents: 999, frequency: 'monthly', dismissed: true }
    ]);
    assert.ok(csv.startsWith('﻿'), 'starts with a byte-order mark so Excel reads it as UTF-8');
    const rows = parse(csv, { bom: true });
    assert.ok(rows.every((row) => row.length === HEADER.length), 'every row is as wide as the header');
    assert.equal(rows[0][0], 'Income:');
    assert.deepEqual(rows[1], HEADER);
    assert.deepEqual(rows[2], ['Paycheck', '5166.17', 'Bi-weekly', '368.00', '2583.09', '5166.17', '11193.37', '33580.11', '134320.42', 'Yes']);
    const row = (name) => rows.find((r) => r[0] === name);
    assert.equal(row('Gym')[9], 'No');
    assert.equal(row('Turned down'), undefined);
    const totalAfter = (title) => rows.slice(rows.findIndex((r) => r[0] === title)).find((r) => r[0] === 'Total');
    assert.equal(totalAfter('Expenses:')[6], '1500.00');
    assert.equal(totalAfter('Expenses:')[8], '18000.00');
    assert.equal(totalAfter('Transfers:')[6], '325.00');
    assert.equal(rows[rows.length - 1][0], 'Income less transfers and expenses');
    assert.equal(rows[rows.length - 1][6], '9368.37');
});

test('planToCsv keeps names with commas and quotes intact and defuses spreadsheet formulas', () => {
    const rows = parse(planToCsv([
        { section: 'expense', name: 'Rent, "main"', amountCents: 100, frequency: 'monthly' },
        { section: 'expense', name: '=HYPERLINK("http://example.com")', amountCents: 100, frequency: 'monthly' }
    ]), { bom: true });
    assert.ok(rows.some((r) => r[0] === 'Rent, "main"'));
    assert.ok(rows.some((r) => r[0] === '\'=HYPERLINK("http://example.com")'));
});

test('planToCsv of an empty plan still has every section and a zero bottom line', () => {
    const rows = parse(planToCsv([]), { bom: true });
    ['Income:', 'Transfers:', 'Expenses:'].forEach((title) => assert.ok(rows.some((r) => r[0] === title)));
    assert.equal(rows[rows.length - 1][6], '0.00');
});

test('planToCsv puts the plan name first when it is given', () => {
    const rows = parse(planToCsv([], { name: 'Current' }), { bom: true });
    assert.deepEqual(rows[0].slice(0, 2), ['Plan:', 'Current']);
    assert.equal(rows[2][0], 'Income:');
});

const line = (section, name, amountCents, extra) => ({ section, name, amountCents, frequency: 'monthly', ...extra });
const planA = { id: 'a', name: 'Current', items: [line('income', 'Pay', 500000), line('expense', 'Rent', 100000), line('expense', 'Netflix', 1500)] };
const planB = { id: 'b', name: 'Cheaper', items: [line('income', 'Pay', 500000), line('expense', 'Rent', 100000), line('expense', 'netflix ', 1500, { included: false }), line('expense', 'Gym', 3000)] };

test('compareLines matches lines by section and name, and says which differ', () => {
    const rows = math.compareLines([planA, planB], 'monthly');
    assert.deepEqual(rows.map((r) => r.name), ['Pay', 'Gym', 'Netflix', 'Rent']);
    const byName = Object.fromEntries(rows.map((r) => [r.name, r]));
    assert.equal(byName.Pay.differs, false);
    assert.equal(byName.Rent.differs, false);
    assert.equal(byName.Gym.differs, true);
    assert.equal(byName.Gym.values.a, undefined, 'a plan without the line has no entry, which is not the same as $0');
    assert.deepEqual(byName.Gym.values.b, { cents: 3000, counted: true });
    assert.deepEqual(byName.Netflix.values.a, { cents: 1500, counted: true });
    assert.deepEqual(byName.Netflix.values.b, { cents: 0, counted: false }, 'a switched-off line is present but counts as nothing');
    assert.equal(byName.Netflix.differs, true);
});

test('compareLines converts to the chosen period and adds up lines with the same name in one plan', () => {
    const plan = { id: 'x', name: 'X', items: [{ section: 'expense', name: 'Fuel', amountCents: 1000, frequency: 'weekly' }, { section: 'expense', name: 'fuel', amountCents: 500, frequency: 'weekly' }] };
    const [row] = math.compareLines([plan], 'yearly');
    assert.equal(row.values.x.cents, 78000);
});

test('plansToCsv writes every plan and then a comparison row per plan and period', () => {
    const rows = parse(plansToCsv([planA, planB]), { bom: true });
    assert.ok(rows.every((row) => row.length === HEADER.length));
    assert.equal(rows.filter((r) => r[0] === 'Plan:').length, 2);
    assert.deepEqual(rows.filter((r) => r[0] === 'Plan:').map((r) => r[1]), ['Current', 'Cheaper']);
    const start = rows.findIndex((r) => r[0] === 'Comparison:');
    assert.ok(start > 0);
    const comparison = rows.slice(start + 2);
    assert.equal(comparison.length, 12);
    const cheaper = comparison.find((r) => r[0] === 'Cheaper' && r[1] === 'Monthly');
    assert.deepEqual(cheaper.slice(2, 7), ['5000.00', '0.00', '1030.00', '3970.00', '20.6%']);
    const current = comparison.find((r) => r[0] === 'Current' && r[1] === 'Monthly');
    assert.equal(current[5], '3985.00');
});

test('freeName finds the first name a person does not have yet', () => {
    assert.equal(freeName('Plan', ['Other']), 'Plan');
    assert.equal(freeName('Plan', ['plan']), 'Plan copy');
    assert.equal(freeName('Plan', ['Plan', 'Plan copy']), 'Plan copy 2');
});

test('fileSlug makes a plan name safe for a file name', () => {
    assert.equal(fileSlug('My plan: v2!'), 'My-plan-v2');
    assert.equal(fileSlug('../../etc'), 'etc');
    assert.equal(fileSlug(''), 'plan');
    assert.equal(fileSlug('x'.repeat(100)).length, 40);
});
