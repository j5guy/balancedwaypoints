const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

const Account = require('../models/account');
const Transaction = require('../models/transaction');
const Schedule = require('../models/schedule');
const forecast = require('../services/reports/forecast');
const db = require('./dbHelpers');

// The forecast line starts from what the account holds TODAY. A row already posted with a later date (a bill posted
// ahead of its date, or typed in that way) takes effect on its own date, not today.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const day = (offset) => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offset));
};
const key = (date) => date.toISOString().slice(0, 10);
const monthly = { kind: 'interval', unit: 'months', interval: 1 };

async function world() {
    const owner = db.newOwner();
    const account = await Account.create({ owner, name: 'Checking', startingBalanceCents: 100000 });
    const post = (date, amountCents, extra = {}) => Transaction.create({ owner, account: account._id, date, amountCents, cleared: 'cleared', ...extra });
    const run = (extra = {}) => forecast({ accountId: String(account._id), ownerId: owner, pastAmount: 3, pastUnit: 'days', futureAmount: 2, futureUnit: 'months', ...extra });
    return { owner, account, post, run };
}

test('an account with nothing dated ahead meets its projection at today', async () => {
    const { owner, account, post, run } = await world();
    await post(day(-2), -5000);
    await Schedule.create({ owner, name: 'Rent', account: account._id, amountCents: -10000, frequency: monthly, nextDate: day(20), autoEnter: false });

    const rows = await run();
    const past = rows.filter((r) => !r.projected);
    const future = rows.filter((r) => r.projected);

    assert.equal(past[past.length - 1].date, key(day(0)));
    assert.equal(past[past.length - 1].balanceCents, 95000);
    assert.equal(future[0].date, key(day(20)));
    assert.equal(future[0].balanceCents, 85000);
});

test('a bill posted ahead of its date changes the balance on that date, not today', async () => {
    const { owner, account, post, run } = await world();
    await post(day(-2), -5000);
    await post(day(10), -30000); // posted early, dated 10 days from now
    await Schedule.create({ owner, name: 'Rent', account: account._id, amountCents: -10000, frequency: monthly, nextDate: day(20), autoEnter: false });

    const rows = await run();
    const past = rows.filter((r) => !r.projected);
    const future = rows.filter((r) => r.projected);

    // Today's balance does not include the row dated ahead, so the past line ends at 95,000 and has no jump.
    assert.equal(past[past.length - 1].date, key(day(0)));
    assert.equal(past[past.length - 1].balanceCents, 95000);
    assert.ok(past.every((r) => r.balanceCents >= 95000), 'no past point is lowered by the future-dated row');

    // The future line then changes on each date: the posted row, then each projected occurrence.
    assert.equal(future[0].date, key(day(10)));
    assert.equal(future[0].balanceCents, 65000);
    assert.equal(future[1].date, key(day(20)));
    assert.equal(future[1].balanceCents, 55000);
    for (let i = 2; i < future.length; i++) assert.equal(future[i].balanceCents, future[i - 1].balanceCents - 10000);
});

test('a row dated today stays in the past line', async () => {
    const { post, run } = await world();
    await post(day(0), -2500);

    const past = (await run()).filter((r) => !r.projected);

    assert.equal(past[past.length - 1].balanceCents, 97500);
});

test('a posted occurrence of a schedule is counted once', async () => {
    const { owner, account, post, run } = await world();
    const schedule = await Schedule.create({ owner, name: 'Rent', account: account._id, amountCents: -10000, frequency: monthly, nextDate: day(15), autoEnter: false });
    // The 15-day occurrence posted early, on its own date.
    await post(day(15), -10000, { schedule: schedule._id, scheduleOccurrenceDate: day(15) });

    const rows = await run();
    const future = rows.filter((r) => r.projected);

    assert.equal(rows.filter((r) => !r.projected).pop().balanceCents, 100000);
    assert.equal(future[0].date, key(day(15)));
    assert.equal(future[0].balanceCents, 90000);
    assert.equal(future.filter((r) => r.date === key(day(15))).length, 1, 'not projected again on top of the posted row');
});

test('a row dated beyond the forecast window is not drawn but does not shift the line', async () => {
    const { post, run } = await world();
    await post(day(400), -50000);

    const rows = await run();

    assert.equal(rows.filter((r) => r.projected).length, 0);
    assert.equal(rows.filter((r) => !r.projected).pop().balanceCents, 100000);
});
